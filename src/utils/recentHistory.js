const {
  ContainerBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SeparatorSpacingSize,
} = require('discord.js');
const config = require('./moderationConfig');
const store = require('./caseStore');

const PUNISHMENTS = ['warn', 'mute', 'kick', 'ban'];
const NAMES = { warn: 'Warning', mute: 'Mute', kick: 'Kick', ban: 'Ban' };
const SHOWN = 10;
const V2 = 1 << 15;

const isSimilar = (a, b) => a === b || config.SIMILAR_REASONS.some(g => g.includes(a) && g.includes(b));

/** Recent punishments for the same or a similar reason, newest first. */
async function findSimilar(discordId, memberId, reason) {
  const since = Date.now() - config.HISTORY_WINDOW_MS;
  const cases = await store.getCases(discordId, memberId, 500);
  return cases.filter(c => PUNISHMENTS.includes(c.type) && !c.revoked
    && new Date(c.created_at).getTime() >= since && isSimilar(c.reason, reason));
}

/** A plain message that can replace the notice. */
function textPayload(content) {
  return {
    components: [new ContainerBuilder().addTextDisplayComponents(t => t.setContent(content))],
    flags: V2,
    allowedMentions: { parse: [] },
  };
}

function buildHistoryNotice({ id, user, type, similar }) {
  const lines = similar.slice(0, SHOWN).map(c =>
    `* ${NAMES[c.type]} for \`${c.reason}\` on <t:${Math.floor(new Date(c.created_at).getTime() / 1000)}:d>`);
  if (similar.length > SHOWN) lines.push(`* ...and ${similar.length - SHOWN} more`);

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(
      `<:bell:1587661665225408765> **Notice:** ${user.username} \`(${user.id})\` has been moderated for the same or similar reason recently. Adjust your punishment as needed. You should also view their full punishment history.`))
    .addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large))
    .addTextDisplayComponents(t => t.setContent(lines.join('\n')));

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`case:confirm:${id}`).setLabel(`Continue with ${NAMES[type].toLowerCase()}`).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`case:cancel:${id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );

  return { components: [container, buttons], flags: V2, allowedMentions: { parse: [] } };
}

module.exports = { findSimilar, buildHistoryNotice, textPayload, isSimilar };
