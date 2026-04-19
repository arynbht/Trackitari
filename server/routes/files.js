const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb } = require('../db/database');

const ALLOWED_TYPES = [
  'application/pdf', 'image/png', 'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv', 'application/zip'
];

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const sub = req.query.type === 'report' ? 'reports'
      : req.query.type === 'invoice' ? 'invoices' : 'misc';
    const dir = path.join(__dirname, '..', 'uploads', sub);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error(`File type ${file.mimetype} not allowed`));
  }
});

router.get('/', (req, res) => {
  const db = getDb();
  const files = db.prepare(`
    SELECT a.*,
      CASE WHEN a.report_id IS NOT NULL THEN 'Report' WHEN a.invoice_id IS NOT NULL THEN 'Invoice' ELSE 'Misc' END as associated_type,
      CASE WHEN a.report_id IS NOT NULL THEN dr.date WHEN a.invoice_id IS NOT NULL THEN i.invoice_number ELSE NULL END as associated_label
    FROM attachments a
    LEFT JOIN daily_reports dr ON a.report_id = dr.id
    LEFT JOIN invoices i ON a.invoice_id = i.id
    ORDER BY a.uploaded_at DESC
  `).all();
  res.json(files);
});

router.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const db = getDb();
  const { report_id, invoice_id } = req.body;
  const sub = req.query.type === 'report' ? 'reports'
    : req.query.type === 'invoice' ? 'invoices' : 'misc';
  const filepath = path.join('uploads', sub, req.file.filename);

  const result = db.prepare(`
    INSERT INTO attachments (report_id, invoice_id, filename, filepath, filetype, size)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(report_id || null, invoice_id || null, req.file.originalname, filepath, req.file.mimetype, req.file.size);

  res.status(201).json(db.prepare('SELECT * FROM attachments WHERE id = ?').get(result.lastInsertRowid));
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const file = db.prepare('SELECT * FROM attachments WHERE id = ?').get(req.params.id);
  if (!file) return res.status(404).json({ error: 'Not found' });

  const fullPath = path.join(__dirname, '..', file.filepath);
  if (fs.existsSync(fullPath)) {
    try { fs.unlinkSync(fullPath); } catch (e) { console.warn('Could not delete file:', e.message); }
  }

  db.prepare('DELETE FROM attachments WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
