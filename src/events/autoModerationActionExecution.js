const { Events } = require('discord.js');
const config = require('../utils/moderationConfig');
const store = require('../utils/caseStore');
const { getMemberByDiscordId } = require('../utils/memberStore');
const { buildNotice, buildModLog } = require('../utils/moderationMessages');
const { hasModRole } = require('../utils/moderationService');

const MUTE_MS = config.DAY; // 24 hours

// Only these AutoMod rules mute. Names must match Discord (capitals don't matter).
const RULES = {
  'Block Mention Spam': 'Unreasonable pings/ping spam',
  'Block Suspected Spam Content': 'Chat Flood/Spam',
  'Block Commonly Flagged Words': 'Excessive profanity',
  'Mental Insults': 'Disrespect',
  'Suicide': 'Threats',
  'Strong Homophobia': 'Discriminatory remarks or actions',
  'Hard Racial': 'Discriminatory remarks or actions',
  'Children Related': 'Sensitive Topics',
  'Other Strong Slurs': 'Discriminatory remarks or actions',
};

// One rule can fire several actions at once, so handle each user once at a time
const busy = new Set();

async function mute(guild, userId, ruleName, reason) {
  const target = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  if (!target || target.user.bot || hasModRole(target) || !target.moderatable) return;

  // Leave longer mutes, and mutes already on record, as they are.
  // A short timeout added by the rule itself is replaced.
  if (target.isCommunicationDisabled()) {
    if (target.communicationDisabledUntilTimestamp - Date.now() > MUTE_MS) return;
    const cases = await store.getCases(userId, null, 25);
    if (cases.some(c => c.type === 'mute' && c.active && new Date(c.expires_at) > Date.now())) return;
  }

  const expiresAt = new Date(Date.now() + MUTE_MS);
  const record = await getMemberByDiscordId(userId);
  const saved = await store.createCase({
    member_id: record?.member_id ?? null,
    discord_id: userId,
    type: 'mute',
    reason,
    moderator_id: guild.client.user.id,
    duration_ms: MUTE_MS,
    expires_at: expiresAt,
    active: true,
  });

  try {
    await target.timeout(MUTE_MS, `Case #${saved.case_id} AutoMod: ${ruleName}`.slice(0, 512));
  } catch (err) {
    await store.deleteCase(saved.case_id);
    throw err;
  }
  await store.endActive(userId, 'mute', { exceptCaseId: saved.case_id });

  const dm = await target.user
    .send(buildNotice({ type: 'mute', userId, reason, durationMs: MUTE_MS, expiresAt }))
    .catch(() => null);

  try {
    const channel = await guild.client.channels.fetch(config.MOD_LOG_CHANNEL_ID);
    await channel.send(buildModLog({ record: saved, dmDelivered: !!dm }));
  } catch (err) {
    console.error('[AutoMod] Failed to send log:', err.message);
  }
}

module.exports = {
  name: Events.AutoModerationActionExecution,
  async execute(execution) {
    const { guild, userId, ruleId } = execution;
    if (guild.id !== process.env.GUILD_ID) return;

    try {
      const rule = execution.autoModerationRule ?? await guild.autoModerationRules.fetch(ruleId);
      const match = Object.entries(RULES)
        .find(([name]) => name.toLowerCase() === rule.name.trim().toLowerCase());
      if (!match || busy.has(userId)) return;

      busy.add(userId);
      try {
        await mute(guild, userId, rule.name, match[1]);
      } finally {
        busy.delete(userId);
      }
    } catch (err) {
      console.error('[AutoMod] Could not mute user:', err.message);
    }
  },
};