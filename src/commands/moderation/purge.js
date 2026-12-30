const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { hasModRole, sendModLog } = require('../../utils/moderationService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('purge')
    .setDescription('Bulk delete recent messages in this channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName('amount').setDescription('How many messages (1-100)')
      .setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption(o => o.setName('user').setDescription('Only delete messages from this user')),

  async execute(interaction) {
    await interaction.deferReply({ flags: (1 << 6) });
    if (!hasModRole(interaction.member)) {
      return interaction.editReply({ content: '<:unallowed:1587663906669723789> You do not have permission to use moderation commands.' });
    }

    const amount = interaction.options.getInteger('amount', true);
    const user = interaction.options.getUser('user');
    const { channel } = interaction;

    try {
      // With a user filter, search the last 100 messages
      const recent = await channel.messages.fetch({ limit: user ? 100 : amount });
      const chosen = [...recent.values()]
        .filter(m => !m.pinned && (!user || m.author.id === user.id))
        .slice(0, amount);
      // Discord cannot bulk delete messages older than 14 days
      const deleted = chosen.length ? (await channel.bulkDelete(chosen, true)).size : 0;

      if (deleted) {
        await sendModLog(interaction.client, {
          content: `<:broom:1587663201598963873> <@${interaction.user.id}> deleted ${deleted} message(s)${user ? ` from <@${user.id}>` : ''} in <#${channel.id}>.`,
          allowedMentions: { parse: [] },
        });
      }
      return interaction.editReply({ content: `<:broom:1587663201598963873> Deleted ${deleted} message(s). Pinned messages and those older than 14 days are kept.` });
    } catch (err) {
      console.error('[Purge] Failed:', err.message);
      return interaction.editReply({ content: '<:error:1587663474358624297> Could not delete. Check that Atlas has View Channel, Read Message History and Manage Messages here.' });
    }
  },
};
