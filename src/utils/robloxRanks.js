const axios = require('axios');
const { getMemberByDiscordId } = require('./memberStore');
const { ROBLOX_GROUP_ID } = require('./rolesConfig');

const OC_BASE = 'https://apis.roblox.com/cloud/v2';
const BASE_RANK = 1; // the built-in member role everyone holds; it can't be assigned or removed

function ocHeaders() {
  return { 'x-api-key': process.env.ROBLOX_OPEN_CLOUD_KEY };
}

async function fetchGroupRoles() {
  let allRoles = [];
  let nextPageToken = null;
  do {
    const params = { maxPageSize: 20 };
    if (nextPageToken) params.pageToken = nextPageToken;
    const res = await axios.get(
      `${OC_BASE}/groups/${ROBLOX_GROUP_ID}/roles`,
      { headers: ocHeaders(), params },
    );
    allRoles = allRoles.concat(res.data.groupRoles ?? []);
    nextPageToken = res.data.nextPageToken ?? null;
  } while (nextPageToken);

  return allRoles
    .filter(r => r.rank !== 0)
    .map(r => ({ ...r, name: r.displayName ?? r.name ?? String(r.rank) }))
    .sort((a, b) => a.rank - b.rank);
}

async function fetchMembership(robloxUserId) {
  try {
    const res = await axios.get(
      `${OC_BASE}/groups/${ROBLOX_GROUP_ID}/memberships`,
      {
        headers: ocHeaders(),
        params: { filter: `user == 'users/${robloxUserId}'` },
      },
    );
    return (res.data.groupMemberships ?? [])[0] ?? null;
  } catch (err) {
    if (err.response?.status === 404) return null;
    throw err;
  }
}

// Members can hold several roles. Returns every one of them, lowest rank first.
function heldRoles(roles, membership) {
  const ids = new Set(
    [membership.role, ...(membership.roles ?? [])]
      .filter(Boolean)
      .map(path => String(path).split('/').pop()),
  );
  return roles.filter(r => ids.has(String(r.id)));
}

function resolveCurrentRole(roles, membership) {
  const top = heldRoles(roles, membership).at(-1) ?? null;
  return { index: top ? roles.indexOf(top) : -1, role: top };
}

// A user's highest role in the group, or null if they aren't in it
async function getTopRole(robloxId) {
  const [roles, membership] = await Promise.all([fetchGroupRoles(), fetchMembership(robloxId)]);
  if (!membership) return null;
  const { role } = resolveCurrentRole(roles, membership);
  return { rank: role?.rank ?? 0, name: role?.name ?? null };
}

// The rank of the person running the command, based on their linked Roblox account
async function getExecutor(discordId, roles) {
  const record = await getMemberByDiscordId(discordId);
  if (!record?.roblox_id) return { robloxId: null, rank: 0, roleName: null };
  const membership = await fetchMembership(record.roblox_id);
  const role = membership ? resolveCurrentRole(roles, membership).role : null;
  return { robloxId: record.roblox_id, rank: role?.rank ?? 0, roleName: role?.name ?? null };
}

// Shown under "you can't do that" errors, so a wrong linked account is easy to spot
function executorNote(executor) {
  if (!executor.robloxId) return '\n-# No Roblox account is linked to your Discord. Run /verify.';
  return `\n-# Your linked Roblox account is ID ${executor.robloxId}, read as ${executor.roleName ?? 'not in the group'} (rank ${executor.rank}).`;
}

async function roleAction(membershipPath, action, rolePath) {
  await axios.post(
    `${OC_BASE}/${membershipPath}:${action}`,
    { role: rolePath },
    { headers: { ...ocHeaders(), 'Content-Type': 'application/json' } },
  );
}

/**
 * Makes newRole the member's highest role. Other, lower roles are left alone.
 * (PATCHing the membership would wipe every role they hold.)
 * The new role is added first, so a failure never leaves them with less than intended.
 */
async function setRank(roles, membership, newRole) {
  const held = heldRoles(roles, membership);

  if (newRole.rank > BASE_RANK && !held.includes(newRole)) {
    await roleAction(membership.path, 'assignRole', newRole.path);
  }

  const top = held.at(-1);
  const toRemove = held.filter(r =>
    r !== newRole && r.rank > BASE_RANK && (r.rank > newRole.rank || r === top));

  for (const role of toRemove) {
    await roleAction(membership.path, 'unassignRole', role.path);
  }
}

module.exports = {
  fetchGroupRoles,
  fetchMembership,
  heldRoles,
  resolveCurrentRole,
  getTopRole,
  getExecutor,
  executorNote,
  setRank,
};
