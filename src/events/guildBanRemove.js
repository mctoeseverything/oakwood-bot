const { Events } = require('discord.js');
const { getCases, endActive } = require('../utils/caseStore');
const { notifyUnban, ownUnbans } = require('../utils/moderationService');

// Covers unbans made outside Atlas, such as in server settings or by an appeals bot
module.exports = {
  name: Events.GuildBanRemove,
  async execute(ban) {
    if (ban.guild.id !== process.env.GUILD_ID) return;
    try {
      const userId = ban.user.id;
      const external = !ownUnbans.delete(userId);
      const cases = external ? await getCases(userId, null, 100) : [];
      const wasBanned = cases.some(c => c.type === 'ban' && c.active && !c.revoked);
      // Stops an old timed ban from lifting a later one
      await endActive(userId, 'ban');
      if (wasBanned) await notifyUnban(ban.client, userId, 'Ban lifted');
    } catch (err) {
      console.error('[BanRemove] Failed to handle unban:', err.message);
    }
  },
};
