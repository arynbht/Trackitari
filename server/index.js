require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const { initDb } = require('./db/database');

const app = express();
const PORT = process.env.PORT || 3001;

app.set('trust proxy', 1);

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const corsOptions = process.env.NODE_ENV === 'production'
  ? {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        callback(null, false);
      },
    }
  : {};

// Start DB init immediately at cold-start; share the promise across all requests
const dbReady = initDb();

app.use(compression());
app.use('/api', cors(corsOptions));

// Stripe webhook requires raw body for signature verification — must come BEFORE express.json()
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), require('./routes/stripe').webhookHandler);

app.use(express.json({ limit: '10mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next();
});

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

// Cron endpoints — secured by CRON_SECRET header, no JWT
app.use('/api/cron', require('./routes/cron'));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/public', require('./routes/public'));
// Google OAuth callback is a redirect target — no JWT available at this point
app.get('/api/google/callback', require('./routes/google').callback);
app.use('/api', require('./middleware/auth'));

app.use('/api/account', require('./routes/account'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/clients', require('./routes/clients'));
app.use('/api/time-entries', require('./routes/timeEntries'));
app.use('/api/daily-reports', require('./routes/dailyReports'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/files', require('./routes/files'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/viewer-links', require('./routes/viewerLinks'));
app.use('/api/team', require('./routes/team'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/meetings', require('./routes/meetings'));
app.use('/api/google', require('./routes/google'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/recurring', require('./routes/recurring'));
app.use('/api/stripe', require('./routes/stripe'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/imports', require('./routes/imports'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/assignments', require('./routes/assignments'));
app.use('/api/estimates', require('./routes/estimates'));
app.use('/api/search', require('./routes/search'));

app.use((err, req, res, next) => {
  console.error(err.stack);
  const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message;
  res.status(500).json({ error: message });
});

if (process.env.NODE_ENV === 'production') {
  const path = require('path');
  const distPath = path.join(process.cwd(), 'client', 'dist');
  app.use(express.static(distPath));
  // SPA fallback — only intercept page navigations, not asset requests.
  // Without this guard, express.static misses (stale hash, wrong cwd, etc.) fall
  // through here and the browser gets text/html for a <script type="module">.
  app.get('*', (req, res, next) => {
    if (req.path.includes('.')) return next();   // /assets/index-abc.js, .css, .woff2, etc.
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

if (process.env.NODE_ENV !== 'production') {
  dbReady
    .then(() => app.listen(PORT, () => console.log(`InvoiceOS server running on http://localhost:${PORT}`)))
    .catch(err => { console.error('Failed to initialize database:', err); process.exit(1); });
}

module.exports = app;
