/**
 * Every page the verification website shows.
 * Plain HTML and CSS with no outside files, so there's nothing extra to host.
 */
const { SERVER_INVITE_URL } = require('../utils/moderationConfig');

// Change this date when you change the wording of the privacy policy or terms
const POLICY_UPDATED = 'December 28, 2026';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const CSS = `
:root {
  --bg: #f7f4ee; --card: #ffffff; --line: #e8e1d4; --text: #221d14; --muted: #6b6254;
  --amber: #ffd580; --amber-ink: #8a5a00; --ok: #17803d; --ok-bg: #e6f5ec; --bad: #b4232a; --bad-bg: #fbe9ea;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #15130f; --card: #1f1c17; --line: #332e25; --text: #f4efe6; --muted: #b3aa9a;
    --amber-ink: #ffd580; --ok: #5ad58a; --ok-bg: #17301f; --bad: #ff8d92; --bad-bg: #38191b;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center;
  background: var(--bg); color: var(--text); line-height: 1.6;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
body::before { content: ""; position: fixed; inset: 0 0 auto 0; height: 4px; background: var(--amber); }
header { display: flex; justify-content: center; padding: 36px 20px 20px; }
header img { display: block; width: 64px; height: 64px; }
main { flex: 1; width: 100%; max-width: 460px; padding: 0 16px 36px; display: flex; flex-direction: column; justify-content: center; }
main.wide { max-width: 720px; justify-content: flex-start; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 32px 28px; }
.center { text-align: center; }
h1 { margin: 0 0 8px; font-size: 1.5rem; line-height: 1.3; }
h2 { margin: 28px 0 4px; font-size: 1.05rem; }
p { margin: 8px 0; color: var(--muted); }
a { color: var(--amber-ink); }
.badge { width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 50%; display: grid; place-items: center; }
.badge svg { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.badge.ok { background: var(--ok-bg); color: var(--ok); }
.badge.bad { background: var(--bad-bg); color: var(--bad); }
.label { display: block; font-size: .75rem; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.id { margin: 20px 0; padding: 14px; border: 1px solid var(--amber); border-radius: 12px; }
.id strong { font-family: ui-monospace, Consolas, monospace; font-size: 1.6rem; letter-spacing: .14em; color: var(--amber-ink); }
dl { margin: 0; text-align: left; border-top: 1px solid var(--line); }
dl div { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--line); }
dt { color: var(--muted); } dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; text-align: right; }
ol { text-align: left; padding-left: 20px; color: var(--muted); }
.button {
  display: inline-block; margin-top: 18px; padding: 11px 22px; border-radius: 10px;
  background: var(--amber); color: #221d14; font-weight: 700; text-decoration: none;
}
.button:hover { filter: brightness(1.07); }
a:focus-visible { outline: 2px solid var(--amber-ink); outline-offset: 3px; }
`;

// The Amber Corporation tree, stored here so there's no separate image file to host
const ICON = 'data:image/png;base64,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';

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

function layout(title, body, { wide = false } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · Amber Corporation</title>
  <link rel="icon" href="${ICON}">
  <style>${CSS}</style>
</head>
<body>
  <header><img src="${ICON}" alt="Amber Corporation"></header>
  <main${wide ? ' class="wide"' : ''}>
    <div class="card">${body}</div>
  </main>
</body>
</html>`;
}

const serverButton = `<a class="button" href="${SERVER_INVITE_URL}">Open the Discord server</a>`;

function homePage() {
  return layout('Verification', `<div class="center">
      <h1>Link your accounts</h1>
      <p>Verification connects your Discord and Roblox accounts so you can access our server.</p>
    </div>
    <ol>
      <li>Press <b>Begin Verification</b> in our Discord server.</li>
      <li>Open your private session link.</li>
      <li>Approve Discord, then Roblox.</li>
    </ol>
    <div class="center">${serverButton}</div>`);
}

function successPage({ isNew, memberId, discordUsername, robloxUsername }) {
  return layout('Verified', `<div class="center">
      <div class="badge ok">${CHECK}</div>
      <h1>${isNew ? "You're verified" : 'Your accounts are updated'}</h1>
      <p>You can close this tab and head back to Discord.</p>
      <div class="id"><span class="label">Member ID</span><strong>${escapeHtml(memberId)}</strong></div>
    </div>
    <dl>
      <div><dt>Discord</dt><dd>${escapeHtml(discordUsername)}</dd></div>
      <div><dt>Roblox</dt><dd>@${escapeHtml(robloxUsername)}</dd></div>
    </dl>`);
}

function errorPage(message) {
  return layout('Verification problem', `<div class="center">
      <div class="badge bad">${CROSS}</div>
      <h1>Verification didn't finish</h1>
      <p>${escapeHtml(message)}</p>
      ${serverButton}
    </div>`);
}

const policy = (title, sections) => layout(title,
  `<h1>${title}</h1><p>Last updated: ${POLICY_UPDATED}</p>` +
  sections.map(([heading, text]) => `<h2>${heading}</h2><p>${text}</p>`).join(''),
  { wide: true });

const privacyPage = () => policy('Privacy Policy', [
  ["What We Collect", "When you verify through Amber Corporation, we collect and store your Discord user ID, Discord username, and your Roblox user ID and username."],
  ["How We Use It", "This information is used solely to link your Discord and Roblox accounts for the purpose of granting access to the Amber Corporation Discord server. We do not sell, share, or distribute your data to any third parties."],
  ["Data Storage", "Your data is stored securely and is only accessible to Amber Corporation server administrators."],
  ["Data Removal", "You may request removal of your data at any time by contacting a server administrator."],
  ["Contact", "For any privacy concerns, please reach out via our Discord server."],
]);

const termsPage = () => policy('Terms of Service', [
  ["Acceptance", "By using the Amber Corporation verification system, you agree to these terms."],
  ["Use of Service", "This verification system is intended solely for members of the Amber Corporation Discord server. You agree to provide accurate account information during verification."],
  ["Account Linking", "By verifying, you consent to your Discord and Roblox accounts being linked in our system for the purpose of server access management."],
  ["Termination", "Amber Corporation reserves the right to revoke server access at any time for violations of server rules."],
  ["Contact", "For any questions, please reach out via our Discord server."],
]);

module.exports = { homePage, successPage, errorPage, privacyPage, termsPage };
