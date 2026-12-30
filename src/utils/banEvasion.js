const { findLinkedBans } = require('./caseStore');
const { getDiscordIdsByRobloxId } = require('./memberStore');

/** A warning for staff if this Roblox account belongs to someone who is banned, else null. */
async function checkBanEvasion({ discordId, robloxId, robloxName }) {
  const linked = await getDiscordIdsByRobloxId(robloxId);
  const bans = await findLinkedBans(discordId, robloxId, linked);
  if (!bans.length) return null;

  return [
    '<:alert:1587661981601501324> **Possible ban evasion**',
    `<@${discordId}> (\`${discordId}\`) just verified as **@${robloxName}** (\`${robloxId}\`), which is linked to a banned account:`,
    ...bans.map(b => `* <@${b.discord_id}> (\`${b.discord_id}\`): Case #${b.case_id}, \`${b.reason}\``),
    'No action has been taken. Please review.',
  ].join('\n');
}

module.exports = { checkBanEvasion };
