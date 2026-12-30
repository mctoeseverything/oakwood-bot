const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ContainerBuilder,
  SeparatorSpacingSize,
} = require('discord.js');

const { getRankban } = require('../../utils/rankbanStore');
const axios = require('axios');
const { getMemberByRobloxId } = require('../../utils/memberStore');
const { ROBLOX_GROUP_ID, RANK_MANAGER_ROLE_IDS, MANUAL_RANK_MIN } = require('../../utils/rolesConfig');
const { logRankChange, logRankBlocked } = require('../../utils/logger');
const {
  fetchGroupRoles,
  fetchMembership,
  resolveCurrentRole,
  getExecutor,
  executorNote,
  setRank,
} = require('../../utils/robloxRanks');

async function resolveRobloxUser(username) {
  const res = await axios.post(
    'https://users.roblox.com/v1/usernames/users',
    { usernames: [username], excludeBannedUsers: false },
  );
  const user = res.data.data?.[0];
  if (!user) return null;
  return { id: String(user.id), name: user.name };
}

function hasRankManagerRole(member) {
  if (!Array.isArray(RANK_MANAGER_ROLE_IDS) || RANK_MANAGER_ROLE_IDS.length === 0) return false;
  return member.roles.cache.some(r => RANK_MANAGER_ROLE_IDS.includes(r.id));
}

async function errorReply(interaction, message) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent(`### <:yallert:1587663686774956113> Action Blocked\n${message}`));
  return interaction.editReply({ components: [container], flags: (1 << 15) });
}

// Refuse a rank change on policy grounds, and record the attempt
async function blockReply(interaction, message, note = '') {
  await logRankBlocked({
    action: 'Promotion',
    robloxName: interaction.options.getString('roblox_username').trim(),
    by: interaction.user.id,
    reason: message.replace(/^<:\w+:\d+> /, ''),
  });
  return errorReply(interaction, message + note);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('promote')
    .setDescription('Promote a Roblox user up by one rank')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption(opt =>
      opt.setName('roblox_username')
        .setDescription('The Roblox username to promote')
        .setRequired(true))
    .addStringOption(opt =>
      opt.setName('reason')
        .setDescription('Reason for this promotion')
        .setRequired(true)),

  async execute(interaction, client) {
    await interaction.deferReply({ flags: (1 << 6) });

    if (!hasRankManagerRole(interaction.member)) {
      return blockReply(interaction, '<:unallowed:1587663906669723789> You do not have permission to use rank management commands.');
    }

    const username = interaction.options.getString('roblox_username').trim();
    const reason   = interaction.options.getString('reason');

    // Resolve Roblox username → ID
    let robloxUser;
    try {
      robloxUser = await resolveRobloxUser(username);
    } catch (err) {
      console.error('[Promote] Roblox username lookup error:', err.message);
      return errorReply(interaction, 'Failed to look up that Roblox username. Please try again.');
    }

    if (!robloxUser) {
      return errorReply(interaction, `No Roblox user found with the username **${username}**.`);
    }
const rankban = await getRankban(robloxUser.id);
if (rankban) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(t =>
      t.setContent(
        '### <:lock:1587968109292027954> Rank Change Failed\nThe person you are trying to change has a rankban active. Ask a member of Corporate for assistance.',
      ),
    );
  await logRankBlocked({
    action: 'Promotion',
    robloxName: robloxUser.name,
    by: interaction.user.id,
    reason: 'This user has an active rank ban.',
  });
  return interaction.editReply({ components: [container], flags: (1 << 15) });
}
    // Fetch roles + executor rank + target membership in parallel
    let roles, executor, targetMembership;
    try {
      roles = await fetchGroupRoles();
      [executor, targetMembership] = await Promise.all([
        getExecutor(interaction.user.id, roles),
        fetchMembership(robloxUser.id),
      ]);
    } catch (err) {
      console.error('[Promote] Fetch error:', err.message);
      return errorReply(interaction, 'Failed to fetch data from Roblox. Please try again.');
    }

    const executorRank = executor.rank;

    if (!targetMembership) {
      return errorReply(interaction, `**@${robloxUser.name}** is not in the Roblox group.`);
    }

    // Block self-promotion (if executor's Roblox account matches target)
    if (executor.robloxId === robloxUser.id) {
      return blockReply(interaction, 'You cannot change your own rank.');
    }

    const { index: currentIndex, role: oldRole } = resolveCurrentRole(roles, targetMembership);

    if (oldRole?.rank >= MANUAL_RANK_MIN || (currentIndex !== -1 && roles[currentIndex + 1]?.rank >= MANUAL_RANK_MIN)) {
      return blockReply(interaction, `Rank changes cannot be applied to rank ${MANUAL_RANK_MIN} and higher. Please contact Corporate for a manual adjustment.`);
    }

    if (oldRole && oldRole.rank >= executorRank) {
      return blockReply(interaction, `You cannot promote **@${robloxUser.name}** — their current rank (**${oldRole.rank} — ${oldRole.name}**) is equal to or higher than yours (**${executorRank}**).`, executorNote(executor));
    }

    if (currentIndex === -1 || currentIndex >= roles.length - 1) {
      return errorReply(interaction, `**@${robloxUser.name}** is already at the highest rank or their rank could not be determined.`);
    }

    const newRole = roles[currentIndex + 1];

    if (newRole.rank >= executorRank) {
      return blockReply(interaction, `You cannot promote **@${robloxUser.name}** to **${newRole.rank} — ${newRole.name}** — that rank is equal to or higher than yours (**${executorRank}**).`, executorNote(executor));
    }

    try {
      await setRank(roles, targetMembership, newRole);
    } catch (err) {
      console.error('[Promote] Update error:', err.response?.data ?? err.message);
      return errorReply(interaction, 'Failed to update rank on Roblox. Make sure your Open Cloud key has group write access.');
    }

    // Check if this Roblox user is linked to a DB member and in the server
    const dbRecord = await getMemberByRobloxId(robloxUser.id);
    let discordLine = '> **Discord:** Not assigned';
    let memberId = 'Not assigned';

    if (dbRecord) {
      memberId = dbRecord.member_id;
      try {
        await interaction.guild.members.fetch(dbRecord.discord_id);
        discordLine = `> **Discord:** <@${dbRecord.discord_id}>`;
      } catch {
        discordLine = `> **Discord:** ${dbRecord.discord_name} *(not in server)*`;
      }
    }

    const container = new ContainerBuilder()
      .addTextDisplayComponents(t => t.setContent('### <:uparrow:1587882551303999548> Promoted'))
      .addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Large))
      .addTextDisplayComponents(t =>
        t.setContent([
          `> **Roblox:** @${robloxUser.name}`,
          discordLine,
          `> **Member ID:** ${memberId}`,
          `> **Previous Rank:** **${oldRole?.rank ?? '?'}** — ${oldRole?.name ?? 'Unknown'}`,
          `> **New Rank:** **${newRole.rank}** — ${newRole.name}`,
          `> **Reason:** ${reason}`,
          `> **By:** <@${interaction.user.id}>`,
        ].join('\n')),
      );

    await logRankChange({
      robloxName: robloxUser.name,
      memberId,
      discordId: dbRecord?.discord_id ?? null,
      by: interaction.user.id,
      oldRank: oldRole ? `${oldRole.rank} — ${oldRole.name}` : 'Unknown',
      newRank: `${newRole.rank} — ${newRole.name}`,
      action: 'Promoted',
      reason,
    });

    return interaction.editReply({ components: [container], flags: (1 << 15) });
  },
};