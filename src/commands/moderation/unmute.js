const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { reverse } = require('../../utils/moderationService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Lift a mute')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Why this is being reversed').setRequired(true).setMaxLength(300)),

  async execute(interaction) {
    return reverse(interaction, 'unmute');
  },
};
