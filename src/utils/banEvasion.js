const { ContainerBuilder, SeparatorSpacingSize } = require('discord.js');
const { findLinkedBans } = require('./caseStore');
const { getDiscordIdsByRobloxId } = require('./memberStore');

/** A warning for staff if this Roblox account belongs to someone who is banned, else null. */
async function checkBanEvasion({ discordId, robloxId, robloxName }) {
  const linked = await getDiscordIdsByRobloxId(robloxId);
  const bans = await findLinkedBans(discordId, robloxId, linked);
  if (!bans.length) return null;

  const details = [
    `<@${discordId}> (${discordId}) just linked their Roblox account to @${robloxName} (${robloxId}), which is linked to a banned account:`,
    ...bans.map(b => `* <@${b.discord_id}> (${b.discord_id}) was banned due to \`${b.reason}\` in Case #${b.case_id}.`),
  ].join('\n');

  const gap = s => s.setDivider(false).setSpacing(SeparatorSpacingSize.Large);
  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(
      '<:alert:1587661981601501324> **Ban Evasion Alert**\nBefore taking action, ensure the alert is accurate and the accounts match together.'))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent(details))
    .addSeparatorComponents(gap)
    .addTextDisplayComponents(t => t.setContent('Action was not automatically applied.'));

  // Plain JSON, because the verification server posts it without a bot client
  return { components: [container.toJSON()], flags: (1 << 15), allowed_mentions: { parse: [] } };
}

module.exports = { checkBanEvasion };