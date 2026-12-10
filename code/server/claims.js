const express = require('express');
const db = require('./db.js');
const auth = require('./auth.js');
const tools = require('./tools.js');
const notify = require('./notify.js');

const router = express.Router();
const signedIn = auth.signedIn;
const clean = tools.clean;

const CATEGORIES = [
  'Meals & entertainment',
  'Travel',
  'Local transport',
  'Mileage',
  'Accommodation',
  'Software & tools',
  'Office supplies',
  'Training',
  'Other'
];

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'JPY', 'CHF', 'HKD', 'THB', 'MYR', 'NZD', 'CNY'];
const RECEIPT_TYPES = ['data:application/pdf', 'data:image/png', 'data:image/jpeg'];
const MAX_RECEIPT_LENGTH = 4 * 1024 * 1024 + 100;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_AMOUNT = 100000000;

function claimCode(claim) {
  const year = claim.created_at.slice(0, 4);
  return 'EXP-' + year + '-' + String(claim.id).padStart(3, '0');
}

function readLimits(company) {
  try {
    return JSON.parse(company.category_limits || '{}');
  } catch (error) {
    return {};
  }
}

function claimInfo(claim, limits) {
  let originalAmount = claim.original_amount;
  if (originalAmount === null || originalAmount === undefined) {
    originalAmount = claim.amount;
  }
  let limit = null;
  if (limits && limits[claim.category] && claim.amount > limits[claim.category]) {
    limit = limits[claim.category];
  }
  return {
    id: claim.id,
    code: claimCode(claim),
    title: claim.title,
    category: claim.category,
    date: claim.expense_date,
    amount: claim.amount,
    currency: claim.currency,
    originalAmount: originalAmount,
    exchangeRate: claim.exchange_rate,
    reason: claim.reason,
    receiptName: claim.receipt_name,
    status: claim.status,
    reviewNote: claim.finance_note || claim.review_note,
    paidAt: claim.paid_at,
    gstAmount: claim.gst_amount,
    gstin: claim.gstin,
    kilometres: claim.kilometres,
    overLimit: limit,
    submittedAt: claim.created_at
  };
}

function receiptIsValid(receipt) {
  if (receipt === '') {
    return true;
  }
  if (receipt.length > MAX_RECEIPT_LENGTH) {
    return false;
  }
  for (let i = 0; i < RECEIPT_TYPES.length; i++) {
    const start = RECEIPT_TYPES[i] + ';base64,';
    if (receipt.startsWith(start)) {
      return BASE64_PATTERN.test(receipt.slice(start.length));
    }
  }
  return false;
}



function readNumber(value) {
  if (value === undefined || value === null || clean(value) === '') {
    return null;
  }
  return Number(value);
}

function readClaim(body) {
  const claim = {
    title: clean(body.title),
    category: clean(body.category),
    date: clean(body.date),
    amount: Number(body.amount),
    currency: clean(body.currency).toUpperCase() || 'INR',
    reason: clean(body.reason),
    receiptName: clean(body.receiptName),
    receipt: clean(body.receipt),
    gstAmount: readNumber(body.gstAmount),
    gstin: clean(body.gstin).toUpperCase(),
    kilometres: readNumber(body.kilometres),
    confirmDuplicate: body.confirmDuplicate === true,
    status: 'pending'
  };
  if (body.status === 'draft') {
    claim.status = 'draft';
  }
  if (claim.category === 'Mileage') {
    claim.currency = 'INR';
  }
  return claim;
}

