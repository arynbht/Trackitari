const express = require('express');
const { google } = require('googleapis');
const { db } = require('../db/database');

const router = express.Router();

function getOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/google/callback'
  );
}

const SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
  'openid',
  'email',
];

// GET /api/google/auth-url — returns the Google consent URL (requires auth)
router.get('/auth-url', (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).json({ error: 'Google integration not configured' });
  }
  const oauth2 = getOAuth2Client();
  // Encode user context in state so callback knows who to save tokens for
  const state = Buffer.from(JSON.stringify({ user_id: req.user.user_id, account_id: req.user.account_id })).toString('base64url');
  const url = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
  res.json({ url });
});

// Exported separately and registered BEFORE the auth middleware in index.js
async function callback(req, res) {
  const { code, state, error } = req.query;
  const appRoot = process.env.APP_URL || 'http://localhost:8000';

  if (error) return res.redirect(`${appRoot}/calendar?google_error=${encodeURIComponent(error)}`);
  if (!code || !state) return res.redirect(`${appRoot}/calendar?google_error=missing_params`);

  try {
    const { user_id, account_id } = JSON.parse(Buffer.from(state, 'base64url').toString());
    const oauth2 = getOAuth2Client();
    const { tokens } = await oauth2.getToken(code);
    oauth2.setCredentials(tokens);

    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const { data: userInfo } = await oauth2Api.userinfo.get();

    await db.execute({
      sql: `INSERT INTO google_tokens (account_id, user_id, access_token, refresh_token, expiry_date, google_email)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(account_id, user_id) DO UPDATE SET
              access_token = excluded.access_token,
              refresh_token = COALESCE(excluded.refresh_token, refresh_token),
              expiry_date = excluded.expiry_date,
              google_email = excluded.google_email`,
      args: [account_id, user_id, tokens.access_token || '', tokens.refresh_token || '', tokens.expiry_date || 0, userInfo.email || ''],
    });

    res.redirect(`${appRoot}/calendar?google_connected=1`);
  } catch (err) {
    console.error('Google OAuth callback error:', err.message);
    res.redirect(`${appRoot}/calendar?google_error=${encodeURIComponent(err.message)}`);
  }
}

// GET /api/google/status — check if this user has connected Google
router.get('/status', async (req, res, next) => {
  try {
    const { rows: [row] } = await db.execute({
      sql: 'SELECT google_email, created_at FROM google_tokens WHERE account_id = ? AND user_id = ?',
      args: [req.user.account_id, req.user.user_id],
    });
    res.json({ connected: !!row, google_email: row?.google_email || null, connected_at: row?.created_at || null });
  } catch (err) { next(err); }
});

// DELETE /api/google/disconnect
router.delete('/disconnect', async (req, res, next) => {
  try {
    const { rows: [row] } = await db.execute({
      sql: 'SELECT access_token, refresh_token FROM google_tokens WHERE account_id = ? AND user_id = ?',
      args: [req.user.account_id, req.user.user_id],
    });
    if (row?.refresh_token) {
      try {
        const oauth2 = getOAuth2Client();
        oauth2.setCredentials({ refresh_token: row.refresh_token });
        await oauth2.revokeToken(row.refresh_token);
      } catch { /* ignore revocation errors */ }
    }
    await db.execute({
      sql: 'DELETE FROM google_tokens WHERE account_id = ? AND user_id = ?',
      args: [req.user.account_id, req.user.user_id],
    });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// POST /api/google/sync — pull Google Calendar events into meetings
router.post('/sync', async (req, res, next) => {
  try {
    const { rows: [tokenRow] } = await db.execute({
      sql: 'SELECT * FROM google_tokens WHERE account_id = ? AND user_id = ?',
      args: [req.user.account_id, req.user.user_id],
    });
    if (!tokenRow) return res.status(400).json({ error: 'Google Calendar not connected' });

    const oauth2 = getOAuth2Client();
    oauth2.setCredentials({
      access_token: tokenRow.access_token,
      refresh_token: tokenRow.refresh_token,
      expiry_date: tokenRow.expiry_date,
    });

    const calendar = google.calendar({ version: 'v3', auth: oauth2 });

    // Sync last 30 days + next 90 days by default
    const { from, to } = req.body;
    const timeMin = from ? new Date(from).toISOString() : new Date(Date.now() - 30 * 86400_000).toISOString();
    const timeMax = to ? new Date(to).toISOString() : new Date(Date.now() + 90 * 86400_000).toISOString();

    const { data } = await calendar.events.list({
      calendarId: 'primary',
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250,
    });

    // Persist refreshed tokens
    const creds = oauth2.credentials;
    if (creds.access_token !== tokenRow.access_token) {
      await db.execute({
        sql: 'UPDATE google_tokens SET access_token = ?, expiry_date = ? WHERE account_id = ? AND user_id = ?',
        args: [creds.access_token || tokenRow.access_token, creds.expiry_date || 0, req.user.account_id, req.user.user_id],
      });
    }

    let created = 0, updated = 0;
    for (const event of data.items || []) {
      if (!event.start) continue;
      const startDt = event.start.dateTime || `${event.start.date}T00:00:00`;
      const endDt = event.end?.dateTime || `${event.end?.date}T00:00:00`;
      const videoLink = event.hangoutLink || event.conferenceData?.entryPoints?.find(ep => ep.entryPointType === 'video')?.uri || '';

      const { rows: [existing] } = await db.execute({
        sql: 'SELECT id FROM meetings WHERE google_event_id = ? AND account_id = ?',
        args: [event.id, req.user.account_id],
      });

      if (existing) {
        await db.execute({
          sql: `UPDATE meetings SET title = ?, start_datetime = ?, end_datetime = ?, location = ?, video_link = ?, notes = ?, attendees = ? WHERE id = ?`,
          args: [
            event.summary || '(No title)',
            startDt, endDt,
            event.location || '',
            videoLink,
            event.description || '',
            (event.attendees || []).map(a => a.email).join(', '),
            existing.id,
          ],
        });
        updated++;
      } else {
        await db.execute({
          sql: `INSERT INTO meetings (account_id, user_id, title, start_datetime, end_datetime, attendees, location, video_link, notes, google_event_id, google_calendar_id, source)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'primary', 'google')`,
          args: [
            req.user.account_id,
            req.user.user_id,
            event.summary || '(No title)',
            startDt, endDt,
            (event.attendees || []).map(a => a.email).join(', '),
            event.location || '',
            videoLink,
            event.description || '',
            event.id,
          ],
        });
        created++;
      }
    }

    res.json({ success: true, created, updated, total: (data.items || []).length });
  } catch (err) { next(err); }
});

router.callback = callback;
module.exports = router;
