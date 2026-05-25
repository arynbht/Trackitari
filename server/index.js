require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { initDb } = require('./db/database');

const app = express();
const PORT = process.env.PORT || 3001;

// Start DB init immediately at cold-start; share the promise across all requests
const dbReady = initDb();

app.use(cors());
app.use(express.json());

// Block requests until DB is ready (only matters on the first cold-start request)
app.use(async (req, res, next) => {
  try {
    await dbReady;
    next();
  } catch (err) {
    console.error('DB init failed:', err);
    res.status(503).json({ error: 'Service unavailable' });
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./middleware/auth'));

app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/clients', require('./routes/clients'));
app.use('/api/time-entries', require('./routes/timeEntries'));
app.use('/api/daily-reports', require('./routes/dailyReports'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/files', require('./routes/files'));
app.use('/api/settings', require('./routes/settings'));

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: err.message });
});

if (process.env.NODE_ENV === 'production') {
  const path = require('path');
  const distPath = path.join(process.cwd(), 'client', 'dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

if (process.env.NODE_ENV !== 'production') {
  dbReady
    .then(() => app.listen(PORT, () => console.log(`InvoiceOS server running on http://localhost:${PORT}`)))
    .catch(err => { console.error('Failed to initialize database:', err); process.exit(1); });
}

module.exports = app;
