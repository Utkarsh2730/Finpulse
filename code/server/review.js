const express = require('express');
const db = require('./db.js');
const auth = require('./auth.js');
const tools = require('./tools.js');
const notify = require('./notify.js');
const claims = require('./claims.js');

const router = express.Router();
const signedIn = auth.signedIn;
const clean = tools.clean;

const CLAIM_QUERY = `
  SELECT claims.*, users.name AS person_name, users.title AS person_title, users.manager_id AS person_manager_id,
    managers.name AS manager_name, managers.delegate_id AS manager_delegate_id
  FROM claims
  JOIN users ON users.id = claims.user_id
  LEFT JOIN users AS managers ON managers.id = users.manager_id
`;

function reviewersOnly(req, res, next) {
  if (req.user.role !== 'manager' && req.user.role !== 'finance') {
    res.status(403).json({ error: 'Only managers and finance can review claims.' });
    return;
  }
  next();
}

function viewersOnly(req, res, next) {
  if (req.user.role !== 'manager' && req.user.role !== 'finance' && req.user.role !== 'admin') {
    res.status(403).json({ error: 'Only managers, finance and admins can see these claims.' });
    return;
  }
  next();
}

function seesAll(user) {
  return user.role === 'finance' || user.role === 'admin';
}

function financeOnly(req, res, next) {
  if (req.user.role !== 'finance') {
    res.status(403).json({ error: 'Only finance can do this.' });
    return;
  }
  next();
}

function managersOnly(req, res, next) {
  if (req.user.role !== 'manager') {
    res.status(403).json({ error: 'Only managers can do this.' });
    return;
  }
  next();
}

function reviewInfo(claim, limits, duplicates) {
  let originalAmount = claim.original_amount;
  if (originalAmount === null || originalAmount === undefined) {
    originalAmount = claim.amount;
  }
  let limit = null;
  if (limits[claim.category] && claim.amount > limits[claim.category]) {
    limit = limits[claim.category];
  }
  return {
    id: claim.id,
    code: claims.claimCode(claim),
    title: claim.title,
    category: claim.category,
    date: claim.expense_date,
    amount: claim.amount,
    currency: claim.currency,
    originalAmount: originalAmount,
    exchangeRate: claim.exchange_rate,
    reason: claim.reason,
    receiptName: claim.receipt_name,
    hasReceipt: Boolean(claim.receipt_name),
    status: claim.status,
    managerNote: claim.review_note,
    financeNote: claim.finance_note,
    reviewNote: claim.finance_note || claim.review_note,
    person: claim.person_name,
    personTitle: claim.person_title,
    managerName: claim.manager_name || '',
    paidAt: claim.paid_at,
    gstAmount: claim.gst_amount,
    gstin: claim.gstin,
    kilometres: claim.kilometres,
    overLimit: limit,
    duplicate: duplicates[claim.id] || null,
    submittedAt: claim.created_at
  };
}

function onMyTeam(user, claim) {
  if (seesAll(user)) {
    return true;
  }
  if (claim.person_manager_id === null) {
    return true;
  }
  return claim.person_manager_id === user.id || claim.manager_delegate_id === user.id;
}

async function findClaim(id, user) {
  const claim = await db.get(CLAIM_QUERY + `
    WHERE claims.id = ? AND users.company_id = ? AND claims.user_id != ? AND claims.status != 'draft'
  `, [id, user.company_id, user.id]);
  if (!claim || !onMyTeam(user, claim)) {
    return null;
  }
  return claim;
}

async function companyLimits(user) {
  const company = await db.get('SELECT * FROM companies WHERE id = ?', [user.company_id]);
  return claims.readLimits(company);
}

const OPEN_CLAIMS = "(claims.status IN ('pending', 'manager_approved') OR (claims.status = 'approved' AND claims.paid_at IS NULL))";

