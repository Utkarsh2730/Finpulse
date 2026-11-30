const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('./db.js');

const router = express.Router();

const TEAM_SIZES = ['1-10 people', '11-50 people', '51-200 people', '200+ people'];
const MAX_WRONG_TRIES = 10;
const WAIT_TIME = 5 * 60 * 1000;
const wrongTries = {};

function tooManyTries(email) {
  const entry = wrongTries[email];
  if (!entry) {
    return false;
  }
  if (Date.now() - entry.firstTry > WAIT_TIME) {
    delete wrongTries[email];
    return false;
  }
  return entry.count >= MAX_WRONG_TRIES;
}

function addWrongTry(email) {
  if (!wrongTries[email]) {
    wrongTries[email] = { count: 0, firstTry: Date.now() };
  }
  wrongTries[email].count = wrongTries[email].count + 1;
}

function clean(value) {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value).trim();
}

function isEmail(email) {
  return email.includes('@') && email.includes('.') && !email.includes(' ');
}

async function emailTaken(email) {
  const user = await db.get('SELECT id FROM users WHERE email = ?', [email]);
  if (user) {
    return true;
  }
  return false;
}

async function userInfo(user) {
  const company = await db.get('SELECT name FROM companies WHERE id = ?', [user.company_id]);
  let managerEmail = '';
  let managerName = '';
  if (user.manager_id) {
    const manager = await db.get('SELECT name, email FROM users WHERE id = ?', [user.manager_id]);
    if (manager) {
      managerEmail = manager.email;
      managerName = manager.name;
    }
  }
  return {
    name: user.name,
    email: user.email,
    role: user.role,
    title: user.title,
    isAdmin: user.is_admin === 1,
    company: company.name,
    managerEmail: managerEmail,
    managerName: managerName
  };
}

async function signedIn(req, res, next) {
  if (!req.session.email) {
    res.status(401).json({ error: 'Please sign in.' });
    return;
  }
  const user = await db.get('SELECT * FROM users WHERE email = ?', [req.session.email]);
  if (!user) {
    res.status(401).json({ error: 'Please sign in.' });
    return;
  }
  req.user = user;
  next();
}

function adminOnly(req, res, next) {
  if (req.user.is_admin !== 1) {
    res.status(403).json({ error: 'Only the company admin can do this.' });
    return;
  }
  next();
}

