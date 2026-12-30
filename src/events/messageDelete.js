const { Events } = require('discord.js');
const { shouldLog, logDelete } = require('../utils/messageLog');

module.exports = {
  name: Events.MessageDelete,
  async execute(message) {
    try {
      if (message.partial || !shouldLog(message)) return;
      await logDelete(message);
    } catch (err) {
      console.error('[MessageLog] Could not log a deletion:', err.message);
    }
  },
};
