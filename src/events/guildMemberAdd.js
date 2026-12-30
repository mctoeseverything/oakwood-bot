const { Events } = require('discord.js');
const { getMemberByDiscordId } = require('../utils/memberStore');
const { isBlacklisted } = require('../utils/blacklistStore');

/** The member's record if they are still verified and not blacklisted, else null. */
async function verifiedRecord(discordId) {
  const record = await getMemberByDiscordId(discordId);
  // Unverified people keep their Member ID but no longer have a Roblox account on it
  if (!record?.verified || !record.roblox_id || !record.roblox_name) return null;
  if (await isBlacklisted('discord', discordId)) return null;
  if (await isBlacklisted('roblox', record.roblox_id)) return null;
  return record;
}

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    if (member.user.bot || member.guild.id !== process.env.GUILD_ID) return;

    const { VERIFIED_ROLE_ID, UNVERIFIED_ROLE_ID } = process.env;
    const tag = member.user.tag;
    const attempt = (what, promise) => promise.catch(err => console.error(`[Join] Could not ${what} for ${tag}:`, err.message));

    let record = null;
    try {
      record = await verifiedRecord(member.id);
    } catch (err) {
      // If the database is unreachable, treat them as unverified
      console.error(`[Join] Could not check ${tag}:`, err.message);
    }

    const give = record ? VERIFIED_ROLE_ID : UNVERIFIED_ROLE_ID;
    const take = record ? UNVERIFIED_ROLE_ID : VERIFIED_ROLE_ID;

    if (give) await attempt('add the role', member.roles.add(give));
    if (take && member.roles.cache.has(take)) await attempt('remove the role', member.roles.remove(take));
    if (record) await attempt('set the nickname', member.setNickname(record.roblox_name));
  },
};
