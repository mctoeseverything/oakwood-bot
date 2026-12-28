const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { punish } = require('../../utils/moderationService');
const { REASONS } = require('../../utils/moderationConfig');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a user')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(true)
      .addChoices(...REASONS.map(r => ({ name: r, value: r })))),

  async execute(interaction) {
    return punish(interaction, 'kick');
  },
};
