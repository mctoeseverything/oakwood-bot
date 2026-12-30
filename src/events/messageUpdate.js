const { Events } = require('discord.js');
const { shouldLog, logEdit } = require('../utils/messageLog');

module.exports = {
  name: Events.MessageUpdate,
  async execute(oldMessage, newMessage) {
    try {
      // Without the old copy there is nothing to compare. Link previews loading
      // and pins also count as updates, so the text has to have changed.
      if (oldMessage.partial || !shouldLog(newMessage) || oldMessage.content === newMessage.content) return;
      await logEdit(oldMessage, newMessage);
    } catch (err) {
      console.error('[MessageLog] Could not log an edit:', err.message);
    }
  },
};
