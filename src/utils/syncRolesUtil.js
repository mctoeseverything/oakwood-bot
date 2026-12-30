const { getTopRole } = require('./robloxRanks');
const { RANK_TO_ROLE, MANAGED_ROLE_IDS } = require('./rolesConfig');

/**
 * Syncs a Discord member's roles based on their Roblox group rank.
 * Returns { addedRoles, removedRoles, inGroup, hasBinding, rankName }
 */
async function syncRoles(member, robloxId) {
  // Their highest rank in the Roblox group (members can hold several roles)
  const top        = await getTopRole(robloxId);
  const rankNumber = top?.rank ?? 0;
  const inGroup    = !!top;
  const hasBinding = inGroup && !!RANK_TO_ROLE[rankNumber];

  const addedRoles   = [];
  const removedRoles = [];

  for (const [rank, discordRoleId] of Object.entries(RANK_TO_ROLE)) {
    const hasRole    = member.roles.cache.has(discordRoleId);
    const shouldHave = inGroup && String(rankNumber) === String(rank);

    if (shouldHave && !hasRole) {
      await member.roles.add(discordRoleId);
      addedRoles.push(discordRoleId);
    } else if (!shouldHave && hasRole && MANAGED_ROLE_IDS.includes(discordRoleId)) {
      await member.roles.remove(discordRoleId);
      removedRoles.push(discordRoleId);
    }
  }

  return {
    addedRoles,
    removedRoles,
    inGroup,
    hasBinding,
    rankName: top?.name ?? null,
  };
}

module.exports = { syncRoles };