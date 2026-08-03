const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { db, hashPassword } = require('../db/database');

function verifyPassword(input, stored) {
  const [salt, hash] = stored.split(':');
  const derived = crypto.scryptSync(input, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), derived);
}

router.get('/', async (req, res, next) => {
  try {
    const { rows: links } = await db.execute({
      sql: `SELECT vl.* FROM viewer_links vl WHERE vl.account_id = ? ORDER BY vl.created_at DESC`,
      args: [req.user.account_id]
    });

    const enrichedLinks = await Promise.all(links.map(async (l) => {
      const { rows: allowedClients } = await db.execute({
        sql: `
          SELECT vlc.client_id, c.name as client_name 
          FROM viewer_link_clients vlc
          JOIN clients c ON vlc.client_id = c.id
          WHERE vlc.viewer_link_id = ?
        `,
        args: [l.id]
      });
      const { rows: allowedEntries } = await db.execute({
        sql: 'SELECT time_entry_id FROM viewer_link_time_entries WHERE viewer_link_id = ?',
        args: [l.id]
      });
      const { password_hash, ...safeLink } = l;
      return {
        ...safeLink,
        has_password: !!password_hash,
        allowed_clients: allowedClients.map(c => ({ id: c.client_id, name: c.client_name })),
        allowed_time_entry_ids: allowedEntries.map(e => e.time_entry_id)
      };
    }));

    res.json(enrichedLinks);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, project, client_ids = [], time_entry_ids = [] } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const result = await db.execute({
      sql: 'INSERT INTO viewer_links (account_id, token, name, project) VALUES (?, ?, ?, ?)',
      args: [req.user.account_id, token, name, project || '']
    });
    const viewerLinkId = Number(result.lastInsertRowid);

    // Save allowed client IDs
    if (Array.isArray(client_ids) && client_ids.length > 0) {
      await db.batch(client_ids.map(clientId => ({
        sql: 'INSERT INTO viewer_link_clients (viewer_link_id, client_id) VALUES (?, ?)',
        args: [viewerLinkId, clientId]
      })), 'write');
    }

    // Save allowed time entry IDs
    if (Array.isArray(time_entry_ids) && time_entry_ids.length > 0) {
      await db.batch(time_entry_ids.map(entryId => ({
        sql: 'INSERT INTO viewer_link_time_entries (viewer_link_id, time_entry_id) VALUES (?, ?)',
        args: [viewerLinkId, entryId]
      })), 'write');
    }

    // Retrieve names of saved clients
    let allowedClientsList = [];
    if (client_ids.length > 0) {
      const placeholders = client_ids.map(() => '?').join(',');
      const { rows } = await db.execute({
        sql: `SELECT id, name FROM clients WHERE id IN (${placeholders})`,
        args: client_ids
      });
      allowedClientsList = rows.map(r => ({ id: r.id, name: r.name }));
    }

    res.status(201).json({
      id: viewerLinkId,
      account_id: req.user.account_id,
      token,
      name,
      project: project || '',
      allowed_clients: allowedClientsList,
      allowed_time_entry_ids: time_entry_ids,
      created_at: new Date().toISOString()
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/password', async (req, res, next) => {
  try {
    const { password } = req.body;
    const hash = password ? hashPassword(password) : null;
    const { rowsAffected } = await db.execute({
      sql: 'UPDATE viewer_links SET password_hash = ? WHERE id = ? AND account_id = ?',
      args: [hash, req.params.id, req.user.account_id]
    });
    if (!rowsAffected) return res.status(404).json({ error: 'Link not found' });
    res.json({ success: true, has_password: !!password });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await db.execute({
      sql: 'DELETE FROM viewer_links WHERE id = ? AND account_id = ?',
      args: [req.params.id, req.user.account_id]
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
