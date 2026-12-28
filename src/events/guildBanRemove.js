const { Events } = require('discord.js');
const { endActive } = require('../utils/caseStore');

// Stops an old timed ban from lifting a later one after a manual unban
module.exports = {
  name: Events.GuildBanRemove,
  async execute(ban) {
    try {
      await endActive(ban.user.id, 'ban');
    } catch (err) {
      console.error('[BanRemove] Failed to update cases:', err.message);
    }
  },
};
