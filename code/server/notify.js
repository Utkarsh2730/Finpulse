const db = require('./db.js');
const tools = require('./tools.js');

function rupees(amount) {
  return '₹' + Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

async function managersOf(person) {
  if (person.manager_id) {
    const manager = await db.get('SELECT * FROM users WHERE id = ?', [person.manager_id]);
    const list = [manager];
    if (manager.delegate_id) {
      const delegate = await db.get('SELECT * FROM users WHERE id = ?', [manager.delegate_id]);
      if (delegate) {
        list.push(delegate);
      }
    }
    return list;
  }
  return db.all(`
    SELECT * FROM users
    WHERE company_id = ? AND role = 'manager' AND id != ? AND removed = 0
  `, [person.company_id, person.id]);
}

async function financeOf(person) {
  return db.all(`
    SELECT * FROM users
    WHERE company_id = ? AND role = 'finance' AND id != ? AND removed = 0
  `, [person.company_id, person.id]);
}

async function claimSent(req, person, claim) {
  const managers = await managersOf(person);
  for (let i = 0; i < managers.length; i++) {
    await tools.sendEmail(managers[i].email,
      person.name + ' sent a claim for review',
      'Hi ' + managers[i].name + ',\n\n' +
      person.name + ' sent "' + claim.title + '" for ' + rupees(claim.amount) + '.\n' +
      'Review it here: ' + tools.siteAddress(req) + '/manager\n\nFinpulse');
  }
}

async function claimDecided(req, reviewer, claim, decision, note) {
  const person = await db.get('SELECT * FROM users WHERE id = ?', [claim.user_id]);
  if (!person) {
    return;
  }

  if (decision === 'manager_approved') {
    const finance = await financeOf(person);
    for (let i = 0; i < finance.length; i++) {
      await tools.sendEmail(finance[i].email,
        'A claim is ready for the final check',
        'Hi ' + finance[i].name + ',\n\n' +
        reviewer.name + ' approved "' + claim.title + '" from ' + person.name + ' for ' + rupees(claim.amount) + '.\n' +
        'Give the final decision here: ' + tools.siteAddress(req) + '/finance\n\nFinpulse');
    }
  }

  let subject = 'is with finance';
  let line = 'was approved by ' + reviewer.name + ' and is now with finance.';
  if (decision === 'approved') {
    subject = 'is approved';
    line = 'was approved. Finance will pay it soon.';
  }
  if (decision === 'rejected') {
    subject = 'was rejected';
    line = 'was rejected by ' + reviewer.name + '.\nTheir note: ' + note;
  }
  if (decision === 'paid') {
    subject = 'is paid';
    line = 'was paid on ' + claim.paidDate + '.';
  }
  await tools.sendEmail(person.email,
    'Your claim "' + claim.title + '" ' + subject,
    'Hi ' + person.name + ',\n\n' +
    'Your claim "' + claim.title + '" for ' + rupees(claim.amount) + ' ' + line + '\n' +
    'See it here: ' + tools.siteAddress(req) + '/employee\n\nFinpulse');
}

const EVENT_NAMES = {
  submitted: 'Submitted',
  withdrawn: 'Withdrawn to edit',
  manager_approved: 'Approved by the manager',
  approved: 'Final approval from finance',
  rejected: 'Rejected',
  paid: 'Paid'
};

async function claimHistory(claim) {
  const events = await db.all(`
    SELECT claim_events.*, users.name AS person_name
    FROM claim_events
    LEFT JOIN users ON users.id = claim_events.user_id
    WHERE claim_events.claim_id = ?
    ORDER BY claim_events.created_at, claim_events.id
  `, [claim.id]);

  const list = [];
  for (let i = 0; i < events.length; i++) {
    list.push({
      what: EVENT_NAMES[events[i].action] || events[i].action,
      action: events[i].action,
      who: events[i].person_name || '',
      note: events[i].note || '',
      when: events[i].created_at
    });
  }
  if (list.length > 0 || claim.status === 'draft') {
    return list;
  }

  list.push({ what: 'Submitted', action: 'submitted', who: '', note: '', when: claim.created_at });
  if (claim.status === 'manager_approved' || claim.status === 'approved') {
    list.push({ what: EVENT_NAMES.manager_approved, action: 'manager_approved', who: '', note: claim.review_note || '', when: '' });
  }
  if (claim.status === 'approved') {
    list.push({ what: EVENT_NAMES.approved, action: 'approved', who: '', note: claim.finance_note || '', when: '' });
  }
  if (claim.status === 'rejected') {
    list.push({ what: EVENT_NAMES.rejected, action: 'rejected', who: '', note: claim.finance_note || claim.review_note || '', when: '' });
  }
  if (claim.paid_at) {
    list.push({ what: EVENT_NAMES.paid, action: 'paid', who: '', note: '', when: claim.paid_at });
  }
  return list;
}

async function otherFinanceCount(companyId, personId) {
  const row = await db.get(`
    SELECT COUNT(*) AS total FROM users
    WHERE company_id = ? AND role = 'finance' AND id != ? AND removed = 0
  `, [companyId, personId]);
  return Number(row.total);
}

async function firstStatus(person) {
  if (!person.manager_id) {
    const row = await db.get(`
      SELECT COUNT(*) AS total FROM users
      WHERE company_id = ? AND role = 'manager' AND id != ? AND removed = 0
    `, [person.company_id, person.id]);
    if (Number(row.total) === 0) {
      if (await otherFinanceCount(person.company_id, person.id) > 0) {
        return 'manager_approved';
      }
      return 'approved';
    }
  }
  return 'pending';
}

function duplicateInfo(other, sameReceipt) {
  let reason = 'Same amount and date as ';
  if (sameReceipt) {
    reason = 'Same receipt as ';
  }
  return {
    code: 'EXP-' + other.created_at.slice(0, 4) + '-' + String(other.id).padStart(3, '0'),
    title: other.title,
    person: other.person_name,
    reason: reason
  };
}

async function findDuplicate(companyId, claim) {
  const rows = await db.all(`
    SELECT claims.id, claims.user_id, claims.amount, claims.expense_date, claims.receipt_hash, claims.created_at, claims.title, users.name AS person_name
    FROM claims
    JOIN users ON users.id = claims.user_id
    WHERE users.company_id = ? AND claims.id != ? AND claims.status NOT IN ('draft', 'rejected')
      AND ((claims.user_id = ? AND claims.expense_date = ? AND claims.amount BETWEEN ? AND ?) OR claims.receipt_hash = ?)
    ORDER BY claims.id
    LIMIT 1
  `, [companyId, claim.id, claim.user_id, claim.expense_date, claim.amount - 0.005, claim.amount + 0.005, claim.receipt_hash || 'none']);
  if (rows.length === 0) {
    return null;
  }
  return duplicateInfo(rows[0], claim.receipt_hash && rows[0].receipt_hash === claim.receipt_hash);
}

async function duplicatesFor(companyId, claims) {
  const found = {};
  for (let start = 0; start < claims.length; start = start + 500) {
    const part = claims.slice(start, start + 500);
    const ids = [];
    const marks = [];
    for (let i = 0; i < part.length; i++) {
      ids.push(part[i].id);
      marks.push('?');
    }
    await duplicatesOfSome(companyId, ids, marks, found);
  }
  return found;
}

async function duplicatesOfSome(companyId, ids, marks, found) {
  const rows = await db.all(`
    SELECT mine.id AS claim_id, mine.receipt_hash AS my_hash,
      other.id, other.created_at, other.title, other.receipt_hash, users.name AS person_name
    FROM claims AS mine
    JOIN users AS owners ON owners.id = mine.user_id
    JOIN claims AS other ON other.id != mine.id AND other.status NOT IN ('draft', 'rejected')
      AND ((other.user_id = mine.user_id AND other.expense_date = mine.expense_date AND other.amount BETWEEN mine.amount - 0.005 AND mine.amount + 0.005)
        OR (mine.receipt_hash IS NOT NULL AND other.receipt_hash = mine.receipt_hash))
    JOIN users ON users.id = other.user_id AND users.company_id = owners.company_id
    WHERE owners.company_id = ? AND mine.status NOT IN ('draft', 'rejected') AND mine.id IN (` + marks.join(', ') + `)
    ORDER BY other.id
  `, [companyId].concat(ids));
  for (let i = 0; i < rows.length; i++) {
    if (!found[rows[i].claim_id]) {
      found[rows[i].claim_id] = duplicateInfo(rows[i], rows[i].my_hash && rows[i].receipt_hash === rows[i].my_hash);
    }
  }
}

module.exports = {
  rupees: rupees,
  claimSent: claimSent,
  claimDecided: claimDecided,
  claimHistory: claimHistory,
  otherFinanceCount: otherFinanceCount,
  firstStatus: firstStatus,
  findDuplicate: findDuplicate,
  duplicatesFor: duplicatesFor
};
