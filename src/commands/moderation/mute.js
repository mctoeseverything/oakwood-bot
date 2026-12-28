const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { punish } = require('../../utils/moderationService');
const { REASONS } = require('../../utils/moderationConfig');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Time out a user')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(true)
      .addChoices(...REASONS.map(r => ({ name: r, value: r }))))
    .addStringOption(o => o.setName('duration').setDescription('e.g. 30m, 6h, 3d (max 28d)').setRequired(true)),

  async execute(interaction) {
    return punish(interaction, 'mute');
  },
};