router.post('/companies', async function (req, res) {
  const companyName = clean(req.body.companyName);
  const name = clean(req.body.name);
  const teamSize = clean(req.body.teamSize);
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);

  if (companyName === '' || name === '') {
    res.status(400).json({ error: 'Enter your company name and your name.' });
    return;
  }
  if (!TEAM_SIZES.includes(teamSize)) {
    res.status(400).json({ error: 'Pick a team size.' });
    return;
  }
  if (!isEmail(email)) {
    res.status(400).json({ error: 'Enter a valid work email.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Use a password of at least 8 characters.' });
    return;
  }
  if (await emailTaken(email)) {
    res.status(409).json({ error: 'This email already has a Finpulse account.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  const newCompany = await db.run(`
    INSERT INTO companies (name, team_size)
    VALUES (?, ?)
  `, [companyName, teamSize]);

  const newUser = await db.run(`
    INSERT INTO users (company_id, name, email, password_hash, role, is_admin, title)
    VALUES (?, ?, ?, ?, 'manager', 1, 'Admin')
  `, [newCompany.lastInsertRowid, name, email, hash]);

  const user = await db.get('SELECT * FROM users WHERE id = ?', [newUser.lastInsertRowid]);
  req.session.email = user.email;
  res.status(201).json(await userInfo(user));
});

router.post('/signin', async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);
  if (tooManyTries(email)) {
    res.status(429).json({ error: 'Too many wrong tries. Wait 5 minutes and try again.' });
    return;
  }

  const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    addWrongTry(email);
    res.status(401).json({ error: 'Wrong email or password.' });
    return;
  }

  delete wrongTries[email];
  req.session.email = user.email;
  if (req.body.remember) {
    req.sessionOptions.maxAge = 30 * 24 * 60 * 60 * 1000;
  }
  res.json(await userInfo(user));
});

router.post('/signout', async function (req, res) {
  req.session = null;
  res.json({ ok: true });
});

router.get('/me', signedIn, async function (req, res) {
  res.json(await userInfo(req.user));
});

router.get('/team', signedIn, adminOnly, async function (req, res) {
  const people = await db.all(`
    SELECT * FROM users
    WHERE company_id = ?
    ORDER BY id
  `, [req.user.company_id]);
  const team = [];
  for (let i = 0; i < people.length; i++) {
    team.push(await userInfo(people[i]));
  }
  res.json(team);
});

router.post('/team/people', signedIn, adminOnly, async function (req, res) {
  const name = clean(req.body.name);
  const email = clean(req.body.email).toLowerCase();
  const role = clean(req.body.role);
  const password = clean(req.body.password);
  let title = clean(req.body.title);

  if (title === '') {
    if (role === 'manager') {
      title = 'Manager';
    } else if (role === 'finance') {
      title = 'Finance manager';
    } else {
      title = 'Employee';
    }
  }

  if (name === '') {
    res.status(400).json({ error: 'Enter their name.' });
    return;
  }
  if (!isEmail(email)) {
    res.status(400).json({ error: 'Enter a valid work email.' });
    return;
  }
  if (role !== 'employee' && role !== 'manager' && role !== 'finance') {
    res.status(400).json({ error: 'Pick a role.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Use a password of at least 8 characters.' });
    return;
  }
  if (await emailTaken(email)) {
    res.status(409).json({ error: 'This email already has a Finpulse account.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  await db.run(`
    INSERT INTO users (company_id, name, email, password_hash, role, title)
    VALUES (?, ?, ?, ?, ?, ?)
  `, [req.user.company_id, name, email, hash, role, title]);
  res.status(201).json({ ok: true });
});

router.post('/team/password', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);

  const person = await db.get(`
    SELECT id FROM users
    WHERE email = ? AND company_id = ?
  `, [email, req.user.company_id]);

  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'Use Change password for your own account.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Use a password of at least 8 characters.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, person.id]);
  res.json({ ok: true });
});

router.post('/me/password', signedIn, async function (req, res) {
  const currentPassword = clean(req.body.currentPassword);
  const newPassword = clean(req.body.newPassword);

  if (!bcrypt.compareSync(currentPassword, req.user.password_hash)) {
    res.status(400).json({ error: 'Your current password is wrong.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'Use a new password of at least 8 characters.' });
    return;
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  res.json({ ok: true });
});

router.post('/team/role', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const role = clean(req.body.role);

  const person = await db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ?
  `, [email, req.user.company_id]);

  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'You cannot change your own role.' });
    return;
  }
  if (role !== 'employee' && role !== 'manager' && role !== 'finance') {
    res.status(400).json({ error: 'Pick a role.' });
    return;
  }

  const defaultTitles = ['Employee', 'Manager', 'Finance manager'];
  let title = person.title;
  if (defaultTitles.includes(title)) {
    if (role === 'manager') {
      title = 'Manager';
    } else if (role === 'finance') {
      title = 'Finance manager';
    } else {
      title = 'Employee';
    }
  }

  await db.run(`
    UPDATE users
    SET role = ?, title = ?
    WHERE id = ?
  `, [role, title, person.id]);

  if (role !== 'manager') {
    await db.run('UPDATE users SET manager_id = NULL WHERE manager_id = ?', [person.id]);
  }
  if (role !== 'employee') {
    await db.run('UPDATE users SET manager_id = NULL WHERE id = ?', [person.id]);
  }
  res.json({ ok: true });
});

router.post('/team/manager', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const managerEmail = clean(req.body.managerEmail).toLowerCase();

  const person = await db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ?
  `, [email, req.user.company_id]);

  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.role !== 'employee') {
    res.status(400).json({ error: 'Only employees report to a manager.' });
    return;
  }

  let managerId = null;
  if (managerEmail !== '') {
    const manager = await db.get(`
      SELECT * FROM users
      WHERE email = ? AND company_id = ?
    `, [managerEmail, req.user.company_id]);
    if (!manager || manager.role !== 'manager') {
      res.status(400).json({ error: 'Pick a manager from your company.' });
      return;
    }
    managerId = manager.id;
  }

  await db.run('UPDATE users SET manager_id = ? WHERE id = ?', [managerId, person.id]);
  res.json({ ok: true });
});

module.exports = {
  router: router,
  signedIn: signedIn
};
