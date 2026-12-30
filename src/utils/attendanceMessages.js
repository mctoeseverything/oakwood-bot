const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
} = require('discord.js');

const ROLE_META = {
  'host':        { label: 'Host'        },
  'co-host':     { label: 'Co-Host'     },
  'trainer-a':   { label: 'Trainer A'   },
  'assistant-a': { label: 'Assistant A' },
  'trainer-b':   { label: 'Trainer B'   },
  'assistant-b': { label: 'Assistant B' },
  'trainer-c':   { label: 'Trainer C'   },
  'assistant-c': { label: 'Assistant C' },
  'trainer-d':   { label: 'Trainer D'   },
  'assistant-d': { label: 'Assistant D' },
  'spectator':   { label: 'Spectator'   },
};

function getRoleLabel(key) {
  return ROLE_META[key]?.label ?? key;
}

const STATUS_META = {
  present: { label: 'Present', emoji: '<:success:1587663343479689398>' },
  absent:  { label: 'Absent',  emoji: '<:error:1587663474358624297>' },
  late:    { label: 'Late',    emoji: '🕐' },
  excused: { label: 'Excused', emoji: '🟡' },
};

function buildAttendanceMarkingMessage(attSession) {
  const allDone = attSession.attendees.every(a => a.status !== null);

  const statusLines = attSession.attendees.map(a => {
    const badge = a.status
      ? `${STATUS_META[a.status].emoji} ${STATUS_META[a.status].label}`
      : '⬜ Unmarked';
    return `> <@${a.userId}> — **${getRoleLabel(a.role)}** · ${badge}`;
  }).join('\n');

  const headerText = attSession.finalized
    ? `### <:success:1587663343479689398> Attendance Finalized — Session \`${attSession.sessionId}\``
    : `### 📋 Attendance — Session \`${attSession.sessionId}\``;

  const subText = attSession.finalized
    ? `Attendance has been recorded and submitted.`
    : `Click **Mark Attendance** to open the marking form.`;

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t =>
      t.setContent(`${headerText}\n${subText}`),
    )
    .addSeparatorComponents(s =>
      s.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(t =>
      t.setContent(statusLines),
    )
    .addSeparatorComponents(s =>
      s.setDivider(false).setSpacing(SeparatorSpacingSize.Small),
    );

  const pages = Math.ceil(attSession.attendees.length / 5);
  const buttons = [];

  for (let i = 0; i < pages; i++) {
    const slice = attSession.attendees.slice(i * 5, i * 5 + 5);
    const label = pages === 1
      ? 'Mark Attendance'
      : `Mark Page ${i + 1} (${slice.map(a => getRoleLabel(a.role)).join(', ')})`;
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`attendance:open_form:${attSession.sessionId}:${i}`)
        .setLabel(label)
        .setEmoji('📝')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(attSession.finalized),
    );
  }

  buttons.push(
    new ButtonBuilder()
      .setCustomId(`attendance:finalize:${attSession.sessionId}`)
      .setLabel('Finalize Attendance')
      .setEmoji('📨')
      .setStyle(ButtonStyle.Success)
      .setDisabled(attSession.finalized || !allDone),
  );

  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
  }

  const sessionIdDisplay = new TextDisplayBuilder()
    .setContent(`Session ID: \`${attSession.sessionId}\``);

  return {
    components: [container, sessionIdDisplay, ...rows],
    flags: (1 << 15),
  };
}

function buildAttendanceFormMessage(attSession, page) {
  const pageAttendees = attSession.attendees.slice(page * 5, page * 5 + 5);
  const pages         = Math.ceil(attSession.attendees.length / 5);
  const title         = pages === 1
    ? '### 📝 Mark Attendance'
    : `### 📝 Mark Attendance — Page ${page + 1}/${pages}`;

  const statusLines = pageAttendees.map(a => {
    const badge = a.status
      ? `${STATUS_META[a.status].emoji} ${STATUS_META[a.status].label}`
      : '⬜ Unmarked';
    return `> **${getRoleLabel(a.role)}** — <@${a.userId}> · ${badge}`;
  }).join('\n');

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t =>
      t.setContent(`${title}\nSession \`${attSession.sessionId}\` — select a status for each person below.`),
    )
    .addSeparatorComponents(s =>
      s.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(t =>
      t.setContent(statusLines),
    )
    .addSeparatorComponents(s =>
      s.setDivider(false).setSpacing(SeparatorSpacingSize.Small),
    );

  const selectRows = pageAttendees.map(a =>
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`attendance:set_status:${attSession.sessionId}:${a.userId}`)
        .setPlaceholder(`${getRoleLabel(a.role)} — select status...`)
        .addOptions(
          Object.entries(STATUS_META).map(([key, meta]) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(meta.label)
              .setEmoji(meta.emoji)
              .setValue(key)
              .setDefault(a.status === key),
          ),
        ),
    )
  );

  const doneRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`attendance:close_form:${attSession.sessionId}`)
      .setLabel('Done')
      .setEmoji('<:success:1587663343479689398>')
      .setStyle(ButtonStyle.Success),
  );

  return {
    components: [container, ...selectRows, doneRow],
    flags: (1 << 15) | (1 << 6),
  };
}

function buildAttendanceLog(attSession) {
  const now    = Math.floor(Date.now() / 1000);
  const groups = { present: [], late: [], excused: [], absent: [] };
  for (const a of attSession.attendees) {
    (groups[a.status] ?? groups.absent).push(a);
  }

  function fmt(emoji, label, entries) {
    if (!entries.length) return null;
    return [`**${emoji} ${label}**`, ...entries.map(a => `> <@${a.userId}> — ${getRoleLabel(a.role)}`)].join('\n');
  }

  const sections = [
    fmt('<:success:1587663343479689398>', 'Present', groups.present),
    fmt('🕐', 'Late',    groups.late),
    fmt('🟡', 'Excused', groups.excused),
    fmt('<:error:1587663474358624297>', 'Absent',  groups.absent),
  ].filter(Boolean);

  const container = new ContainerBuilder()
    .addTextDisplayComponents(t =>
      t.setContent(
        `### 📋 Attendance Log — Session \`${attSession.sessionId}\`\n` +
        `> **Host:** <@${attSession.hostId}>\n` +
        `> **Recorded:** <t:${now}:F>\n` +
        `> **Total Attendees:** ${attSession.attendees.length}`,
      ),
    )
    .addSeparatorComponents(s =>
      s.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(t =>
      t.setContent(sections.join('\n\n')),
    );

  return {
    components: [container],
    flags: (1 << 15),
  };
}

module.exports = {
  buildAttendanceMarkingMessage,
  buildAttendanceFormMessage,
  buildAttendanceLog,
  getRoleLabel,
};