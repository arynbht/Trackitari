const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3001;
const isProd = process.env.NODE_ENV === 'production';

// Ensure upload directories exist
const uploadBase = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'uploads')
  : path.join(__dirname, 'uploads');

['', '/reports', '/invoices', '/misc'].forEach(sub => {
  const dir = uploadBase + sub;
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(uploadBase));

// Public health check (no auth required)
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Auth routes (public — no token required)
app.use('/api/auth', require('./routes/auth'));

// All other /api/* routes require a valid token
app.use('/api', require('./middleware/auth'));

// Routes
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/clients', require('./routes/clients'));
app.use('/api/time-entries', require('./routes/timeEntries'));
app.use('/api/daily-reports', require('./routes/dailyReports'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/files', require('./routes/files'));
app.use('/api/settings', require('./routes/settings'));

// Serve built React app in production
if (isProd) {
  const distPath = path.join(__dirname, '../client/dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`InvoiceOS server running on http://localhost:${PORT}`);
});
