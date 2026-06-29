const express = require('express');
const router = express.Router();
const multer = require('multer');
const { put, del } = require('@vercel/blob');
const { db } = require('../db/database');

const ALLOWED_TYPES = [
  'application/pdf', 'image/png', 'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv', 'application/zip',
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error(`File type ${file.mimetype} not allowed`));
  },
});

router.get('/', async (req, res, next) => {
  try {
    const { rows: files } = await db.execute({
      sql: `
        SELECT a.*,
          CASE WHEN a.report_id IS NOT NULL THEN 'Report' WHEN a.invoice_id IS NOT NULL THEN 'Invoice' ELSE 'Misc' END as associated_type,
          CASE WHEN a.report_id IS NOT NULL THEN dr.date WHEN a.invoice_id IS NOT NULL THEN i.invoice_number ELSE NULL END as associated_label
        FROM attachments a
        LEFT JOIN daily_reports dr ON a.report_id = dr.id
        LEFT JOIN invoices i ON a.invoice_id = i.id
        WHERE a.account_id = ?
        ORDER BY a.uploaded_at DESC
      `,
      args: [req.user.account_id],
    });
    res.json(files);
  } catch (err) { next(err); }
});

router.post('/upload', upload.single('file'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const { report_id, invoice_id } = req.body;

    // Security check: ensure target report/invoice belongs to this account
    if (report_id) {
      const { rows: [rpt] } = await db.execute({
        sql: 'SELECT id FROM daily_reports WHERE id = ? AND account_id = ?',
        args: [report_id, req.user.account_id]
      });
      if (!rpt) return res.status(403).json({ error: 'Unauthorized report association' });
    }
    if (invoice_id) {
      const { rows: [inv] } = await db.execute({
        sql: 'SELECT id FROM invoices WHERE id = ? AND account_id = ?',
        args: [invoice_id, req.user.account_id]
      });
      if (!inv) return res.status(403).json({ error: 'Unauthorized invoice association' });
    }

    const sub = req.query.type === 'report' ? 'reports'
      : req.query.type === 'invoice' ? 'invoices' : 'misc';
    const uniqueName = `${sub}/${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

    const blob = await put(uniqueName, req.file.buffer, {
      access: 'public',
      contentType: req.file.mimetype,
    });

    const result = await db.execute({
      sql: 'INSERT INTO attachments (account_id, report_id, invoice_id, filename, filepath, filetype, size) VALUES (?, ?, ?, ?, ?, ?, ?)',
      args: [req.user.account_id, report_id || null, invoice_id || null, req.file.originalname, blob.url, req.file.mimetype, req.file.size],
    });
    const id = Number(result.lastInsertRowid);
    const { rows: [attachment] } = await db.execute({ sql: 'SELECT * FROM attachments WHERE id = ?', args: [id] });
    res.status(201).json(attachment);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const { rows: [file] } = await db.execute({ sql: 'SELECT * FROM attachments WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    if (!file) return res.status(404).json({ error: 'Not found' });

    if (file.filepath && file.filepath.startsWith('https://')) {
      try { await del(file.filepath); } catch (e) { console.warn('Blob delete failed:', e.message); }
    }

    await db.execute({ sql: 'DELETE FROM attachments WHERE id = ? AND account_id = ?', args: [req.params.id, req.user.account_id] });
    res.json({ success: true });
  } catch (err) { next(err); }
});

module.exports = router;
