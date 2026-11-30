const express = require('express');
const session = require('cookie-session');
const path = require('path');
const auth = require('./auth.js');
const claimsRouter = require('./claims.js');
const reviewRouter = require('./review.js');
const db = require('./db.js');

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '5mb' }));

app.use(async function (req, res, next) {
  await db.ready;
  next();
});

app.use(session({
  name: 'finpulse.sid',
  secret: process.env.SESSION_SECRET || 'finpulse-session-secret',
  httpOnly: true,
  sameSite: 'lax',
  maxAge: 8 * 60 * 60 * 1000
}));

app.get('/api/health', async function (req, res) {
  const companies = await db.get('SELECT COUNT(*) AS total FROM companies');
  res.json({ ok: true, database: db.kind, companies: companies.total });
});

app.use('/api', auth.router);
app.use('/api', claimsRouter);
app.use('/api', reviewRouter);
app.use(express.static(path.join(__dirname, '..', 'public', 'html'), { extensions: ['html'] }));
app.use(express.static(path.join(__dirname, '..', 'public')));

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

if (require.main === module) {
  app.listen(PORT, function () {
    console.log('Finpulse is running at http://localhost:' + PORT);
  });
}

module.exports = app;
