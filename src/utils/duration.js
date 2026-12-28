/** Durations: 3m (minutes), 6h, 1d, 3mo (30-day months), 1y. Can be combined: 1d6h */
const MIN = 60_000;
const UNITS = { y: 525_600 * MIN, mo: 43_200 * MIN, d: 1_440 * MIN, h: 60 * MIN, m: MIN };

function parseDuration(input) {
  const clean = String(input ?? '').toLowerCase().replace(/\s+/g, '');
  if (!/^(\d+(mo|y|d|h|m))+$/.test(clean)) return null;
  let total = 0;
  for (const [, amount, unit] of clean.matchAll(/(\d+)(mo|y|d|h|m)/g)) {
    total += Number(amount) * UNITS[unit];
  }
  return total > 0 ? total : null;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function formatDuration(ms) {
  if (ms == null) return 'Permanent';
  const names = [['y', 'year'], ['mo', 'month'], ['week', 'week'], ['d', 'day'], ['h', 'hour'], ['m', 'minute']];
  const size = { ...UNITS, week: 7 * UNITS.d };
  // Use a single unit when it divides evenly
  for (const [unit, name] of names) {
    if (ms % size[unit] === 0) return plural(ms / size[unit], name);
  }
  const parts = [];
  let rest = ms;
  for (const [unit, name] of [['d', 'day'], ['h', 'hour'], ['m', 'minute']]) {
    const n = Math.floor(rest / UNITS[unit]);
    if (n) parts.push(plural(n, name));
    rest %= UNITS[unit];
  }
  return parts.join(', ');
}

module.exports = { parseDuration, formatDuration };
