const config = require('./moderationConfig');
const store = require('./caseStore');
const { getMemberByDiscordId } = require('./memberStore');
const { parseDuration } = require('./duration');
const { findSimilar, buildHistoryNotice, textPayload } = require('./recentHistory');
const { ACTION_NAMES, buildNotice, buildModLog } = require('./moderationMessages');

const UNKNOWN_MEMBER = 10007;
const UNKNOWN_BAN = 10026;
const EPHEMERAL = 1 << 6;
const PENDING_MS = 10 * 60 * 1000;
const pending = new Map(); // punishments waiting on Continue or Cancel
const ownUnbans = new Set(); // unbans Atlas is doing itself, which send their own DM

const hasModRole = member => member.roles.cache.some(r => config.MOD_ROLE_IDS.includes(r.id));

async function fetchMember(guild, userId) {
  try {
    return await guild.members.fetch({ user: userId, force: true });
  } catch (err) {
    if (err.code === UNKNOWN_MEMBER) return null;
    throw err;
  }
}

/** Returns why the action is not allowed, or null. */
function checkTarget(interaction, user, target, type) {
  const { guild, member: moderator } = interaction;
  if (user.id === interaction.user.id) return 'You cannot moderate yourself.';
  if (user.bot) return 'You cannot moderate bots.';
  if (user.id === guild.ownerId) return 'You cannot moderate the server owner.';

  if (!target) {
    return type === 'mute' || type === 'kick' ? 'That user is not in the server.' : null;
  }
  if (interaction.user.id !== guild.ownerId && moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return 'That user has a role equal to or higher than yours.';
  }
  if (type === 'mute' && !target.moderatable) {
    return 'Atlas cannot mute them. Check its Timeout Members permission and role position. Administrators cannot be muted.';
  }
  if (type === 'kick' && !target.kickable) return 'Atlas cannot kick them. Check its permissions and role position.';
  if (type === 'ban' && !target.bannable) return 'Atlas cannot ban them. Check its permissions and role position.';
  return null;
}

async function sendDm(user, payload) {
  try {
    return await user.send(payload);
  } catch {
    return null;
  }
}

async function sendModLog(client, payload) {
  try {
    const channel = await client.channels.fetch(config.MOD_LOG_CHANNEL_ID);
    await channel.send(payload);
  } catch (err) {
    console.error('[Moderation] Failed to send log:', err.message);
  }
}

/** Records, applies, notifies and logs a punishment. Throws if Discord refuses it. */
async function applyPunishment({ guild, user, target, memberId, type, reason, durationMs = null, moderatorId, auditName }) {
  const expiresAt = durationMs ? new Date(Date.now() + durationMs) : null;
  const robloxId = type === 'ban' ? (await getMemberByDiscordId(user.id))?.roblox_id ?? null : null;
  // Saved first so nothing goes unrecorded. Removed again if Discord refuses.
  const saved = await store.createCase({
    member_id: memberId,
    discord_id: user.id,
    roblox_id: robloxId,
    type,
    reason,
    moderator_id: moderatorId,
    duration_ms: durationMs,
    expires_at: expiresAt,
    active: type === 'mute' || type === 'ban',
  });

  const notice = buildNotice({ type, userId: user.id, reason, durationMs, expiresAt, appId: guild.client.user.id });
  const auditReason = `Case #${saved.case_id} by ${auditName}: ${reason}`.slice(0, 512);
  let dm = null;

  try {
    // Kicked and banned users may be unreachable afterwards, so DM them first
    if (type === 'kick' || type === 'ban') dm = await sendDm(user, notice);

    if (type === 'mute') await target.timeout(durationMs, auditReason);
    if (type === 'kick') await target.kick(auditReason);
    if (type === 'ban') await guild.bans.create(user.id, { reason: auditReason });
  } catch (err) {
    await store.deleteCase(saved.case_id);
    await dm?.delete().catch(() => {});
    throw err;
  }

  if (type === 'warn' || type === 'mute') dm = await sendDm(user, notice);
  // A new mute or ban replaces the previous one
  if (type === 'mute' || type === 'ban') await store.endActive(user.id, type, { exceptCaseId: saved.case_id });

  await sendModLog(guild.client, buildModLog({ record: saved, dmDelivered: !!dm }));
  return { saved, delivered: !!dm };
}

