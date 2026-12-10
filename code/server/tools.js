const crypto = require('crypto');
const nodemailer = require('nodemailer');
const db = require('./db.js');

const MAX_WRONG_TRIES = 10;
const WAIT_TIME = 5 * 60 * 1000;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const rateCache = {};

function clean(value) {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value).trim();
}

function idOf(value) {
  const id = Number(value);
  if (Number.isInteger(id) && id > 0 && id < 2147483647) {
    return id;
  }
  return 0;
}

function dateIsReal(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < '2000-01-01') {
    return false;
  }
  const date = new Date(text + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function latestDate() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hashText(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function siteAddress(req) {
  if (process.env.APP_URL) {
    return process.env.APP_URL;
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  }
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  return protocol + '://' + req.headers.host;
}

async function addEvent(claimId, userId, action, note) {
  try {
    await db.run(`
      INSERT INTO claim_events (claim_id, user_id, action, note)
      VALUES (?, ?, ?, ?)
    `, [claimId, userId, action, note || '']);
  } catch (error) {
    console.error('Could not save the history of claim ' + claimId + ': ' + error.message);
  }
}

async function logActivity(user, action) {
  try {
    await db.run(`
      INSERT INTO activity (company_id, user_id, action)
      VALUES (?, ?, ?)
    `, [user.company_id, user.id, action]);
  } catch (error) {
    console.error('Could not save to the activity log: ' + error.message);
  }
}

let mailer = null;

function usingSmtp() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function emailReady() {
  return usingSmtp() || Boolean(process.env.RESEND_API_KEY);
}

function smtpMailer() {
  if (!mailer) {
    const port = Number(process.env.SMTP_PORT) || 465;
    mailer = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
  }
  return mailer;
}

async function sendBySmtp(to, subject, body) {
  await smtpMailer().sendMail({
    from: process.env.EMAIL_FROM || 'Finpulse <' + process.env.SMTP_USER + '>',
    to: to,
    subject: subject,
    text: body
  });
  return true;
}

async function sendByResend(to, subject, body) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + process.env.RESEND_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'Finpulse <onboarding@resend.dev>',
      to: [to],
      subject: subject,
      text: body
    })
  });
  if (!response.ok) {
    console.error('Email was not sent: ' + response.status);
    return false;
  }
  return true;
}

async function sendEmail(to, subject, body) {
  const saved = await db.run(`
    INSERT INTO emails (to_address, subject, body)
    VALUES (?, ?, ?)
  `, [to, subject, body]);

  if (!emailReady()) {
    console.log('Email not sent, no email service set up. To ' + to + ': ' + subject);
    return false;
  }

  let sent = false;
  try {
    if (usingSmtp()) {
      sent = await sendBySmtp(to, subject, body);
    } else {
      sent = await sendByResend(to, subject, body);
    }
  } catch (error) {
    console.error('Email was not sent: ' + error.message);
  }
  if (sent) {
    await db.run('UPDATE emails SET sent = 1 WHERE id = ?', [saved.lastInsertRowid]);
  }
  return sent;
}

async function makeToken(userId, kind, hours) {
  const token = crypto.randomBytes(24).toString('hex');
  const expires = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  await db.run('UPDATE tokens SET used = 1 WHERE user_id = ? AND kind = ?', [userId, kind]);
  await db.run(`
    INSERT INTO tokens (user_id, kind, token_hash, expires_at)
    VALUES (?, ?, ?, ?)
  `, [userId, kind, hashText(token), expires]);
  return token;
}

async function findToken(token) {
  const saved = await db.get('SELECT * FROM tokens WHERE token_hash = ? AND used = 0', [hashText(clean(token))]);
  if (!saved || saved.expires_at < new Date().toISOString()) {
    return null;
  }
  return saved;
}

async function tooManyTries(key) {
  const now = Date.now();
  const entry = await db.get(`
    INSERT INTO wrong_tries (try_key, count, first_try)
    VALUES (?, 1, ?)
    ON CONFLICT (try_key) DO UPDATE SET
      count = CASE WHEN wrong_tries.first_try < ? THEN 1 ELSE wrong_tries.count + 1 END,
      first_try = CASE WHEN wrong_tries.first_try < ? THEN ? ELSE wrong_tries.first_try END
    RETURNING count
  `, [key, now, now - WAIT_TIME, now - WAIT_TIME, now]);
  return Number(entry.count) > MAX_WRONG_TRIES;
}

async function clearTries(key) {
  await db.run('DELETE FROM wrong_tries WHERE try_key = ?', [key]);
}

function sessionKey(user) {
  return hashText(user.password_hash).slice(0, 16);
}

function newSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (let i = 0; i < bytes.length; i++) {
    bits = bits + bytes[i].toString(2).padStart(8, '0');
  }
  let secret = '';
  for (let i = 0; i + 5 <= bits.length; i = i + 5) {
    secret = secret + BASE32[parseInt(bits.slice(i, i + 5), 2)];
  }
  return secret;
}

function secretBytes(secret) {
  let bits = '';
  for (let i = 0; i < secret.length; i++) {
    bits = bits + BASE32.indexOf(secret[i]).toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i = i + 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function codeAt(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', secretBytes(secret)).update(message).digest();
  const start = digest[digest.length - 1] & 15;
  const number = digest.readUInt32BE(start) & 0x7fffffff;
  return String(number % 1000000).padStart(6, '0');
}

function codeStep(secret, code) {
  const typed = clean(code).replace(/\s/g, '');
  if (!secret || !/^\d{6}$/.test(typed)) {
    return 0;
  }
  const now = Math.floor(Date.now() / 30000);
  for (let step = -1; step <= 1; step++) {
    if (codeAt(secret, now + step) === typed) {
      return now + step;
    }
  }
  return 0;
}

async function rateToRupees(currency, date) {
  if (currency === 'INR') {
    return 1;
  }
  const key = currency + date;
  if (rateCache[key]) {
    return rateCache[key];
  }
  const response = await fetch('https://api.frankfurter.dev/v1/' + date + '?from=' + currency + '&to=INR');
  if (!response.ok) {
    throw new Error('rate');
  }
  const data = await response.json();
  if (!data.rates || !data.rates.INR) {
    throw new Error('rate');
  }
  rateCache[key] = data.rates.INR;
  return data.rates.INR;
}

module.exports = {
  clean: clean,
  idOf: idOf,
  dateIsReal: dateIsReal,
  latestDate: latestDate,
  hashText: hashText,
  siteAddress: siteAddress,
  addEvent: addEvent,
  logActivity: logActivity,
  sendEmail: sendEmail,
  emailReady: emailReady,
  makeToken: makeToken,
  findToken: findToken,
  tooManyTries: tooManyTries,
  clearTries: clearTries,
  sessionKey: sessionKey,
  newSecret: newSecret,
  codeAt: codeAt,
  codeStep: codeStep,
  rateToRupees: rateToRupees
};
