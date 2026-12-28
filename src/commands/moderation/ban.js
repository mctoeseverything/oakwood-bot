const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { punish } = require('../../utils/moderationService');
const { REASONS } = require('../../utils/moderationConfig');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a user')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(true)
      .addChoices(...REASONS.map(r => ({ name: r, value: r }))))
    .addStringOption(o => o.setName('duration').setDescription('e.g. 3d, 1mo, 1y. Leave blank for permanent')),

  async execute(interaction) {
    return punish(interaction, 'ban');
  },
};