const reply = (interaction, content) => interaction.editReply({ content, allowedMentions: { parse: [] } });

/** Shared setup for every command: permission check and lookups. */
async function prepare(interaction) {
  await interaction.deferReply({ flags: EPHEMERAL });
  if (!hasModRole(interaction.member)) {
    await reply(interaction, '<:unallowed:1587663906669723789> You do not have permission to use moderation commands.');
    return null;
  }
  const user = interaction.options.getUser('user', true);
  const record = await getMemberByDiscordId(user.id);
  return { user, memberId: record?.member_id ?? null };
}

/** /warn, /mute, /kick, /ban */
async function punish(interaction, type) {
  const context = await prepare(interaction);
  if (!context) return;
  const { user, memberId } = context;
  const reason = interaction.options.getString('reason', true);
  if (!config.REASONS.includes(reason)) return reply(interaction, '<:yallert:1587663686774956113> Choose a reason from the list.');

  let durationMs = null;
  if (type === 'mute' || type === 'ban') {
    const input = interaction.options.getString('duration');
    if (input) {
      durationMs = parseDuration(input);
      if (!durationMs) return reply(interaction, '<:yallert:1587663686774956113> Invalid duration. Use `3m` (minutes), `6h`, `1d`, `3mo` (months) or `1y`.');
    } else if (type === 'mute') {
      return reply(interaction, '<:yallert:1587663686774956113> A mute needs a duration.');
    }
    if (type === 'mute' && durationMs > config.MAX_MUTE_MS) return reply(interaction, '<:yallert:1587663686774956113> Mutes cannot be longer than 28 days.');
    if (type === 'ban' && durationMs > config.MAX_BAN_MS) {
      return reply(interaction, '<:yallert:1587663686774956113> Temporary bans cannot be longer than 1 year. Leave the duration blank for a permanent ban.');
    }
  }

  const target = await fetchMember(interaction.guild, user.id);
  const problem = checkTarget(interaction, user, target, type);
  if (problem) return reply(interaction, `<:yallert:1587663686774956113> ${problem}`);

  const action = { user, memberId, type, reason, durationMs };
  const similar = await findSimilar(user.id, memberId, reason);
  if (!similar.length) {
    const message = await carryOut(interaction, target, action);
    return reply(interaction, message);
  }

  // Hold the punishment until the moderator has seen the history
  const id = interaction.id;
  pending.set(id, action);
  setTimeout(() => pending.delete(id), PENDING_MS).unref();
  return interaction.editReply(buildHistoryNotice({ id, user, type, similar }));
}

/** Applies the punishment and returns what to tell the moderator. */
async function carryOut(interaction, target, action) {
  const { user, type } = action;
  try {
    const { saved, delivered } = await applyPunishment({
      ...action, target, guild: interaction.guild,
      moderatorId: interaction.user.id, auditName: interaction.user.tag,
    });
    return `<:success:1587663343479689398> ${ACTION_NAMES[type]} applied to <@${user.id}> (Case #${saved.case_id}).${delivered ? '' : ' They could not be sent a DM.'}`;
  } catch (err) {
    console.error(`[Moderation] ${type} failed:`, err);
    return `<:error:1587663474358624297> Discord refused the ${type}: ${err.message}`;
  }
}

/** The Continue and Cancel buttons on a history notice. */
async function handleConfirmation(interaction) {
  const [, choice, id] = interaction.customId.split(':');
  if (!hasModRole(interaction.member)) {
    return interaction.reply({ content: '<:unallowed:1587663906669723789> You do not have permission to do that.', flags: EPHEMERAL });
  }

  await interaction.deferUpdate();
  const finish = content => interaction.editReply(textPayload(content));

  const action = pending.get(id);
  pending.delete(id); // a double click cannot punish twice
  if (!action) return finish('<:yallert:1587663686774956113> This has expired. Run the command again.');
  if (choice === 'cancel') return finish('Cancelled. No punishment was applied.');

  // Things may have changed while the notice was open
  const target = await fetchMember(interaction.guild, action.user.id);
  const problem = checkTarget(interaction, action.user, target, action.type);
  if (problem) return finish(`<:yallert:1587663686774956113> ${problem}`);
  return finish(await carryOut(interaction, target, action));
}

