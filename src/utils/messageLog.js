const {
  ContainerBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AuditLogEvent,
} = require('discord.js');
const config = require('./moderationConfig');

const PENCIL = '<:pencil:1587657390461947965>';
const TRASH = '<:trashcan:1587656058975948931>';

const stamp = ms => `<t:${Math.floor(ms / 1000)}:f>`;

/** Only messages from people, in this server, in channels that are logged. */
function shouldLog(message) {
  if (!message.author || message.author.bot || message.system) return false;
  if (message.guildId !== process.env.GUILD_ID) return false;
  const ignored = [config.MESSAGE_LOG_CHANNEL_ID, ...config.MESSAGE_LOG_IGNORED_CHANNEL_IDS];
  const { channel } = message;
  return ![message.channelId, channel?.parentId, channel?.parent?.parentId].some(id => id && ignored.includes(id));
}

/** Message text in code formatting, shortened to fit Discord's limit. */
function quote(message, limit) {
  const extras = [
    ...[...(message.attachments?.values() ?? [])].map(a => `[file: ${a.name}]`),
    ...[...(message.stickers?.values() ?? [])].map(s => `[sticker: ${s.name}]`),
  ];
  let text = [message.content, ...extras].filter(Boolean).join('\n').replace(/`/g, "'");
  if (!text) return '*(no text)*';
  if (text.length > limit) text = `${text.slice(0, limit)}…`;
  return text.includes('\n') ? `\`\`\`\n${text}\n\`\`\`` : `\`${text}\``;
}

async function previousMessageButton(message) {
  let previous = null;
  try {
    previous = (await message.channel.messages.fetch({ before: message.id, limit: 1 })).first();
  } catch (err) {
    console.error('[MessageLog] Could not find the previous message:', err.message);
  }
  const channelUrl = `https://discord.com/channels/${message.guildId}/${message.channelId}`;
  return new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setLabel('Jump to previous message')
    .setURL(previous ? `${channelUrl}/${previous.id}` : channelUrl)
    .setDisabled(!previous);
}

async function send(message, heading, body) {
  const buttons = new ActionRowBuilder().addComponents(
    await previousMessageButton(message),
    new ButtonBuilder()
      .setCustomId(`flags:userinfo:${message.author.id}`)
      .setLabel('See user info')
      .setStyle(ButtonStyle.Secondary),
  );

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(heading))
    .addSeparatorComponents(s => s.setDivider(false).setSpacing(SeparatorSpacingSize.Large))
    .addTextDisplayComponents(t => t.setContent(body))
    .addSeparatorComponents(s => s.setDivider(false))
    .addActionRowComponents(buttons);

  const channel = await message.client.channels.fetch(config.MESSAGE_LOG_CHANNEL_ID);
  await channel.send({ components: [container], flags: (1 << 15), allowedMentions: { parse: [] } });
}

const who = message => `<@${message.author.id}> (${message.author.id})`;

async function logEdit(oldMessage, newMessage) {
  const editedAt = newMessage.editedTimestamp ?? Date.now();
  await send(
    newMessage,
    `${PENCIL} **Edited Message**\n${who(newMessage)} edited a message in <#${newMessage.channelId}> at ${stamp(editedAt)}.`,
    `**Old message (sent ${stamp(oldMessage.createdTimestamp)}):**\n${quote(oldMessage, 1700)}\n\n`
      + `**New message (edited ${stamp(editedAt)}):**\n${quote(newMessage, 1700)}`,
  );
}

// Discord only records deletions of other people's messages, and adds repeats to
// the same entry by raising its count. So new counts have to be tracked.
const seen = new Map(); // audit entry id -> { count, spare, until }
const AUDIT_DELAY_MS = 1500; // the audit log is written slightly after the deletion
const FRESH_MS = 15_000;

const fetchDeletions = async (guild, limit) =>
  [...(await guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit })).entries.values()];

/** Remembers what is already in the audit log, so old entries are not blamed. */
async function primeAuditLog(guild) {
  for (const entry of await fetchDeletions(guild, 100)) {
    seen.set(entry.id, { count: entry.extra.count, spare: 0, until: 0 });
  }
}

/** The ID of whoever deleted someone else's message, or null if the author did. */
async function findDeleter(message) {
  await new Promise(resolve => setTimeout(resolve, AUDIT_DELAY_MS));
  const entries = await fetchDeletions(message.guild, 10);
  const now = Date.now();

  for (const entry of entries) {
    if (entry.targetId !== message.author.id || entry.extra.channel.id !== message.channelId) continue;

    let state = seen.get(entry.id);
    if (!state) {
      const isNew = now - entry.createdTimestamp < FRESH_MS;
      state = { count: isNew ? 0 : entry.extra.count, spare: 0, until: 0 };
      seen.set(entry.id, state);
    }
    if (entry.extra.count > state.count) {
      state.spare = (now < state.until ? state.spare : 0) + entry.extra.count - state.count;
      state.count = entry.extra.count;
      state.until = now + FRESH_MS;
    }
    if (state.spare > 0 && now < state.until) {
      state.spare -= 1;
      return entry.executorId;
    }
  }
  return null;
}

async function logDelete(message) {
  const deletedAt = Date.now();
  let deleterId = null;
  try {
    deleterId = await findDeleter(message);
  } catch (err) {
    console.error('[MessageLog] Could not read the audit log (needs View Audit Log):', err.message);
  }

  const action = deleterId
    ? `<@${deleterId}> (${deleterId}) deleted a message by ${who(message)}`
    : `${who(message)} deleted a message`;
  await send(
    message,
    `${TRASH} **Deleted Message**\n${action} in <#${message.channelId}> at ${stamp(deletedAt)}.`,
    quote(message, 3500),
  );
}

module.exports = { shouldLog, logEdit, logDelete, primeAuditLog };
