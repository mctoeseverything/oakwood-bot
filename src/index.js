require('dotenv').config();
const { Client, GatewayIntentBits, Collection, Events } = require('discord.js');
const { loadCommands } = require('./handlers/commandHandler');
const { loadEvents } = require('./handlers/eventHandler');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration, // replaces GuildBans
    GatewayIntentBits.AutoModerationExecution,
  ],
});

client.commands = new Collection();
client.cooldowns = new Collection();

client.on(Events.Warn, msg => console.warn(`[Warn] ${msg}`));
client.on(Events.Error, err => console.error('[Client Error]', err));
client.on(Events.ShardDisconnect, event => console.error(`[Disconnect] Code ${event.code}`));
process.on('unhandledRejection', err => console.error('[Unhandled]', err));

(async () => {
  try {
    console.log('[Startup] Loading commands and events...');
    await loadCommands(client);
    await loadEvents(client);

    if (!process.env.BOT_TOKEN) throw new Error('BOT_TOKEN is not set');

    console.log('[Startup] Logging in to Discord...');
    await client.login(process.env.BOT_TOKEN);
  } catch (err) {
    console.error('❌ [Startup] Bot failed to start:', err);
    process.exit(1);
  }
})();