function teamWhere(user, args) {
  args.push(user.company_id, user.id);
  let where = "users.company_id = ? AND claims.user_id != ? AND claims.status != 'draft'";
  if (!seesAll(user)) {
    where = where + ' AND (users.manager_id IS NULL OR users.manager_id = ? OR managers.delegate_id = ?)';
    args.push(user.id, user.id);
  }
  return where;
}

router.get('/review/years', signedIn, viewersOnly, async function (req, res) {
  const args = [];
  const where = teamWhere(req.user, args);
  const rows = await db.all(`
    SELECT DISTINCT SUBSTR(claims.expense_date, 1, 4) AS year
    FROM claims
    JOIN users ON users.id = claims.user_id
    LEFT JOIN users AS managers ON managers.id = users.manager_id
    WHERE ` + where + `
    ORDER BY year DESC
  `, args);
  const thisYear = String(new Date().getFullYear());
  const years = [thisYear];
  for (let i = 0; i < rows.length; i++) {
    if (/^\d{4}$/.test(rows[i].year) && !years.includes(rows[i].year)) {
      years.push(rows[i].year);
    }
  }
  years.sort().reverse();
  res.json(years);
});

router.get('/review/claims', signedIn, viewersOnly, async function (req, res) {
  const args = [];
  let where = teamWhere(req.user, args);
  if (req.query.open === '1') {
    where = where + ' AND ' + OPEN_CLAIMS;
  } else {
    let year = clean(req.query.year);
    if (year === '') {
      year = String(new Date().getFullYear());
    }
    if (!/^\d{4}$/.test(year)) {
      res.status(400).json({ error: 'Pick a year like 2026.' });
      return;
    }
    where = where + ' AND (claims.expense_date LIKE ? OR ' + OPEN_CLAIMS + ')';
    args.push(year + '%');
  }
  const rows = await db.all(CLAIM_QUERY + `
    WHERE ` + where + `
    ORDER BY claims.created_at DESC, claims.id DESC
  `, args);
  const limits = await companyLimits(req.user);
  const duplicates = await notify.duplicatesFor(req.user.company_id, rows);

  const list = [];
  for (let i = 0; i < rows.length; i++) {
    list.push(reviewInfo(rows[i], limits, duplicates));
  }
  res.json(list);
});

router.get('/review/claims/:id/receipt', signedIn, viewersOnly, async function (req, res) {
  const claim = await findClaim(tools.idOf(req.params.id), req.user);
  const receipt = claim ? await db.get('SELECT data FROM receipts WHERE claim_id = ?', [claim.id]) : null;
  if (!receipt) {
    res.status(404).json({ error: 'This claim has no receipt.' });
    return;
  }

  const parts = receipt.data.split(';base64,');
  const type = parts[0].replace('data:', '');
  res.type(type);
  res.send(Buffer.from(parts[1], 'base64'));
});

router.get('/review/claims/:id/history', signedIn, viewersOnly, async function (req, res) {
  const claim = await findClaim(tools.idOf(req.params.id), req.user);
  if (!claim) {
    res.status(404).json({ error: 'This claim was not found.' });
    return;
  }
  res.json(await notify.claimHistory(claim));
});

