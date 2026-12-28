const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { reverse } = require('../../utils/moderationService');
const { hasModRole } = require('../../utils/moderationService');
const { getActiveWarnings } = require('../../utils/caseStore');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unwarn')
    .setDescription('Remove a warning')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true))
    .addIntegerOption(o => o.setName('case').setDescription('The warning case number').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('reason').setDescription('Why this is being reversed').setRequired(true).setMaxLength(300)),

  async handleAutocomplete(interaction) {
    const userId = interaction.options.get('user')?.value;
    if (!userId || !hasModRole(interaction.member)) return interaction.respond([]);
    const warnings = await getActiveWarnings(userId);
    return interaction.respond(warnings.map(w => ({ name: `#${w.case_id}: ${w.reason}`.slice(0, 100), value: w.case_id })));
  },

  async execute(interaction) {
    return reverse(interaction, 'unwarn');
  },
};
