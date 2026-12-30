const mongoose = require('mongoose');

async function connect() {
  if (mongoose.connection.readyState === 1) return;
  await mongoose.connect(process.env.MONGODB_URI);
}

const caseSchema = new mongoose.Schema({
  case_id:      { type: Number, required: true, unique: true },
  member_id:    { type: String, default: null }, // null if never verified
  discord_id:   { type: String, required: true, index: true },
  roblox_id:    { type: String, default: null }, // kept on bans to spot ban evasion
  type:         { type: String, required: true, enum: ['warn', 'mute', 'kick', 'ban', 'unwarn', 'unmute', 'unban'] },
  reason:       { type: String, required: true },
  moderator_id: { type: String, required: true },
  duration_ms:  { type: Number, default: null },
  expires_at:   { type: Date, default: null },
  active:       { type: Boolean, default: false }, // a mute or ban still in effect
  revoked:      { type: Boolean, default: false }, // reversed by a moderator
  created_at:   { type: Date, default: Date.now },
  notes:        { type: [{ author_id: String, text: String, at: Date }], default: [] }, // staff only
  edits:        { type: [{ editor_id: String, old_reason: String, at: Date }], default: [] },
});

const Case = mongoose.models.ModCase || mongoose.model('ModCase', caseSchema);

const counterSchema = new mongoose.Schema({ _id: String, value: Number });
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

const PUNISHMENTS = ['warn', 'mute', 'kick', 'ban'];

async function createCase(data) {
  await connect();
  const counter = await Counter.findOneAndUpdate(
    { _id: 'modcase' },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  const doc = await Case.create({ ...data, case_id: counter.value });
  return doc.toObject();
}

async function deleteCase(caseId) {
  await connect();
  await Case.deleteOne({ case_id: caseId });
}

async function getCase(caseId) {
  await connect();
  return Case.findOne({ case_id: caseId }).lean();
}

/** Cases follow both the Discord ID and the member ID. */
function userQuery(discordId, memberId) {
  return memberId ? { $or: [{ discord_id: discordId }, { member_id: memberId }] } : { discord_id: discordId };
}

async function getCases(discordId, memberId = null, limit = 10) {
  await connect();
  return Case.find(userQuery(discordId, memberId)).sort({ case_id: -1 }).limit(limit).lean();
}

async function getActiveWarnings(discordId) {
  await connect();
  return Case.find({ discord_id: discordId, type: 'warn', revoked: false }).sort({ case_id: -1 }).limit(25).lean();
}

async function revokeCase(caseId) {
  await connect();
  await Case.updateOne({ case_id: caseId }, { $set: { revoked: true, active: false } });
}

/** Marks the latest mute or ban as reversed by a moderator. */
async function revokeLatest(discordId, type) {
  await connect();
  // Does not rely on `active`, which the unban event may already have cleared
  await Case.findOneAndUpdate(
    { discord_id: discordId, type, revoked: false },
    { $set: { revoked: true, active: false } },
    { sort: { case_id: -1 } },
  );
}

/** Ends any mute or ban still marked as in effect. */
async function endActive(discordId, type, { exceptCaseId = null } = {}) {
  await connect();
  const query = { discord_id: discordId, type, active: true };
  if (exceptCaseId) query.case_id = { $ne: exceptCaseId };
  await Case.updateMany(query, { $set: { active: false } });
}

async function getExpired(now = new Date()) {
  await connect();
  return Case.find({ active: true, expires_at: { $ne: null, $lte: now } }).lean();
}

/** Bans in effect on other accounts that share this Roblox account. */
async function findLinkedBans(discordId, robloxId, linkedDiscordIds) {
  await connect();
  return Case.find({
    type: 'ban', active: true, revoked: false, discord_id: { $ne: discordId },
    $or: [{ roblox_id: robloxId }, { discord_id: { $in: linkedDiscordIds } }],
  }).sort({ case_id: -1 }).limit(5).lean();
}

async function deactivate(caseId) {
  await connect();
  await Case.updateOne({ case_id: caseId }, { $set: { active: false } });
}

/** Punishments on record that have not been reversed. */
async function countPunishments(discordId, memberId = null) {
  await connect();
  return Case.countDocuments({ ...userQuery(discordId, memberId), type: { $in: PUNISHMENTS }, revoked: false });
}

async function editCase(caseId, { editorId, reason, note }) {
  await connect();
  const current = await Case.findOne({ case_id: caseId }).lean();
  if (!current) return null;
  const update = { $push: {} };
  if (reason && reason !== current.reason) {
    update.$set = { reason };
    update.$push.edits = { editor_id: editorId, old_reason: current.reason, at: new Date() };
  }
  if (note) update.$push.notes = { author_id: editorId, text: note, at: new Date() };
  if (!Object.keys(update.$push).length) return current;
  return Case.findOneAndUpdate({ case_id: caseId }, update, { returnDocument: 'after' }).lean();
}

module.exports = {
  editCase,
  createCase, deleteCase, getCase, getCases, getActiveWarnings,
  revokeCase, revokeLatest, endActive, getExpired, deactivate, findLinkedBans, countPunishments,
};
