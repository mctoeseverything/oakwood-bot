const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ContainerBuilder,
  SeparatorSpacingSize,
} = require('discord.js');
const store = require('../../utils/caseStore');
const { hasModRole, handleConfirmation, sendModLog } = require('../../utils/moderationService');
const { ACTION_NAMES } = require('../../utils/moderationMessages');
const { formatDuration } = require('../../utils/duration');
const { REASONS } = require('../../utils/moderationConfig');

const stamp = date => `<t:${Math.floor(new Date(date).getTime() / 1000)}:f>`;

function buildCase(c) {
  const lines = [
    `> **User:** <@${c.discord_id}> (\`${c.discord_id}\`)`,
    `> **Member ID:** ${c.member_id ? `\`${c.member_id}\`` : 'Not verified'}`,
    `> **Moderator:** <@${c.moderator_id}>`,
    `> **Date:** ${stamp(c.created_at)}`,
    `> **Reason:** ${c.reason}`,
  ];
  if (c.type === 'mute' || c.type === 'ban') {
    lines.push(`> **Duration:** ${formatDuration(c.duration_ms)}`);
    if (c.expires_at) lines.push(`> **Expires:** ${stamp(c.expires_at)}`);
    lines.push(`> **In effect:** ${c.active ? 'Yes' : 'No'}`);
  }
  if (c.revoked) lines.push('> **Reversed:** Yes');

  const extra = [
    ...(c.notes ?? []).slice(-8).map(n => `<:scroll:1587662963102449764> <@${n.author_id}> ${stamp(n.at)}\n> ${n.text.replace(/\n/g, ' ')}`),
    ...(c.edits ?? []).slice(-5).map(e => `<:pencil:1587657390461947965> <@${e.editor_id}> changed the reason from "${e.old_reason}" ${stamp(e.at)}`),
  ].join('\n').slice(0, 3000);

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(`### Case #${c.case_id}: ${ACTION_NAMES[c.type]}\n${lines.join('\n')}`));
  if (extra) {
    container
      .addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
      .addTextDisplayComponents(t => t.setContent(extra));
  }
  return { components: [container], flags: (1 << 15), allowedMentions: { parse: [] } };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('case')
    .setDescription('View or edit a moderation case')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand(sub => sub
      .setName('view')
      .setDescription('View a case')
      .addIntegerOption(o => o.setName('number').setDescription('Case number').setRequired(true).setMinValue(1)))
    .addSubcommand(sub => sub
      .setName('edit')
      .setDescription('Change the reason or add a staff note')
      .addIntegerOption(o => o.setName('number').setDescription('Case number').setRequired(true).setMinValue(1))
      .addStringOption(o => o.setName('reason').setDescription('New reason')
        .addChoices(...REASONS.map(r => ({ name: r, value: r }))))
      .addStringOption(o => o.setName('note').setDescription('Staff-only note').setMaxLength(500))),

  async execute(interaction) {
    await interaction.deferReply({ flags: (1 << 6) });
    if (!hasModRole(interaction.member)) {
      return interaction.editReply({ content: '<:unallowed:1587663906669723789> You do not have permission to use moderation commands.' });
    }

    const number = interaction.options.getInteger('number', true);
    let found = await store.getCase(number);
    if (!found) return interaction.editReply({ content: `<:yallert:1587663686774956113> Case #${number} does not exist.` });

    if (interaction.options.getSubcommand() === 'edit') {
      const reason = interaction.options.getString('reason');
      const note = interaction.options.getString('note');
      if (!reason && !note) return interaction.editReply({ content: '<:yallert:1587663686774956113> Give a new reason, a note, or both.' });
      if (reason && found.type.startsWith('un')) {
        return interaction.editReply({ content: '<:yallert:1587663686774956113> Reversal reasons cannot be changed. You can add a note.' });
      }

      found = await store.editCase(number, { editorId: interaction.user.id, reason, note });
      await sendModLog(interaction.client, {
        content: `<:pencil:1587657390461947965> Case #${number} edited by <@${interaction.user.id}>.${reason ? ` Reason: **${reason}**.` : ''}${note ? ' Note added.' : ''}`,
        allowedMentions: { parse: [] },
      });
    }

    return interaction.editReply(buildCase(found));
  },

  // Continue and Cancel on history notices
  async handleButton(interaction) {
    return handleConfirmation(interaction);
  },
};
