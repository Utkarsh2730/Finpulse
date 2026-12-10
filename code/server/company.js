const express = require('express');
const db = require('./db.js');
const auth = require('./auth.js');
const tools = require('./tools.js');
const claims = require('./claims.js');

const router = express.Router();
const signedIn = auth.signedIn;
const adminOnly = auth.adminOnly;
const clean = tools.clean;

router.get('/company/settings', signedIn, adminOnly, async function (req, res) {
  const company = await db.get('SELECT * FROM companies WHERE id = ?', [req.user.company_id]);
  const managers = await db.all(`
    SELECT name, email, team_budget FROM users
    WHERE company_id = ? AND role = 'manager' AND removed = 0
    ORDER BY name
  `, [req.user.company_id]);
  const budgets = [];
  for (let i = 0; i < managers.length; i++) {
    budgets.push({ name: managers[i].name, email: managers[i].email, budget: managers[i].team_budget });
  }
  res.json({
    mileageRate: company.mileage_rate,
    limits: claims.readLimits(company),
    categories: claims.CATEGORIES,
    budgets: budgets
  });
});

function readMoney(value) {
  if (value === undefined || value === null || clean(value) === '') {
    return null;
  }
  const number = Number(value);
  if (!(number > 0) || number > 100000000) {
    return NaN;
  }
  return Math.round(number * 100) / 100;
}

router.post('/company/settings', signedIn, adminOnly, async function (req, res) {
  const rate = Number(req.body.mileageRate);
  if (!(rate > 0 && rate <= 100)) {
    res.status(400).json({ error: 'The mileage rate should be between ₹0.01 and ₹100 per km.' });
    return;
  }

  const limits = {};
  const typedLimits = req.body.limits || {};
  for (let i = 0; i < claims.CATEGORIES.length; i++) {
    const category = claims.CATEGORIES[i];
    const limit = readMoney(typedLimits[category]);
    if (Number.isNaN(limit)) {
      res.status(400).json({ error: 'The limit for ' + category + ' should be a number above 0, or empty.' });
      return;
    }
    if (limit !== null) {
      limits[category] = limit;
    }
  }

  const budgets = Array.isArray(req.body.budgets) ? req.body.budgets : [];
  const changes = [];
  for (let i = 0; i < budgets.length; i++) {
    const budget = readMoney(budgets[i].budget);
    if (Number.isNaN(budget)) {
      res.status(400).json({ error: 'Each team budget should be a number above 0, or empty.' });
      return;
    }
    const manager = await db.get(`
      SELECT id FROM users
      WHERE email = ? AND company_id = ? AND role = 'manager' AND removed = 0
    `, [clean(budgets[i].email).toLowerCase(), req.user.company_id]);
    if (manager) {
      changes.push([budget, manager.id]);
    }
  }

  await db.run('UPDATE companies SET mileage_rate = ?, category_limits = ? WHERE id = ?', [rate, JSON.stringify(limits), req.user.company_id]);
  for (let i = 0; i < changes.length; i++) {
    await db.run('UPDATE users SET team_budget = ? WHERE id = ?', changes[i]);
  }
  await tools.logActivity(req.user, req.user.name + ' updated the spending rules and team budgets');
  res.json({ ok: true });
});

router.get('/company/activity', signedIn, adminOnly, async function (req, res) {
  const rows = await db.all(`
    SELECT activity.action, activity.created_at, users.name AS person_name
    FROM activity
    LEFT JOIN users ON users.id = activity.user_id
    WHERE activity.company_id = ?
    ORDER BY activity.created_at DESC, activity.id DESC
    LIMIT 100
  `, [req.user.company_id]);
  const list = [];
  for (let i = 0; i < rows.length; i++) {
    list.push({ what: rows[i].action, when: rows[i].created_at });
  }
  res.json(list);
});

router.get('/company/emails', signedIn, adminOnly, async function (req, res) {
  if (process.env.RESEND_API_KEY) {
    res.json({ sending: true, emails: [] });
    return;
  }
  const rows = await db.all(`
    SELECT emails.* FROM emails
    JOIN users ON users.email = emails.to_address
    WHERE users.company_id = ?
    ORDER BY emails.id DESC
    LIMIT 30
  `, [req.user.company_id]);
  const list = [];
  for (let i = 0; i < rows.length; i++) {
    list.push({ to: rows[i].to_address, subject: rows[i].subject, body: rows[i].body, when: rows[i].created_at });
  }
  res.json({ sending: false, emails: list });
});

const FREE_PLAN_USERS = 5;
const PRICE_PER_USER = 49;
const ACTIVE_ACTIONS = ['submitted', 'manager_approved', 'approved', 'rejected', 'paid'];

function thisMonth() {
  return new Date().toISOString().slice(0, 7);
}

async function activeUsers(companyId, month) {
  return db.all(`
    SELECT DISTINCT users.id, users.name
    FROM claim_events
    JOIN users ON users.id = claim_events.user_id
    WHERE users.company_id = ? AND claim_events.created_at LIKE ? AND claim_events.action IN (?, ?, ?, ?, ?)
    ORDER BY users.name
  `, [companyId, month + '%'].concat(ACTIVE_ACTIONS));
}

router.get('/company/plan', signedIn, adminOnly, async function (req, res) {
  const month = thisMonth();
  const people = await activeUsers(req.user.company_id, month);
  const names = [];
  for (let i = 0; i < people.length; i++) {
    names.push(people[i].name);
  }
  res.json({
    plan: 'free',
    month: month,
    freeUsers: FREE_PLAN_USERS,
    pricePerUser: PRICE_PER_USER,
    activeUsers: names.length,
    names: names,
    overFree: names.length > FREE_PLAN_USERS,
    paidPlanCost: names.length > FREE_PLAN_USERS ? names.length * PRICE_PER_USER : 0,
    charging: false
  });
});

router.get('/changes', signedIn, async function (req, res) {
  const companyId = req.user.company_id;
  const claimRow = await db.get(`
    SELECT COUNT(*) AS total, COALESCE(MAX(claims.id), 0) AS last
    FROM claims
    JOIN users ON users.id = claims.user_id
    WHERE users.company_id = ?
  `, [companyId]);
  const eventRow = await db.get(`
    SELECT COALESCE(MAX(claim_events.id), 0) AS last
    FROM claim_events
    JOIN claims ON claims.id = claim_events.claim_id
    JOIN users ON users.id = claims.user_id
    WHERE users.company_id = ?
  `, [companyId]);
  const activityRow = await db.get(`
    SELECT COALESCE(MAX(id), 0) AS last
    FROM activity
    WHERE company_id = ?
  `, [companyId]);
  const drafts = await db.all(`
    SELECT id, title, category, expense_date, amount, currency, reason, receipt_name, kilometres, gst_amount, gstin
    FROM claims
    WHERE user_id = ? AND status = 'draft'
    ORDER BY id
  `, [req.user.id]);
  const text = [claimRow.total, claimRow.last, eventRow.last, activityRow.last, JSON.stringify(drafts)].join(':');
  res.set('Cache-Control', 'no-store');
  res.json({
    stamp: tools.hashText(text).slice(0, 16),
    role: req.user.role,
    isAdmin: req.user.is_admin === 1
  });
});

module.exports = router;
