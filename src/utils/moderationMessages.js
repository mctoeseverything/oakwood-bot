const {
  ContainerBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const config = require('./moderationConfig');
const { formatDuration } = require('./duration');

const ACTION_NAMES = {
  warn: 'Warning', mute: 'Mute', kick: 'Kick', ban: 'Ban',
  unwarn: 'Warning Removed', unmute: 'Unmute', unban: 'Unban',
};

const DISPUTE_WARNING = 'Do not abuse the dispute system, or your punishment will grow.';
const DISPUTE_INTRO = 'A dispute is different than an appeal. Send an appeal if you acknowledge why your punishment was applied, and simply want to explain why you deserve another chance.';

function isAppealable(type, durationMs) {
  if (type === 'mute') return durationMs >= config.MUTE_APPEAL_MIN_MS;
  if (type === 'ban') return durationMs == null || durationMs >= config.BAN_APPEAL_MIN_MS;
  return false;
}

function formatExpiry(expiresAt, durationMs) {
  if (!expiresAt) return 'Never';
  const options = { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' };
  // Short punishments also need a time of day
  if (durationMs < 3 * config.DAY) Object.assign(options, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return new Intl.DateTimeFormat('en-US', options).format(expiresAt);
}

function appealText(type, durationMs) {
  const appealHow = 'Click the button below to head to the official website, where you can submit. Do not message any moderators or staff concerning your appeal. Abuse of the appeals system will result in an appeal blacklist.';

  switch (type) {
    case 'warn':
      return `**Appeals Process**\nWarnings cannot be appealed or removed unless deemed invalid. If you believe your warning is unjust, see the dispute information below.\n\n**Disputes**\nFile a dispute through a ticket if you truly believe your punishment was invalid or falsified. ${DISPUTE_WARNING}`;

    case 'kick':
      return `**Appeals Process**\nKicks cannot be appealed or removed unless deemed invalid. However, you can rejoin the server. If you believe your kick is unjust, see the dispute information below.\n\n**Disputes**\nFile a dispute through a ticket if you truly believe your punishment was invalid or falsified. ${DISPUTE_WARNING}`;

    case 'mute': {
      const intro = isAppealable(type, durationMs)
        ? `Because your mute is 3 days or longer, you have the opportunity to appeal. ${appealHow}`
        : 'Because your mute is shorter than 3 days, you do not have the opportunity to appeal, unless it is revoked by our team. However, if you believe your mute was invalid in any way, you should file a dispute after expiry.';
      return `**Appeals Process**\n${intro}\n\n**Disputes**\n${DISPUTE_INTRO} File a dispute through a ticket, once your mute has ended, if you truly believe your punishment was invalid or falsified. ${DISPUTE_WARNING}`;
    }

    case 'ban': {
      if (!isAppealable(type, durationMs)) {
        return `**Appeals Process**\nBecause your ban is less than one month, you do not have the opportunity to appeal, unless it is revoked by our team. However, if you believe your ban was invalid in any way, you should file a dispute after expiry.\n\n**Disputes**\n${DISPUTE_INTRO} File a dispute through a ticket, after rejoining the server, if you truly believe your punishment was invalid or falsified. ${DISPUTE_WARNING}`;
      }
      const length = durationMs == null ? 'permanent' : 'one month or longer';
      const dispute = durationMs == null
        ? 'If you truly believe your punishment was invalid or falsified, explain this in your appeal.'
        : 'File a dispute through a ticket, after rejoining the server, if you truly believe your punishment was invalid or falsified.';
      return `**Appeals Process**\nBecause your ban is ${length}, you have the opportunity to appeal. ${appealHow}\n\n**Disputes**\n${DISPUTE_INTRO} ${dispute} ${DISPUTE_WARNING}`;
    }

    default:
      return '';
  }
}

const rejoinButton = () => new ButtonBuilder()
  .setStyle(ButtonStyle.Link).setLabel('Rejoin Server').setURL(config.SERVER_INVITE_URL);

/** The DM sent when a warning, mute or ban is undone. */
function buildReversalNotice({ type, userId, reason }) {
  const action = { unwarn: 'Unwarn', unmute: 'Unmute', unban: 'Unban' }[type];
  const gap = s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large);

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(
      `### ${config.EMOJI} Amber Corporation: Moderation Notice\n<@${userId}>, this message is regarding an update to your recent moderation case.`))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent(`Action: \`${action}\`\nReason: \`${reason.replace(/`/g, "'")}\``))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent(
      'If you wish to return to the server, please educate yourself on our guidelines next time. Repeat violations carry more severe punishments.'));

  if (type === 'unban') container.addActionRowComponents(new ActionRowBuilder().addComponents(rejoinButton()));

  return { components: [container], flags: (1 << 15) };
}