/** /unwarn, /unmute, /unban */
async function reverse(interaction, type) {
  const context = await prepare(interaction);
  if (!context) return;
  const { user, memberId } = context;
  const reason = interaction.options.getString('reason', true);
  if (user.id === interaction.user.id) return reply(interaction, '<:yallert:1587663686774956113> You cannot moderate yourself.');

  const auditReason = `${ACTION_NAMES[type]} by ${interaction.user.tag}: ${reason}`;

  if (type === 'unwarn') {
    const caseId = interaction.options.getInteger('case', true);
    const warning = await store.getCase(caseId);
    if (!warning || warning.type !== 'warn' || warning.discord_id !== user.id || warning.revoked) {
      return reply(interaction, `<:yallert:1587663686774956113> Case #${caseId} is not an active warning for that user.`);
    }
    await store.revokeCase(caseId);
  }

  if (type === 'unmute') {
    const target = await fetchMember(interaction.guild, user.id);
    if (!target) return reply(interaction, '<:yallert:1587663686774956113> That user is not in the server.');
    if (!target.isCommunicationDisabled()) return reply(interaction, '<:yallert:1587663686774956113> That user is not muted.');
    if (!target.moderatable) return reply(interaction, '<:yallert:1587663686774956113> Atlas cannot unmute them. Check its permissions and role position.');
    await target.timeout(null, auditReason);
    await store.endActive(user.id, 'mute');
    await store.revokeLatest(user.id, 'mute');
  }

  if (type === 'unban') {
    ownUnbans.add(user.id);
    try {
      await interaction.guild.bans.remove(user.id, auditReason);
    } catch (err) {
      ownUnbans.delete(user.id);
      if (err.code === UNKNOWN_BAN) return reply(interaction, '<:yallert:1587663686774956113> That user is not banned.');
      throw err;
    }
    await store.endActive(user.id, 'ban');
    await store.revokeLatest(user.id, 'ban');
  }

  const saved = await store.createCase({
    member_id: memberId, discord_id: user.id, type, reason, moderator_id: interaction.user.id,
  });
  const dm = await sendDm(user, buildNotice({ type, userId: user.id, reason }));

  await sendModLog(interaction.client, buildModLog({ record: saved, dmDelivered: !!dm }));
  return reply(interaction,
    `<:success:1587663343479689398> ${ACTION_NAMES[type]}: <@${user.id}> (Case #${saved.case_id}).${dm ? '' : ' They could not be sent a DM.'}`);
}

/** Only reaches people who share a server with Atlas or added it to their account. */
async function notifyUnban(client, userId, reason) {
  const user = await client.users.fetch(userId).catch(() => null);
  return !!user && !!(await sendDm(user, buildNotice({ type: 'unban', userId, reason })));
}

// ── Expiry scheduler ─────────────────────────────────────────
// Expiry times live in the database, so this survives restarts.
let running = false;

async function processExpired(client) {
  if (running) return;
  running = true;
  try {
    const expired = await store.getExpired();
    if (!expired.length) return;
    const guild = await client.guilds.fetch(process.env.GUILD_ID);

    for (const item of expired) {
      try {
        // Discord lifts timeouts itself; only bans need removing
        if (item.type === 'ban') {
          try {
            ownUnbans.add(item.discord_id);
            await guild.bans.remove(item.discord_id, `Case #${item.case_id} expired`);
            const dmDelivered = await notifyUnban(client, item.discord_id, 'Ban expired');
            await sendModLog(client, buildModLog({
              record: { ...item, case_id: null, type: 'unban', reason: `Case #${item.case_id} expired` },
              dmDelivered, automatic: true,
            }));
          } catch (err) {
            ownUnbans.delete(item.discord_id);
            if (err.code !== UNKNOWN_BAN) throw err;
          }
        }
        await store.deactivate(item.case_id);
      } catch (err) {
        console.error(`[Moderation] Could not expire case #${item.case_id}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[Moderation] Expiry check failed:', err.message);
  } finally {
    running = false;
  }
}

function startExpiryScheduler(client) {
  processExpired(client);
  setInterval(() => processExpired(client), 60_000);
}

module.exports = { applyPunishment, handleConfirmation, sendModLog, punish, reverse, hasModRole, processExpired, startExpiryScheduler, notifyUnban, ownUnbans };