async function decideClaim(req, claim, decision, note) {
  let waitingStatus = 'pending';
  if (req.user.role === 'finance') {
    waitingStatus = 'manager_approved';
  }
  if (claim.status !== waitingStatus) {
    return 'This claim is not waiting for you.';
  }
  if (decision !== 'approved' && decision !== 'rejected') {
    return 'Pick approve or reject.';
  }
  if (decision === 'rejected' && note === '') {
    return 'Add a note so they know why it was rejected.';
  }
  if (note.length > 1000) {
    return 'The note can be up to 1000 characters.';
  }

  let newStatus = decision;
  let changed;
  let skipNote = '';
  if (req.user.role === 'manager') {
    if (decision === 'approved') {
      newStatus = 'manager_approved';
      if (await notify.otherFinanceCount(req.user.company_id, claim.user_id) === 0) {
        newStatus = 'approved';
        skipNote = 'There is nobody else in finance, so the manager approval is final.';
      }
    }
    changed = await db.run('UPDATE claims SET status = ?, review_note = ? WHERE id = ? AND status = ?', [newStatus, note, claim.id, waitingStatus]);
  } else {
    changed = await db.run('UPDATE claims SET status = ?, finance_note = ? WHERE id = ? AND status = ?', [newStatus, note, claim.id, waitingStatus]);
  }
  if (changed.changes !== 1) {
    return 'This claim is not waiting for you.';
  }
  await tools.addEvent(claim.id, req.user.id, newStatus, note || skipNote);
  try {
    await notify.claimDecided(req, req.user, claim, newStatus, note);
  } catch (error) {
    console.error('Could not send the decision emails: ' + error.message);
  }
  req.newStatus = newStatus;
  return '';
}

router.post('/review/claims/:id', signedIn, reviewersOnly, async function (req, res) {
  const claim = await findClaim(tools.idOf(req.params.id), req.user);
  if (!claim) {
    res.status(404).json({ error: 'This claim was not found.' });
    return;
  }
  const problem = await decideClaim(req, claim, clean(req.body.decision), clean(req.body.note));
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }
  res.json({ ok: true, status: req.newStatus });
});

