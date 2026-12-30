/** Settings for the moderation system. */
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

module.exports = {
  MOD_ROLE_IDS: ['1587253716606787755', '1512630272015994930'],
  MOD_LOG_CHANNEL_ID: '1512477979199016960',
  MESSAGE_LOG_CHANNEL_ID: '1512602175375806685', // edited and deleted messages
  MESSAGE_LOG_IGNORED_CHANNEL_IDS: [], // channels or categories that are never logged
  SERVER_INVITE_URL: 'https://discord.gg/7NgHSzXMDq', // Rejoin Server button
  APPEAL_URL: 'https://appeal.gg/7NgHSzXMDq',
  EMOJI: '<:ambershield:1511380341514834000>',

  DAY,
  MAX_MUTE_MS: 28 * DAY,
  MAX_BAN_MS: 365 * DAY,
  MUTE_APPEAL_MIN_MS: 3 * DAY,
  BAN_APPEAL_MIN_MS: 30 * DAY,

  // Moderators are told about a user's recent history before punishing them again.
  HISTORY_WINDOW_MS: 60 * DAY,
  // Reasons in the same group count as similar. A reason always matches itself.
  SIMILAR_REASONS: [
    ['Chat Flood/Spam', 'Unreasonable pings/ping spam', 'Unallowed Advertisement', 'Raiding'],
    ['Disrespect', 'Drama', 'Threats', 'Discriminatory remarks or actions', 'Excessive profanity'],
    ['NSFW content/images', 'Sensitive Topics'],
    ['Uncooperative with Moderators', 'Consequence Evasion'],
  ],

  REASONS: [
    'Disrespect',
    'NSFW content/images',
    'Excessive profanity',
    'Discriminatory remarks or actions',
    'Chat Flood/Spam',
    'Unallowed Advertisement',
    'Sensitive Topics',
    'Unreasonable pings/ping spam',
    'Threats',
    'Impersonation',
    'Raiding',
    'Uncooperative with Moderators',
    'Consequence Evasion',
    'Drama',
    'Noncompliant with Discord TOS (includes underage)',
  ],
};