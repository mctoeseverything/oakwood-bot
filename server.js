require('dotenv').config();
const express = require('express');
const axios   = require('axios');
const { addMember } = require('./src/utils/memberStore');
const { isBlacklisted } = require('./src/utils/blacklistStore');
const { addFlag, getFlagCount } = require('./src/utils/flagStore');
const { checkBanEvasion } = require('./src/utils/banEvasion');
const { MOD_LOG_CHANNEL_ID } = require('./src/utils/moderationConfig');
const { signState, readState, startSession } = require('./src/utils/verifyState');
const { homePage, successPage, errorPage, privacyPage, termsPage } = require('./src/web/pages');

const app = express();

const {
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
  GUILD_ID,
  VERIFIED_ROLE_ID,
  BOT_TOKEN,
  RBX_CLIENT_ID,
  RBX_CLIENT_SECRET,
} = process.env;

const PORT = process.env.VERIFY_PORT || 3001;

// ── Log helper (uses Discord API directly since no bot client here) ──────────
async function sendVerifyLog({ emoji, title, lines }) {
  const logChannelId = process.env.VERIFY_LOG_CHANNEL_ID;
  if (!logChannelId || !BOT_TOKEN) return;
  try {
    const now  = Math.floor(Date.now() / 1000);
    const body = lines.map(l => `> ${l}`).join('\n');
    const text = `### ${emoji} ${title}\n> <t:${now}:F>\n\n${body}`;
    await axios.post(
      `https://discord.com/api/v10/channels/${logChannelId}/messages`,
      { content: text },
      { headers: { Authorization: `Bot ${BOT_TOKEN}`, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Logger] Failed to send log:', err.message);
  }
}

// ── Health check (for keep-alive ping) ──────────────────────────────────────
app.get('/health', (req, res) => res.send('OK'));

// ── Pages ────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.send(homePage()));
app.get('/privacy', (req, res) => res.send(privacyPage()));
app.get('/terms', (req, res) => res.send(termsPage()));

// ── Step 1: Discord OAuth2 ───────────────────────────────────────────────────
app.get('/verify', (req, res) => {
  const { token, appId } = req.query;

  const state = signState({ token, appId, nonce: startSession(res) });

  const params = new URLSearchParams({
    client_id:     CLIENT_ID,
    redirect_uri:  REDIRECT_URI,
    response_type: 'code',
    scope:         'identify',
    state,
  });

  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

// ── Step 2: Discord callback → then redirect to Roblox OAuth2 ───────────────
app.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code) return res.send(errorPage('No code provided.'));

  const started = readState(state, req);
  if (!started) return res.send(errorPage('This verification link is invalid or expired. Please click Begin Verification again.'));
  const interactionToken = started.token ?? null;
  const appId = started.appId ?? null;

  try {
    // Exchange Discord code for access token
    const tokenRes = await axios.post(
      'https://discord.com/api/oauth2/token',
      new URLSearchParams({
        client_id:     CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type:    'authorization_code',
        code,
        redirect_uri:  REDIRECT_URI,
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const { access_token } = tokenRes.data;

    // Fetch Discord user info
    const userRes = await axios.get('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${access_token}` },
    });

    const { id: discordId, username: discordUsername } = userRes.data;

    // Check Discord blacklist
    if (await isBlacklisted('discord', discordId)) {
      await sendVerifyLog({ emoji: '<:unallowed:1587663906669723789>', title: 'Verification Blocked (Blacklisted)', lines: [`**Type:** Discord ID`, `**Account ID:** \`${discordId}\``] });
      return res.send(errorPage('Something went wrong during verification. Please try again.'));
    }

    // Store Discord info in state and redirect to Roblox OAuth2
    const robloxState = signState({
      discordId,
      discordUsername,
      interactionToken,
      appId,
      nonce: started.nonce,
    });

    const baseUrl = process.env.VERIFY_URL;
    const robloxParams = new URLSearchParams({
      client_id:     RBX_CLIENT_ID,
      redirect_uri:  `${baseUrl}/roblox-callback`,
      response_type: 'code',
      scope:         'openid profile',
      state:         robloxState,
    });

    res.redirect(`https://apis.roblox.com/oauth/v1/authorize?${robloxParams}`);

  } catch (err) {
    console.error('[Verify] Discord OAuth error:', err.response?.data ?? err.message);
    res.send(errorPage('Something went wrong during Discord verification. Please try again.'));
  }
});

// ── Step 3: Roblox callback → link accounts ──────────────────────────────────
app.get('/roblox-callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code) return res.send(errorPage('No Roblox code provided.'));

  const decoded = readState(state, req);
  if (!decoded?.discordId) return res.send(errorPage('This verification link is invalid or expired. Please click Begin Verification again.'));
  const { discordId, discordUsername, interactionToken, appId } = decoded;

  try {
    const baseUrl = process.env.VERIFY_URL;

    // Exchange Roblox code for access token
    const robloxTokenRes = await axios.post(
      'https://apis.roblox.com/oauth/v1/token',
      new URLSearchParams({
        client_id:     RBX_CLIENT_ID,
        client_secret: RBX_CLIENT_SECRET,
        grant_type:    'authorization_code',
        code,
        redirect_uri:  `${baseUrl}/roblox-callback`,
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const { access_token: robloxAccessToken } = robloxTokenRes.data;

    // Fetch Roblox user info
    const robloxUserRes = await axios.get('https://apis.roblox.com/oauth/v1/userinfo', {
      headers: { Authorization: `Bearer ${robloxAccessToken}` },
    });

    const robloxId       = robloxUserRes.data.sub;
    const robloxUsername = robloxUserRes.data.preferred_username ?? robloxUserRes.data.name;

    // Check Roblox blacklist
    if (await isBlacklisted('roblox', robloxId)) {
      await sendVerifyLog({ emoji: '<:unallowed:1587663906669723789>', title: 'Verification Blocked (Blacklisted)', lines: [`**Type:** Roblox ID`, `**Account ID:** \`${robloxId}\``] });
      return res.send(errorPage('Something went wrong during verification. Please try again.'));
    }

    // Save both accounts to DB
    const { member, isNew } = await addMember(discordId, discordUsername, robloxId, robloxUsername);

    // Tell staff if this Roblox account is tied to a banned user. Never blocks verification.
    try {
      const warning = await checkBanEvasion({ discordId, robloxId, robloxName: robloxUsername });
      if (warning) {
        await axios.post(
          `https://discord.com/api/v10/channels/${MOD_LOG_CHANNEL_ID}/messages`,
          warning,
          { headers: { Authorization: `Bot ${BOT_TOKEN}` } },
        );
      }
    } catch (err) {
      console.error('[Verify] Ban evasion check failed:', err.response?.data ?? err.message);
    }

    // Assign verified role, remove unverified role, set nickname to Roblox username
    if (GUILD_ID) {
      try {
        // Add verified role
        if (VERIFIED_ROLE_ID) {
          await axios.put(
            `https://discord.com/api/guilds/${GUILD_ID}/members/${discordId}/roles/${VERIFIED_ROLE_ID}`,
            {},
            { headers: { Authorization: `Bot ${BOT_TOKEN}` } }
          );
        }

        // Remove unverified role
        const unverifiedRoleId = process.env.UNVERIFIED_ROLE_ID;
        if (unverifiedRoleId) {
          await axios.delete(
            `https://discord.com/api/guilds/${GUILD_ID}/members/${discordId}/roles/${unverifiedRoleId}`,
            { headers: { Authorization: `Bot ${BOT_TOKEN}` } }
          ).catch(() => {});
        }

        // Set nickname to Roblox username
        await axios.patch(
          `https://discord.com/api/guilds/${GUILD_ID}/members/${discordId}`,
          { nick: robloxUsername },
          { headers: { Authorization: `Bot ${BOT_TOKEN}`, 'Content-Type': 'application/json' } }
        ).catch(() => {});

      } catch (roleErr) {
        console.error('[Verify] Failed to assign role:', roleErr.response?.data ?? roleErr.message);
      }
    }

    // Edit the ephemeral Discord message to show success
    if (interactionToken && appId) {
      try {
        const successComponents = [
          {
            type: 17,
            components: [
              {
                type: 10,
                content: `### <:success:1587663343479689398> Verification Successful\nThe verification process has been completed and you have been granted access to the server. Your two accounts below were linked.`,
              },
              {
                type: 14,
                divider: true,
                spacing: 2,
              },
              {
                type: 10,
                content: `> Roblox Account: **@${robloxUsername}**\n> Discord Account: <@${discordId}>`,
              },
            ],
          },
        ];

        await axios.patch(
          `https://discord.com/api/v10/webhooks/${appId}/${interactionToken}/messages/@original`,
          { components: successComponents, flags: (1 << 15) },
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (editErr) {
        console.error('[Verify] Failed to edit message:', editErr.response?.data ?? editErr.message);
      }
    }

    res.send(successPage({ isNew, memberId: member.member_id, discordUsername, robloxUsername }));

    console.log(`[Verify] ${isNew ? 'New' : 'Returning'} member: ${discordUsername} + @${robloxUsername} → ${member.member_id}`);

    // Alert if re-verifying member has flags
    try {
      const flagCount = await getFlagCount(member.member_id);
      if (!isNew && flagCount > 0) {
        await sendVerifyLog({
          emoji: '<:yallert:1587663686774956113>',
          title: 'Flagged Member Re-Verified',
          lines: [
            `**Member ID:** \`${member.member_id}\``,
            `**Discord:** @${discordUsername} (ID: \`${discordId}\`)`,
            `**Roblox:** @${robloxUsername} (ID: \`${robloxId}\`)`,
            `**Flags on Record:** ${flagCount}`,
          ],
        });
      }
    } catch (err) {
      console.error('[Verify] Flag check error:', err.message);
    }

    await sendVerifyLog({
      emoji: '<:success:1587663343479689398>',
      title: isNew ? 'User Verified' : 'User Re-Verified',
      lines: [
        `**Member ID:** \`${member.member_id}\``,
        `**Discord:** @${discordUsername} (ID: \`${discordId}\`)`,
        `**Roblox:** @${robloxUsername} (ID: \`${robloxId}\`)`,
      ],
    });

    // Auto-sync Roblox group roles (non-blocking, runs after page is sent)
    try {
      const { RANK_TO_ROLE } = require('./src/utils/rolesConfig');
      const { getTopRole } = require('./src/utils/robloxRanks');
      const top = await getTopRole(robloxId);

      for (const [rank, discordRoleId] of Object.entries(RANK_TO_ROLE)) {
        const shouldHave = top && String(top.rank) === String(rank);
        if (shouldHave) {
          await axios.put(
            `https://discord.com/api/guilds/${GUILD_ID}/members/${discordId}/roles/${discordRoleId}`,
            {},
            { headers: { Authorization: `Bot ${BOT_TOKEN}` } }
          ).catch(() => {});
        }
      }
    } catch (syncErr) {
      console.error('[Verify] Auto role sync failed:', syncErr.message);
    }

  } catch (err) {
    console.error('[Verify] Roblox OAuth error:', err.response?.data ?? err.message);
    res.send(errorPage('Something went wrong during Roblox verification. Please try again.'));
  }
});

app.listen(PORT, () => {
  console.log(`[Verify] OAuth2 server running on http://localhost:${PORT}`);

  const selfUrl = process.env.VERIFY_URL;
  if (selfUrl) {
    setInterval(async () => {
      try {
        await axios.get(`${selfUrl}/health`);
        console.log('[Keep-Alive] Pinged verify service');
      } catch (err) {
        console.error('[Keep-Alive] Ping failed:', err.message);
      }
    }, 10 * 60 * 1000);
  }
});