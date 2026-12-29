const crypto = require('crypto');

const LIFETIME_MS = 10 * 60 * 1000; // matches the verification link
const COOKIE = 'atlas_verify';

const hmac = body => crypto.createHmac('sha256', `verify-state:${process.env.CLIENT_SECRET}`)
  .update(body).digest('base64url');

/** Packs data so that any edit is detected. */
function signState(data) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + LIFETIME_MS })).toString('base64url');
  return `${body}.${hmac(body)}`;
}

/** Returns the data, or null if it was edited, expired or came from another browser. */
function readState(state, req) {
  if (typeof state !== 'string') return null;
  const [body, signature] = state.split('.');
  if (!body || !signature) return null;

  const expected = Buffer.from(hmac(body));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (data.exp < Date.now()) return null;

  // Stops someone sending their half-finished verification link to another person
  const cookies = String(req.headers.cookie ?? '').split(';').map(c => c.trim());
  return cookies.includes(`${COOKIE}=${data.nonce}`) ? data : null;
}

/** Ties this verification attempt to the browser that started it. */
function startSession(res) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const secure = String(process.env.VERIFY_URL ?? '').startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${nonce}; Path=/; Max-Age=${LIFETIME_MS / 1000}; HttpOnly; SameSite=Lax${secure}`);
  return nonce;
}

module.exports = { signState, readState, startSession };
