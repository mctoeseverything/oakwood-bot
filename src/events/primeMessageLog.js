const { Events } = require('discord.js');
const { primeAuditLog } = require('../utils/messageLog');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    try {
      await primeAuditLog(await client.guilds.fetch(process.env.GUILD_ID));
    } catch (err) {
      console.error('[MessageLog] Could not read the audit log (needs View Audit Log):', err.message);
    }
  },
};