function readIds(body) {
  const ids = [];
  if (!Array.isArray(body.ids)) {
    return ids;
  }
  for (let i = 0; i < body.ids.length && i < 200; i++) {
    const id = tools.idOf(body.ids[i]);
    if (id > 0 && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

router.post('/review/bulk', signedIn, reviewersOnly, async function (req, res) {
  const ids = readIds(req.body);
  const note = clean(req.body.note);
  if (ids.length === 0) {
    res.status(400).json({ error: 'Pick at least one claim.' });
    return;
  }

  let done = 0;
  const skipped = [];
  for (let i = 0; i < ids.length; i++) {
    const claim = await findClaim(ids[i], req.user);
    if (!claim) {
      skipped.push(ids[i]);
      continue;
    }
    const problem = await decideClaim(req, claim, 'approved', note);
    if (problem) {
      skipped.push(ids[i]);
    } else {
      done = done + 1;
    }
  }
  if (done > 0) {
    await tools.logActivity(req.user, req.user.name + ' approved ' + done + ' claim(s) at once');
  }
  let asked = 0;
  if (Array.isArray(req.body.ids)) {
    asked = req.body.ids.length;
  }
  res.json({ approved: done, skipped: Math.max(skipped.length, asked - done) });
});

router.post('/review/paid', signedIn, financeOnly, async function (req, res) {
  const ids = readIds(req.body);
  let paidDate = clean(req.body.date);
  if (paidDate === '') {
    paidDate = new Date().toISOString().slice(0, 10);
  }
  if (!tools.dateIsReal(paidDate) || paidDate > tools.latestDate()) {
    res.status(400).json({ error: 'Pick a real payment date, today or earlier.' });
    return;
  }
  if (ids.length === 0) {
    res.status(400).json({ error: 'Pick at least one claim.' });
    return;
  }

  let done = 0;
  for (let i = 0; i < ids.length; i++) {
    const claim = await findClaim(ids[i], req.user);
    if (!claim || claim.status !== 'approved' || claim.paid_at) {
      continue;
    }
    const changed = await db.run("UPDATE claims SET paid_at = ? WHERE id = ? AND status = 'approved' AND paid_at IS NULL", [paidDate, claim.id]);
    if (changed.changes !== 1) {
      continue;
    }
    await tools.addEvent(claim.id, req.user.id, 'paid', '');
    claim.paidDate = paidDate;
    try {
      await notify.claimDecided(req, req.user, claim, 'paid', '');
    } catch (error) {
      console.error('Could not send the payment email: ' + error.message);
    }
    done = done + 1;
  }
  if (done === 0) {
    res.status(400).json({ error: 'None of these claims are approved and waiting to be paid.' });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' marked ' + done + ' claim(s) as paid on ' + paidDate);
  res.json({ paid: done });
});

router.get('/review/delegate', signedIn, managersOnly, async function (req, res) {
  let delegate = null;
  if (req.user.delegate_id) {
    delegate = await db.get('SELECT name, email FROM users WHERE id = ?', [req.user.delegate_id]);
  }
  const managers = await db.all(`
    SELECT name, email, delegate_id FROM users
    WHERE company_id = ? AND role = 'manager' AND id != ? AND removed = 0
    ORDER BY name
  `, [req.user.company_id, req.user.id]);
  const managerList = [];
  for (let i = 0; i < managers.length; i++) {
    managerList.push({ name: managers[i].name, email: managers[i].email, away: Boolean(managers[i].delegate_id) });
  }
  const coveringFor = await db.all(`
    SELECT name FROM users
    WHERE delegate_id = ? AND role = 'manager'
  `, [req.user.id]);
  const names = [];
  for (let i = 0; i < coveringFor.length; i++) {
    names.push(coveringFor[i].name);
  }
  res.json({ delegate: delegate || null, managers: managerList, coveringFor: names });
});

router.post('/review/delegate', signedIn, managersOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  if (email === '') {
    await db.run('UPDATE users SET delegate_id = NULL WHERE id = ?', [req.user.id]);
    await tools.logActivity(req.user, req.user.name + ' took back their approvals');
    res.json({ ok: true });
    return;
  }
  const delegate = await db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ? AND role = 'manager' AND removed = 0
  `, [email, req.user.company_id]);
  if (!delegate || delegate.id === req.user.id) {
    res.status(400).json({ error: 'Pick another manager from your company.' });
    return;
  }
  const awayText = delegate.name + ' is away and has handed their own approvals to someone else. Pick a manager who is in.';
  if (delegate.delegate_id) {
    res.status(400).json({ error: awayText });
    return;
  }
  const done = await db.inTransaction(req.user.company_id, async function (tx) {
    const fresh = await tx.get('SELECT delegate_id FROM users WHERE id = ?', [delegate.id]);
    if (!fresh || fresh.delegate_id) {
      return false;
    }
    await tx.run('UPDATE users SET delegate_id = ? WHERE id = ?', [delegate.id, req.user.id]);
    return true;
  });
  if (!done) {
    res.status(400).json({ error: awayText });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' handed their approvals to ' + delegate.name);
  res.json({ ok: true });
});

function thisMonth() {
  return new Date().toISOString().slice(0, 7);
}

async function teamSpend(managerId, month) {
  const row = await db.get(`
    SELECT COALESCE(SUM(claims.amount), 0) AS total
    FROM claims
    JOIN users ON users.id = claims.user_id
    WHERE users.manager_id = ? AND claims.status IN ('manager_approved', 'approved') AND claims.expense_date LIKE ?
  `, [managerId, month + '%']);
  return row.total;
}

router.get('/review/budgets', signedIn, viewersOnly, async function (req, res) {
  const month = clean(req.query.month) || thisMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    res.status(400).json({ error: 'Pick a month like 2026-12.' });
    return;
  }
  let managers;
  if (seesAll(req.user)) {
    managers = await db.all(`
      SELECT * FROM users
      WHERE company_id = ? AND role = 'manager' AND removed = 0
      ORDER BY name
    `, [req.user.company_id]);
  } else {
    managers = [req.user];
  }
  const list = [];
  for (let i = 0; i < managers.length; i++) {
    list.push({
      manager: managers[i].name,
      email: managers[i].email,
      budget: managers[i].team_budget,
      spent: await teamSpend(managers[i].id, month)
    });
  }
  res.json({ month: month, teams: list });
});

module.exports = router;
