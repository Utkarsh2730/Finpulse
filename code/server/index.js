const express = require('express');
const session = require('cookie-session');
const compression = require('compression');
const path = require('path');
const auth = require('./auth.js');
const claimsRouter = require('./claims.js');
const reviewRouter = require('./review.js');
const companyRouter = require('./company.js');
const db = require('./db.js');
const tools = require('./tools.js');

const app = express();
app.set('trust proxy', 1);
app.use(compression());

function sessionSecret() {
  if (process.env.SESSION_SECRET) {
    return process.env.SESSION_SECRET;
  }
  const hidden = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.TURSO_AUTH_TOKEN;
  if (hidden) {
    return tools.hashText('finpulse-session:' + hidden);
  }
  return 'finpulse-session-secret';
}
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ON_SERVER = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

const CONTENT_POLICY = "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com; worker-src 'self' blob: https://cdn.jsdelivr.net; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

app.use(function (req, res, next) {
  if (!req.body || typeof req.body !== 'object') {
    req.body = {};
  }
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Content-Security-Policy', CONTENT_POLICY);
  next();
});

app.use(async function (req, res, next) {
  await db.ready;
  next();
});

app.use(session({
  name: 'finpulse.sid',
  secret: sessionSecret(),
  httpOnly: true,
  sameSite: 'lax',
  secure: ON_SERVER,
  maxAge: 8 * 60 * 60 * 1000
}));

function fromThisServer(req) {
  const address = req.socket.remoteAddress || '';
  const local = address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
  return local && !req.headers['x-forwarded-for'];
}

app.get('/api/health', async function (req, res) {
  if (!fromThisServer(req)) {
    res.json({ ok: true });
    return;
  }
  const companies = await db.get('SELECT COUNT(*) AS total FROM companies');
  res.json({ ok: true, database: db.kind, companies: companies.total });
});

app.use('/api', auth.router);
app.use('/api', claimsRouter);
app.use('/api', reviewRouter);
app.use('/api', companyRouter);
app.use(express.static(path.join(__dirname, '..', 'public', 'html'), { extensions: ['html'] }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use(function (req, res) {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  res.status(404).sendFile(path.join(__dirname, '..', 'public', 'html', 'not-found.html'));
});

app.use(function (err, req, res, next) {
  if (err.type === 'entity.too.large') {
    res.status(413).json({ error: 'That file is too big. Receipts can be up to 3 MB.' });
    return;
  }
  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'The request was not valid. Refresh the page and try again.' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
});

process.on('unhandledRejection', function (error) {
  console.error('Something failed without being caught:', error);
});

if (require.main === module) {
  app.listen(PORT, HOST, function (error) {
    if (error && error.code === 'EADDRINUSE') {
      console.error('Port ' + PORT + ' is already in use. Stop the other Finpulse window, or close the app using that port, then try again.');
      process.exit(1);
    }
    if (error) {
      console.error('Finpulse could not start: ' + error.message);
      process.exit(1);
    }
    console.log('Finpulse is running at http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT);
  });
}

module.exports = app;