function checkClaim(claim) {
  if (!claim.title) {
    return 'Enter an expense title.';
  }
  if (claim.title.length > 200 || claim.receiptName.length > 200) {
    return 'The title can be up to 200 characters.';
  }
  if (claim.reason.length > 2000) {
    return 'The reason can be up to 2000 characters.';
  }
  if (claim.date !== '' && !tools.dateIsReal(claim.date)) {
    return 'Pick a real expense date.';
  }
  if (!Number.isNaN(claim.amount) && !(claim.amount >= 0 && claim.amount <= MAX_AMOUNT)) {
    return 'Enter an amount up to 10,00,00,000.';
  }
  if (!receiptIsValid(claim.receipt)) {
    return 'The receipt must be a PDF, PNG or JPG of up to 3 MB.';
  }
  if (!CURRENCIES.includes(claim.currency)) {
    return 'Pick a currency from the list.';
  }
  if (claim.gstin !== '' && !GSTIN_PATTERN.test(claim.gstin)) {
    return 'The GSTIN should be 15 characters, like 29ABCDE1234F1Z5.';
  }
  if (claim.gstAmount !== null && (!(claim.gstAmount >= 0 && claim.gstAmount <= MAX_AMOUNT) || claim.currency !== 'INR')) {
    return 'GST can only be added to rupee claims, as a number of 0 or more.';
  }
  if (claim.kilometres !== null && !(claim.kilometres > 0 && claim.kilometres <= 5000)) {
    return 'Enter the distance in kilometres, up to 5000.';
  }
  if (claim.status === 'draft') {
    return '';
  }
  if (!CATEGORIES.includes(claim.category)) {
    return 'Pick a category.';
  }
  if (!claim.date) {
    return 'Pick the expense date.';
  }
  if (claim.date > tools.latestDate()) {
    return 'The expense date cannot be in the future.';
  }
  if (claim.category === 'Mileage' && claim.kilometres === null) {
    return 'Enter how many kilometres you drove.';
  }
  if (claim.category !== 'Mileage' && !(claim.amount >= 0.01)) {
    return 'Enter an amount greater than 0.';
  }
  if (claim.gstAmount !== null && claim.gstAmount > claim.amount) {
    return 'GST cannot be more than the amount.';
  }
  if (!claim.reason) {
    return 'Tell us how this expense supported your work.';
  }
  return '';
}

async function priceClaim(claim, company) {
  if (claim.category === 'Mileage' && claim.kilometres !== null) {
    const amount = Math.round(claim.kilometres * company.mileage_rate * 100) / 100;
    return { amount: amount, originalAmount: null, rate: null };
  }
  if (claim.category !== 'Mileage') {
    claim.kilometres = null;
  }
  if (!(claim.amount > 0)) {
    return { amount: 0, originalAmount: null, rate: null };
  }
  if (claim.currency === 'INR') {
    return { amount: Math.round(claim.amount * 100) / 100, originalAmount: null, rate: null };
  }
  if (!claim.date) {
    return { amount: 0, originalAmount: claim.amount, rate: null };
  }
  const rate = await tools.rateToRupees(claim.currency, claim.date);
  return {
    amount: Math.round(claim.amount * rate * 100) / 100,
    originalAmount: claim.amount,
    rate: rate
  };
}

async function companyOf(user) {
  return db.get('SELECT * FROM companies WHERE id = ?', [user.company_id]);
}

router.get('/claims', signedIn, async function (req, res) {
  const company = await companyOf(req.user);
  const limits = readLimits(company);
  const claims = await db.all(`
    SELECT * FROM claims
    WHERE user_id = ?
    ORDER BY created_at DESC, id DESC
  `, [req.user.id]);

  const list = [];
  for (let i = 0; i < claims.length; i++) {
    list.push(claimInfo(claims[i], limits));
  }
  res.json(list);
});

router.get('/claims/rules', signedIn, async function (req, res) {
  const company = await companyOf(req.user);
  res.json({
    mileageRate: company.mileage_rate,
    limits: readLimits(company),
    categories: CATEGORIES,
    currencies: CURRENCIES
  });
});

router.get('/claims/:id/history', signedIn, async function (req, res) {
  const claim = await db.get('SELECT * FROM claims WHERE id = ? AND user_id = ?', [tools.idOf(req.params.id), req.user.id]);
  if (!claim) {
    res.status(404).json({ error: 'This claim was not found.' });
    return;
  }
  res.json(await notify.claimHistory(claim));
});

