const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ContainerBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { getMemberByDiscordId, getMemberById } = require('../../utils/memberStore');
const { getFlagsByMemberId } = require('../../utils/flagStore');
const { getCases } = require('../../utils/caseStore');
const { hasModRole } = require('../../utils/moderationService');
const { ACTION_NAMES } = require('../../utils/moderationMessages');
const { formatDuration } = require('../../utils/duration');
const { ADMIN_ROLE_IDS } = require('../../utils/rolesConfig');

const stamp = date => `<t:${Math.floor(new Date(date).getTime() / 1000)}:D>`;

const PER_PAGE = 5;

const canView = member => hasModRole(member) || member.roles.cache.some(r => ADMIN_ROLE_IDS.includes(r.id));

async function buildHistory(discordId, record, page) {
  const [cases, flags] = await Promise.all([
    getCases(discordId, record?.member_id, 500),
    record ? getFlagsByMemberId(record.member_id) : [],
  ]);

  const caseLines = cases.map(c => {
    const length = c.type === 'mute' || c.type === 'ban' ? ` (${formatDuration(c.duration_ms)})` : '';
    const status = c.revoked ? ' *(reversed)*' : '';
    return `**#${c.case_id} ${ACTION_NAMES[c.type]}**${length} on ${stamp(c.created_at)} by <@${c.moderator_id}>${status}\n> ${c.reason}`;
  });
  // Older records from before the moderation system
  const flagLines = [...flags].map(f =>
    `**${f.type.toUpperCase()}** on ${stamp(f.created_at)}${f.moderator_id ? ` by <@${f.moderator_id}>` : ''}\n> ${String(f.reason).slice(0, 150)}`);

  const entries = [...caseLines, ...flagLines];
  const pages = Math.max(1, Math.ceil(entries.length / PER_PAGE));
  const current = Math.min(Math.max(page, 0), pages - 1);
  const body = entries.slice(current * PER_PAGE, (current + 1) * PER_PAGE).join('\n\n') || '*Nothing on record.*';

  const header = [
    `### <:flag:1587661167600472154> Moderation History`,
    `> **Discord:** <@${discordId}>`,
    `> **Member ID:** ${record ? `\`${record.member_id}\`` : 'Not verified'}`,
    record?.roblox_name ? `> **Roblox:** @${record.roblox_name} (\`${record.roblox_id}\`)` : null,
    record ? `> **Status:** ${record.verified && record.roblox_id ? 'Verified' : 'Unverified'}` : null,
    // Discord IDs contain the time the account was made
    `> **Account created:** <t:${Number(((BigInt(discordId) >> 22n) + 1420070400000n) / 1000n)}:D>`,
    `> **Entries:** ${entries.length}`,
  ].filter(Boolean).join('\n');

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(header))
    .addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large))
    .addTextDisplayComponents(t => t.setContent(body));

  if (pages > 1) {
    const button = (id, label, disabled) => new ButtonBuilder()
      .setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      button(`flags:prev:${discordId}:${current - 1}`, 'Previous', current === 0),
      button('flags:count', `Page ${current + 1}/${pages}`, true),
      button(`flags:next:${discordId}:${current + 1}`, 'Next', current === pages - 1),
    ));
  }

  return { components: [container], flags: (1 << 15), allowedMentions: { parse: [] } };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('flags')
    .setDescription('View moderation history for a user')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('Discord user to look up'))
    .addStringOption(opt =>
      opt.setName('memberid')
        .setDescription('Member ID to look up (e.g. ABC123)')),

  async execute(interaction) {
    await interaction.deferReply({ flags: (1 << 6) });
    if (!canView(interaction.member)) {
      return interaction.editReply({ content: '<:unallowed:1587663906669723789> You do not have permission to use this command.' });
    }

    const user     = interaction.options.getUser('user');
    const memberId = interaction.options.getString('memberid');
    if (!user && !memberId) {
      return interaction.editReply({ content: '<:yallert:1587663686774956113> Please provide a user or Member ID.' });
    }

    const record = memberId
      ? await getMemberById(memberId.toUpperCase())
      : await getMemberByDiscordId(user.id);
    if (memberId && !record) return interaction.editReply({ content: '<:yallert:1587663686774956113> No member found.' });

    return interaction.editReply(await buildHistory(record?.discord_id ?? user.id, record, 0));
  },

  async handleButton(interaction) {
    if (!canView(interaction.member)) {
      return interaction.reply({ content: '<:unallowed:1587663906669723789> You do not have permission to do that.', flags: (1 << 6) });
    }
    const [, action, discordId, page] = interaction.customId.split(':');
    // "See user info" on message logs opens a new private reply
    const fromLog = action === 'userinfo';
    if (fromLog) await interaction.deferReply({ flags: (1 << 6) });
    else await interaction.deferUpdate();
    const record = await getMemberByDiscordId(discordId);
    return interaction.editReply(await buildHistory(discordId, record, fromLog ? 0 : Number(page)));
  },
};
