const express = require('express');
const { z } = require('zod');
const { db } = require('../db/database');

const router = express.Router();

const meetingSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(300),
  start_datetime: z.string().min(1, 'Start datetime is required'),
  end_datetime: z.string().min(1, 'End datetime is required'),
  client_id: z.number().int().nullable().optional(),
  project_id: z.number().int().nullable().optional(),
  attendees: z.string().default(''),
  location: z.string().default(''),
  video_link: z.string().default(''),
  notes: z.string().default(''),
});

function applyUserScope(user, where, args) {
  if (user.role === 'member') { where += ' AND m.user_id = ?'; args.push(user.user_id); }
  return where;
}

router.get('/', async (req, res, next) => {
  try {
    const { start, end, client_id } = req.query;
    let where = 'WHERE m.account_id = ?';
    const args = [req.user.account_id];

    if (start) { where += ' AND m.start_datetime >= ?'; args.push(start); }
    if (end) { where += ' AND m.start_datetime <= ?'; args.push(end); }
    if (client_id) { where += ' AND m.client_id = ?'; args.push(client_id); }
    where = applyUserScope(req.user, where, args);

    const { rows } = await db.execute({
      sql: `SELECT m.*, c.name as client_name, p.name as project_name, u.name as user_name
            FROM meetings m
            LEFT JOIN clients c ON m.client_id = c.id
            LEFT JOIN projects p ON m.project_id = p.id
            LEFT JOIN users u ON m.user_id = u.id
            ${where} ORDER BY m.start_datetime ASC`,
      args,
    });
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
  const { title, start_datetime, end_datetime, client_id, project_id, attendees, location, video_link, notes } = parsed.data;
  const { push_to_google } = req.body;

  try {
    let googleEventId = '';
    let googleCalendarId = '';
    let finalVideoLink = video_link;

    if (push_to_google) {
      const { rows: [tokenRow] } = await db.execute({
        sql: 'SELECT * FROM google_tokens WHERE account_id = ? AND user_id = ?',
        args: [req.user.account_id, req.user.user_id],
      });
      if (tokenRow) {
        try {
          const { google } = require('googleapis');
          const oauth2 = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET,
            process.env.GOOGLE_REDIRECT_URI
          );
          oauth2.setCredentials({
            access_token: tokenRow.access_token,
            refresh_token: tokenRow.refresh_token,
            expiry_date: tokenRow.expiry_date,
          });

          const calendar = google.calendar({ version: 'v3', auth: oauth2 });
          const event = {
            summary: title,
            location,
            description: notes,
            start: { dateTime: new Date(start_datetime).toISOString() },
            end: { dateTime: new Date(end_datetime).toISOString() },
            attendees: attendees ? attendees.split(',').map(e => ({ email: e.trim() })).filter(a => a.email) : [],
            conferenceData: { createRequest: { requestId: `invoiceos-${Date.now()}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
          };
          const { data } = await calendar.events.insert({
            calendarId: 'primary',
            resource: event,
            conferenceDataVersion: 1,
            sendUpdates: 'all',
          });
          googleEventId = data.id || '';
          googleCalendarId = 'primary';
          finalVideoLink = data.hangoutLink || video_link;

          // Persist refreshed tokens if they changed
          const newCreds = await oauth2.getAccessToken();
          if (newCreds?.token) {
            await db.execute({
              sql: 'UPDATE google_tokens SET access_token = ?, expiry_date = ? WHERE account_id = ? AND user_id = ?',
              args: [newCreds.token, oauth2.credentials.expiry_date || 0, req.user.account_id, req.user.user_id],
            });
          }
        } catch (googleErr) {
          console.error('Google Calendar push failed:', googleErr.message);
        }
      }
    }

    const result = await db.execute({
      sql: `INSERT INTO meetings (account_id, user_id, client_id, project_id, title, start_datetime, end_datetime, attendees, location, video_link, notes, google_event_id, google_calendar_id, source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [req.user.account_id, req.user.user_id, client_id ?? null, project_id ?? null, title, start_datetime, end_datetime, attendees, location, finalVideoLink, notes, googleEventId, googleCalendarId, googleEventId ? 'invoiceos' : 'manual'],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [meeting] } = await db.execute({
      sql: `SELECT m.*, c.name as client_name, p.name as project_name FROM meetings m LEFT JOIN clients c ON m.client_id = c.id LEFT JOIN projects p ON m.project_id = p.id WHERE m.id = ?`,
      args: [id],
    });
    res.status(201).json(meeting);
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT * FROM meetings WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const parsed = meetingSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
    const d = parsed.data;

    await db.execute({
      sql: `UPDATE meetings SET title = ?, start_datetime = ?, end_datetime = ?, client_id = ?, project_id = ?, attendees = ?, location = ?, video_link = ?, notes = ? WHERE id = ?`,
      args: [
        d.title ?? existing.title,
        d.start_datetime ?? existing.start_datetime,
        d.end_datetime ?? existing.end_datetime,
        'client_id' in d ? (d.client_id ?? null) : existing.client_id,
        'project_id' in d ? (d.project_id ?? null) : existing.project_id,
        d.attendees ?? existing.attendees,
        d.location ?? existing.location,
        d.video_link ?? existing.video_link,
        d.notes ?? existing.notes,
        req.params.id,
      ],
    });

    const { rows: [meeting] } = await db.execute({
      sql: `SELECT m.*, c.name as client_name, p.name as project_name FROM meetings m LEFT JOIN clients c ON m.client_id = c.id LEFT JOIN projects p ON m.project_id = p.id WHERE m.id = ?`,
      args: [req.params.id],
    });
    res.json(meeting);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { rows: [existing] } = await db.execute({
      sql: 'SELECT user_id FROM meetings WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!existing) return res.status(404).json({ error: 'Not found' });
    if (req.user.role === 'member' && Number(existing.user_id) !== req.user.user_id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    await db.execute({ sql: 'DELETE FROM meetings WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Convert a meeting into a time entry
router.post('/:id/convert', async (req, res, next) => {
  try {
    const { rows: [meeting] } = await db.execute({
      sql: 'SELECT * FROM meetings WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id],
    });
    if (!meeting) return res.status(404).json({ error: 'Not found' });

    const start = new Date(meeting.start_datetime);
    const end = new Date(meeting.end_datetime);
    const hours = Math.max(0, (end - start) / 3_600_000);
    const date = start.toISOString().split('T')[0];
    const startTime = start.toTimeString().slice(0, 5);
    const endTime = end.toTimeString().slice(0, 5);

    const { rows: [settingsRow] } = await db.execute({
      sql: "SELECT value FROM settings WHERE account_id = ? AND key = 'default_rate'",
      args: [req.user.account_id],
    });
    const rate = Math.round(parseFloat(settingsRow?.value || 0) * 100);
    const amount = Math.round(hours * rate);

    const result = await db.execute({
      sql: `INSERT INTO time_entries (account_id, user_id, client_id, project_id, task, date, start_time, end_time, hours, rate, amount, status, notes, approval_status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Uninvoiced', ?, ?)`,
      args: [req.user.account_id, req.user.user_id, meeting.client_id, meeting.project_id, meeting.title, date, startTime, endTime, hours, rate, amount, meeting.notes, req.user.role === 'member' ? 'pending' : 'approved'],
    });
    const entryId = Number(result.lastInsertRowid);
    const { rows: [entry] } = await db.execute({ sql: 'SELECT * FROM time_entries WHERE id = ?', args: [entryId] });
    res.status(201).json(entry);
  } catch (err) { next(err); }
});

module.exports = router;