async function saveClaim(req, res, saved) {
  const claim = readClaim(req.body);
  const problem = checkClaim(claim);
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const company = await companyOf(req.user);
  let price;
  try {
    price = await priceClaim(claim, company);
  } catch (error) {
    res.status(502).json({ error: 'Could not get the exchange rate for that date. Try again in a minute.' });
    return;
  }

  let receiptName = claim.receiptName || null;
  let receiptHash = null;
  if (claim.receipt) {
    receiptHash = tools.hashText(claim.receipt);
  } else if (saved) {
    receiptName = saved.receipt_name;
    receiptHash = saved.receipt_hash;
  }

  if (claim.status === 'pending' && !claim.confirmDuplicate) {
    let id = 0;
    if (saved) {
      id = saved.id;
    }
    const duplicate = await notify.findDuplicate(req.user.company_id, {
      id: id,
      user_id: req.user.id,
      amount: price.amount,
      expense_date: claim.date,
      receipt_hash: receiptHash
    });
    if (duplicate) {
      res.status(409).json({
        error: duplicate.reason + duplicate.code + ' (' + duplicate.title + ', ' + duplicate.person + '). Is this a different expense?',
        duplicate: duplicate
      });
      return;
    }
  }

  let status = claim.status;
  if (status === 'pending') {
    status = await notify.firstStatus(req.user);
  }

  const values = [claim.title, claim.category, claim.date, price.amount, claim.currency, price.originalAmount, price.rate, claim.reason, receiptName, receiptHash, status, claim.gstAmount, claim.gstin || null, claim.kilometres];
  let id;
  if (saved) {
    id = saved.id;
    values.push(id);
    const changed = await db.run(`
      UPDATE claims
      SET title = ?, category = ?, expense_date = ?, amount = ?, currency = ?, original_amount = ?, exchange_rate = ?, reason = ?, receipt_name = ?, receipt_hash = ?, status = ?, gst_amount = ?, gstin = ?, kilometres = ?
      WHERE id = ? AND status = 'draft'
    `, values);
    if (changed.changes !== 1) {
      res.status(400).json({ error: 'Only drafts can be changed.' });
      return;
    }
  } else {
    values.unshift(req.user.id);
    const result = await db.run(`
      INSERT INTO claims (user_id, title, category, expense_date, amount, currency, original_amount, exchange_rate, reason, receipt_name, receipt_hash, status, gst_amount, gstin, kilometres)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, values);
    id = result.lastInsertRowid;
  }

  if (claim.receipt) {
    await db.run('DELETE FROM receipts WHERE claim_id = ?', [id]);
    await db.run('INSERT INTO receipts (claim_id, data) VALUES (?, ?)', [id, claim.receipt]);
  }

  if (claim.status === 'pending') {
    await tools.addEvent(id, req.user.id, 'submitted', '');
  }
  const skipped = { user_id: req.user.id, title: claim.title, amount: price.amount };
  const helper = { name: 'Finpulse' };
  if (status === 'pending') {
    try {
      await notify.claimSent(req, req.user, skipped);
    } catch (error) {
      console.error('Could not email the reviewers: ' + error.message);
    }
  } else if (status === 'manager_approved') {
    await tools.addEvent(id, null, 'manager_approved', 'No other manager can review this claim, so it went straight to finance.');
    try {
      await notify.claimDecided(req, helper, skipped, 'manager_approved', '');
    } catch (error) {
      console.error('Could not send the claim emails: ' + error.message);
    }
  } else if (status === 'approved') {
    await tools.addEvent(id, null, 'approved', 'Nobody else in the company can review this claim, so it was approved when it was sent.');
    try {
      await notify.claimDecided(req, helper, skipped, 'approved', '');
    } catch (error) {
      console.error('Could not send the claim emails: ' + error.message);
    }
  }

  let warning = '';
  const limits = readLimits(company);
  if (limits[claim.category] && price.amount > limits[claim.category]) {
    warning = 'This is above the ' + notify.rupees(limits[claim.category]) + ' limit for ' + claim.category + ', so your manager will see a flag.';
  }

  res.status(saved ? 200 : 201).json({ id: id, amount: price.amount, status: status, warning: warning });
}

router.post('/claims', signedIn, async function (req, res) {
  await saveClaim(req, res, null);
});

router.post('/claims/:id/withdraw', signedIn, async function (req, res) {
  const saved = await db.get('SELECT * FROM claims WHERE id = ? AND user_id = ?', [tools.idOf(req.params.id), req.user.id]);
  if (!saved) {
    res.status(404).json({ error: 'This claim was not found.' });
    return;
  }
  if (saved.status !== 'pending') {
    res.status(400).json({ error: 'A manager has already looked at this claim, so it cannot be changed.' });
    return;
  }
  const changed = await db.run("UPDATE claims SET status = 'draft' WHERE id = ? AND status = 'pending'", [saved.id]);
  if (changed.changes !== 1) {
    res.status(400).json({ error: 'A manager has already looked at this claim, so it cannot be changed.' });
    return;
  }
  await tools.addEvent(saved.id, req.user.id, 'withdrawn', '');
  res.json({ ok: true });
});

router.post('/claims/:id', signedIn, async function (req, res) {
  const saved = await db.get('SELECT * FROM claims WHERE id = ? AND user_id = ?', [tools.idOf(req.params.id), req.user.id]);
  if (!saved) {
    res.status(404).json({ error: 'This claim was not found.' });
    return;
  }
  if (saved.status !== 'draft') {
    res.status(400).json({ error: 'Only drafts can be changed.' });
    return;
  }
  await saveClaim(req, res, saved);
});

module.exports = router;
module.exports.readLimits = readLimits;
module.exports.claimCode = claimCode;
module.exports.CATEGORIES = CATEGORIES;
