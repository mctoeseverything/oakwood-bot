const config = require('./moderationConfig');
const store = require('./caseStore');
const { getMemberByDiscordId } = require('./memberStore');
const { parseDuration } = require('./duration');
const { ACTION_NAMES, buildNotice, buildModLog } = require('./moderationMessages');

const UNKNOWN_MEMBER = 10007;
const UNKNOWN_BAN = 10026;
const EPHEMERAL = 1 << 6;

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

async function getInvite(interaction) {
  if (process.env.SERVER_INVITE_URL) return process.env.SERVER_INVITE_URL;
  try {
    const channel = interaction.guild.systemChannel ?? interaction.channel;
    const invite = await channel.createInvite({ maxAge: 0, maxUses: 1, unique: true, reason: 'Moderation rejoin link' });
    return invite.url;
  } catch (err) {
    console.error('[Moderation] Could not create an invite:', err.message);
    return null;
  }
}

const reply = (interaction, content) => interaction.editReply({ content, allowedMentions: { parse: [] } });

/** Shared setup for every command: permission check and lookups. */
async function prepare(interaction) {
  await interaction.deferReply({ flags: EPHEMERAL });
  if (!hasModRole(interaction.member)) {
    await reply(interaction, '⛔ You do not have permission to use moderation commands.');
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
  if (!config.REASONS.includes(reason)) return reply(interaction, '⚠️ Choose a reason from the list.');

  let durationMs = null;
  if (type === 'mute' || type === 'ban') {
    const input = interaction.options.getString('duration');
    if (input) {
      durationMs = parseDuration(input);
      if (!durationMs) return reply(interaction, '⚠️ Invalid duration. Use `3m` (minutes), `6h`, `1d`, `3mo` (months) or `1y`.');
    } else if (type === 'mute') {
      return reply(interaction, '⚠️ A mute needs a duration.');
    }
    if (type === 'mute' && durationMs > config.MAX_MUTE_MS) return reply(interaction, '⚠️ Mutes cannot be longer than 28 days.');
    if (type === 'ban' && durationMs > config.MAX_BAN_MS) {
      return reply(interaction, '⚠️ Temporary bans cannot be longer than 1 year. Leave the duration blank for a permanent ban.');
    }
  }

  const target = await fetchMember(interaction.guild, user.id);
  const problem = checkTarget(interaction, user, target, type);
  if (problem) return reply(interaction, `⚠️ ${problem}`);

  const expiresAt = durationMs ? new Date(Date.now() + durationMs) : null;
  // Saved first so nothing goes unrecorded. Removed again if Discord refuses.
  const saved = await store.createCase({
    member_id: memberId,
    discord_id: user.id,
    type,
    reason,
    moderator_id: interaction.user.id,
    duration_ms: durationMs,
    expires_at: expiresAt,
    active: type === 'mute' || type === 'ban',
  });

  const inviteUrl = type === 'kick' ? await getInvite(interaction) : null;
  const notice = buildNotice({ type, userId: user.id, reason, durationMs, expiresAt, inviteUrl });
  const auditReason = `Case #${saved.case_id} by ${interaction.user.tag}: ${reason}`;
  let dm = null;

  try {
    // Kicked and banned users may be unreachable afterwards, so DM them first
    if (type === 'kick' || type === 'ban') dm = await sendDm(user, notice);

    if (type === 'mute') await target.timeout(durationMs, auditReason);
    if (type === 'kick') await target.kick(auditReason);
    if (type === 'ban') await interaction.guild.bans.create(user.id, { reason: auditReason });
  } catch (err) {
    console.error(`[Moderation] ${type} failed:`, err);
    await store.deleteCase(saved.case_id);
    await dm?.delete().catch(() => {});
    return reply(interaction, `❌ Discord refused the ${type}: ${err.message}`);
  }

  if (type === 'warn' || type === 'mute') dm = await sendDm(user, notice);
  // A new mute or ban replaces the previous one
  if (type === 'mute' || type === 'ban') await store.endActive(user.id, type, { exceptCaseId: saved.case_id });

  await sendModLog(interaction.client, buildModLog({ record: saved, dmDelivered: !!dm }));
  return reply(interaction,
    `✅ ${ACTION_NAMES[type]} applied to <@${user.id}> (Case #${saved.case_id}).${dm ? '' : ' They could not be sent a DM.'}`);
}

/** /unwarn, /unmute, /unban */
async function reverse(interaction, type) {
  const context = await prepare(interaction);
  if (!context) return;
  const { user, memberId } = context;
  const reason = interaction.options.getString('reason', true);
  if (user.id === interaction.user.id) return reply(interaction, '⚠️ You cannot moderate yourself.');

  const auditReason = `${ACTION_NAMES[type]} by ${interaction.user.tag}: ${reason}`;

  if (type === 'unwarn') {
    const caseId = interaction.options.getInteger('case', true);
    const warning = await store.getCase(caseId);
    if (!warning || warning.type !== 'warn' || warning.discord_id !== user.id || warning.revoked) {
      return reply(interaction, `⚠️ Case #${caseId} is not an active warning for that user.`);
    }
    await store.revokeCase(caseId);
  }

  if (type === 'unmute') {
    const target = await fetchMember(interaction.guild, user.id);
    if (!target) return reply(interaction, '⚠️ That user is not in the server.');
    if (!target.isCommunicationDisabled()) return reply(interaction, '⚠️ That user is not muted.');
    if (!target.moderatable) return reply(interaction, '⚠️ Atlas cannot unmute them. Check its permissions and role position.');
    await target.timeout(null, auditReason);
    await store.endActive(user.id, 'mute');
    await store.revokeLatest(user.id, 'mute');
  }

  if (type === 'unban') {
    try {
      await interaction.guild.bans.remove(user.id, auditReason);
    } catch (err) {
      if (err.code === UNKNOWN_BAN) return reply(interaction, '⚠️ That user is not banned.');
      throw err;
    }
    await store.endActive(user.id, 'ban');
    await store.revokeLatest(user.id, 'ban');
  }

  const saved = await store.createCase({
    member_id: memberId, discord_id: user.id, type, reason, moderator_id: interaction.user.id,
  });
  const inviteUrl = type === 'unban' ? await getInvite(interaction) : null;
  const dm = await sendDm(user, buildNotice({ type, userId: user.id, reason, inviteUrl }));

  await sendModLog(interaction.client, buildModLog({ record: saved, dmDelivered: !!dm }));
  return reply(interaction,
    `✅ ${ACTION_NAMES[type]}: <@${user.id}> (Case #${saved.case_id}).${dm ? '' : ' They could not be sent a DM.'}`);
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
            await guild.bans.remove(item.discord_id, `Case #${item.case_id} expired`);
            await sendModLog(client, buildModLog({
              record: { ...item, case_id: null, type: 'unban', reason: `Case #${item.case_id} expired` },
              automatic: true,
            }));
          } catch (err) {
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

module.exports = { punish, reverse, hasModRole, processExpired, startExpiryScheduler };