/** The DM sent to the punished user. */
function buildNotice({ type, userId, reason, durationMs = null, expiresAt = null, appId = null }) {
  if (type.startsWith('un')) return buildReversalNotice({ type, userId, reason });

  const details = [`Action: \`${ACTION_NAMES[type]}\``];
  if (type === 'mute' || type === 'ban') {
    details.push(`Duration: \`${formatDuration(durationMs)}\``);
    details.push(`Expiry date: \`${formatExpiry(expiresAt, durationMs)}\``);
  }
  details.push(`Reason: \`${reason.replace(/`/g, "'")}\``);

  const gap = s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large);
  const line = s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large);

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(
      `### ${config.EMOJI} Amber Corporation: Moderation Notice\n<@${userId}>, this message is regarding a moderation action recently applied to you.`))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent(details.join('\n')))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent(appealText(type, durationMs)))
    .addSeparatorComponents(line)
    .addTextDisplayComponents(t => t.setContent(
      '-# This notice is being sent on behalf of the moderation team at Amber Corporation, and serves as an official notice of your violation.'));

  // Link buttons always render gray
  let button = null;
  if (type === 'mute' || type === 'ban') {
    button = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Appeal')
      .setURL(config.APPEAL_URL).setDisabled(!isAppealable(type, durationMs));
  } else if (type === 'kick') {
    button = rejoinButton();
  }
  const buttons = button ? [button] : [];
  // Adding Atlas to their own account lets it DM them after they leave the server
  if (type === 'ban' && appId) {
    buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Allow updates on your ban from Atlas')
      .setURL(`https://discord.com/oauth2/authorize?client_id=${appId}&integration_type=1&scope=applications.commands`));
  }
  if (buttons.length) container.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons));

  return { components: [container], flags: (1 << 15) };
}

/** The entry posted in the moderation log channel. */
function buildModLog({ record, dmDelivered, automatic = false }) {
  const lines = [
    `> **User:** <@${record.discord_id}> (\`${record.discord_id}\`)`,
    `> **Member ID:** ${record.member_id ? `\`${record.member_id}\`` : 'Not verified'}`,
    `> **Moderator:** ${automatic ? 'Automatic (expired)' : `<@${record.moderator_id}>`}`,
    `> **Reason:** ${record.reason}`,
  ];
  if (record.type === 'mute' || record.type === 'ban') {
    lines.push(`> **Duration:** ${formatDuration(record.duration_ms)}`);
    if (record.expires_at) lines.push(`> **Expires:** <t:${Math.floor(new Date(record.expires_at).getTime() / 1000)}:f>`);
  }
  if (dmDelivered !== undefined) lines.push(`> **User notified:** ${dmDelivered ? 'Yes' : 'No (DMs closed or no shared server)'}`);

  const title = record.case_id ? `${ACTION_NAMES[record.type]}: Case #${record.case_id}` : ACTION_NAMES[record.type];
  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(`### ${title}`))
    .addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
    .addTextDisplayComponents(t => t.setContent(lines.join('\n')));

  return { components: [container], flags: (1 << 15), allowedMentions: { parse: [] } };
}

module.exports = { ACTION_NAMES, isAppealable, formatExpiry, buildNotice, buildModLog };