const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db.js');
const tools = require('./tools.js');
const passwordRules = require('../public/js/password-rules.js');

async function companyNameOf(companyId) {
  const company = await db.get('SELECT name FROM companies WHERE id = ?', [companyId]);
  return company ? company.name : '';
}

const router = express.Router();
const clean = tools.clean;

const TEAM_SIZES = ['1-5 people', '6-10 people', '11-50 people', '51-200 people', '200+ people'];
const OLD_TEAM_SIZES = ['1-10 people'];
const ROLES = ['employee', 'manager', 'finance', 'admin'];
const DEFAULT_TITLES = ['Employee', 'Manager', 'Finance manager', 'Admin'];

function titleFor(role) {
  return DEFAULT_TITLES[ROLES.indexOf(role)];
}
const CODE_WAIT = 10 * 60 * 1000;

function isEmail(email) {
  return email.length <= 200 && email.includes('@') && email.includes('.') && !email.includes(' ');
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
    managerName: managerName,
    twoStep: user.totp_on === 1,
    budget: user.team_budget
  };
}

async function signedIn(req, res, next) {
  if (!req.session.email) {
    res.status(401).json({ error: 'Please sign in.' });
    return;
  }
  const user = await db.get('SELECT * FROM users WHERE email = ?', [req.session.email]);
  if (!user || user.removed === 1 || req.session.key !== tools.sessionKey(user)) {
    req.session = null;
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

const SIGNUPS_PER_DAY = 5;
const SIGNUP_TRIES_PER_TEN_MINUTES = 30;
const ONE_DAY = 24 * 60 * 60 * 1000;
const TEN_MINUTES = 10 * 60 * 1000;

router.post('/companies', async function (req, res) {
  const network = req.ip || 'unknown';
  if ((await tools.addTry('signup-try:' + network, TEN_MINUTES)) > SIGNUP_TRIES_PER_TEN_MINUTES) {
    res.status(429).json({ error: 'Too many sign-up tries from this network. Wait 10 minutes and try again.' });
    return;
  }
  if ((await tools.triesSoFar('signup:' + network, ONE_DAY)) >= SIGNUPS_PER_DAY) {
    res.status(429).json({ error: 'Too many companies were created from this network today. Try again tomorrow, or ask for help on the Help page.' });
    return;
  }
  const companyName = clean(req.body.companyName);
  const founderRole = req.body.approver === true ? 'finance' : 'admin';
  const name = clean(req.body.name);
  const teamSize = clean(req.body.teamSize);
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);

  if (companyName === '' || name === '') {
    res.status(400).json({ error: 'Enter your company name and your name.' });
    return;
  }
  if (companyName.length > 100 || name.length > 100) {
    res.status(400).json({ error: 'Names can be up to 100 characters.' });
    return;
  }
  if (!TEAM_SIZES.includes(teamSize) && !OLD_TEAM_SIZES.includes(teamSize)) {
    res.status(400).json({ error: 'Pick a team size.' });
    return;
  }
  if (!isEmail(email)) {
    res.status(400).json({ error: 'Enter a valid work email.' });
    return;
  }
  const signUpProblem = passwordRules.problem(password, { name: name, email: email, company: companyName });
  if (signUpProblem) {
    res.status(400).json({ error: signUpProblem });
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

  let newUser;
  try {
    newUser = await db.run(`
      INSERT INTO users (company_id, name, email, password_hash, role, is_admin, title)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `, [newCompany.lastInsertRowid, name, email, hash, founderRole, founderRole === 'finance' ? 'Founder' : 'Admin']);
  } catch (error) {
    await db.run('DELETE FROM companies WHERE id = ?', [newCompany.lastInsertRowid]);
    res.status(409).json({ error: 'This email already has a Finpulse account.' });
    return;
  }

  const user = await db.get('SELECT * FROM users WHERE id = ?', [newUser.lastInsertRowid]);
  await tools.addTry('signup:' + network, ONE_DAY);
  if (founderRole === 'finance') {
    await tools.logActivity(user, user.name + ' registered ' + companyName + ' and will approve and pay claims');
  } else {
    await tools.logActivity(user, user.name + ' registered ' + companyName);
  }
  req.session.email = user.email;
  req.session.key = tools.sessionKey(user);
  res.status(201).json(await userInfo(user));
});

router.post('/signin', async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);
  if (await tools.tooManyTries(email)) {
    res.status(429).json({ error: 'Too many wrong tries. Wait 5 minutes and try again.' });
    return;
  }

  const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);

  if (!user || user.removed === 1 || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'Wrong email or password.' });
    return;
  }

  await tools.clearTries(email);
  if (user.totp_on === 1) {
    req.session.waitingEmail = user.email;
    req.session.waitingSince = Date.now();
    req.session.remember = Boolean(req.body.remember);
    res.json({ needsCode: true });
    return;
  }

  req.session.email = user.email;
  req.session.key = tools.sessionKey(user);
  if (req.body.remember) {
    req.sessionOptions.maxAge = 30 * 24 * 60 * 60 * 1000;
  }
  res.json(await userInfo(user));
});

router.post('/signin/code', async function (req, res) {
  const email = req.session.waitingEmail;
  if (!email || Date.now() - req.session.waitingSince > CODE_WAIT) {
    res.status(401).json({ error: 'Sign in with your password again.' });
    return;
  }
  const key = 'code:' + email;
  if (await tools.tooManyTries(key)) {
    res.status(429).json({ error: 'Too many wrong codes. Wait 5 minutes and try again.' });
    return;
  }
  const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
  let step = 0;
  if (user && user.removed === 0) {
    step = tools.codeStep(user.totp_secret, req.body.code);
  }
  let fresh = null;
  if (step > 0) {
    fresh = await db.run('UPDATE users SET totp_last = ? WHERE id = ? AND (totp_last IS NULL OR totp_last < ?)', [step, user.id, step]);
  }
  if (!fresh || fresh.changes !== 1) {
    res.status(401).json({ error: 'That code is wrong or was already used. Wait for the next code from your app.' });
    return;
  }

  await tools.clearTries(key);
  const remember = req.session.remember;
  req.session = { email: user.email, key: tools.sessionKey(user) };
  if (remember) {
    req.sessionOptions.maxAge = 30 * 24 * 60 * 60 * 1000;
  }
  res.json(await userInfo(user));
});

router.post('/password/forgot', async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const key = 'forgot:' + email;
  if (!(await tools.tooManyTries(key))) {
    const user = await db.get('SELECT * FROM users WHERE email = ? AND removed = 0', [email]);
    if (user) {
      try {
        const token = await tools.makeToken(user.id, 'reset', 1);
        await tools.sendEmail(user.email, 'Reset your Finpulse password',
          'Hi ' + user.name + ',\n\nSomeone asked to reset your Finpulse password. If it was you, set a new one here within 1 hour:\n' +
          tools.siteAddress(req) + '/set-password?token=' + token + '\n\nIf it was not you, ignore this email.\n\nFinpulse');
      } catch (error) {
        console.error('Could not send the reset email: ' + error.message);
      }
    }
  }
  res.json({ ok: true });
});

router.get('/password/token', async function (req, res) {
  const saved = await tools.findToken(req.query.token);
  if (!saved) {
    res.status(404).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    return;
  }
  const user = await db.get('SELECT name, email, company_id FROM users WHERE id = ?', [saved.user_id]);
  res.json({ name: user.name, email: user.email, kind: saved.kind, company: await companyNameOf(user.company_id) });
});

router.post('/password/set', async function (req, res) {
  const saved = await tools.findToken(req.body.token);
  const password = clean(req.body.password);
  if (!saved) {
    res.status(404).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    return;
  }
  const owner = await db.get('SELECT name, email, company_id FROM users WHERE id = ?', [saved.user_id]);
  const linkProblem = passwordRules.problem(password, { name: owner.name, email: owner.email, company: await companyNameOf(owner.company_id) });
  if (linkProblem) {
    res.status(400).json({ error: linkProblem });
    return;
  }
  const usedNow = await db.run('UPDATE tokens SET used = 1 WHERE id = ? AND used = 0', [saved.id]);
  if (usedNow.changes !== 1) {
    res.status(404).json({ error: 'This link has expired or was already used. Ask for a new one.' });
    return;
  }
  const hash = bcrypt.hashSync(password, 10);
  await db.run('UPDATE users SET password_hash = ?, invited = 0 WHERE id = ?', [hash, saved.user_id]);
  const user = await db.get('SELECT * FROM users WHERE id = ?', [saved.user_id]);
  await tools.clearTries(user.email);
  if (saved.kind === 'invite') {
    await tools.logActivity(user, user.name + ' accepted their invite');
  } else {
    await tools.logActivity(user, user.name + ' reset their password by email');
  }
  res.json({ ok: true, email: user.email });
});

router.post('/me/twostep/start', signedIn, async function (req, res) {
  if (req.user.totp_on === 1) {
    res.status(400).json({ error: 'Two-step sign-in is already on. Turn it off first to set up a new phone.' });
    return;
  }
  const secret = tools.newSecret();
  await db.run('UPDATE users SET totp_secret = ?, totp_on = 0 WHERE id = ?', [secret, req.user.id]);
  const label = encodeURIComponent('Finpulse:' + req.user.email);
  res.json({
    secret: secret,
    link: 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=Finpulse'
  });
});

router.post('/me/twostep/on', signedIn, async function (req, res) {
  const step = tools.codeStep(req.user.totp_secret, req.body.code);
  if (step === 0) {
    res.status(400).json({ error: 'That code is wrong. Type the 6 digits your app shows now.' });
    return;
  }
  await db.run('UPDATE users SET totp_on = 1, totp_last = ? WHERE id = ?', [step, req.user.id]);
  await tools.logActivity(req.user, req.user.name + ' turned on two-step sign-in');
  res.json({ ok: true });
});

router.post('/me/twostep/off', signedIn, async function (req, res) {
  if (!bcrypt.compareSync(clean(req.body.password), req.user.password_hash)) {
    res.status(400).json({ error: 'Your password is wrong.' });
    return;
  }
  await db.run('UPDATE users SET totp_on = 0, totp_secret = NULL WHERE id = ?', [req.user.id]);
  await tools.logActivity(req.user, req.user.name + ' turned off two-step sign-in');
  res.json({ ok: true });
});

router.post('/signout', async function (req, res) {
  req.session = null;
  res.json({ ok: true });
});

router.get('/session', async function (req, res) {
  if (!req.session.email) {
    res.json({ signedIn: false });
    return;
  }
  const user = await db.get('SELECT * FROM users WHERE email = ?', [req.session.email]);
  if (!user || user.removed === 1 || req.session.key !== tools.sessionKey(user)) {
    res.json({ signedIn: false });
    return;
  }
  res.json({ signedIn: true, user: await userInfo(user) });
});

router.get('/me', signedIn, async function (req, res) {
  res.json(await userInfo(req.user));
});

router.get('/team', signedIn, adminOnly, async function (req, res) {
  const people = await db.all(`
    SELECT users.*, companies.name AS company_name, managers.name AS manager_name, managers.email AS manager_email
    FROM users
    JOIN companies ON companies.id = users.company_id
    LEFT JOIN users AS managers ON managers.id = users.manager_id
    WHERE users.company_id = ? AND users.removed = 0
    ORDER BY users.id
  `, [req.user.company_id]);
  const team = [];
  for (let i = 0; i < people.length; i++) {
    const person = people[i];
    team.push({
      name: person.name,
      email: person.email,
      role: person.role,
      title: person.title,
      isAdmin: person.is_admin === 1,
      company: person.company_name,
      managerEmail: person.manager_email || '',
      managerName: person.manager_name || '',
      twoStep: person.totp_on === 1,
      invited: person.invited === 1,
      budget: person.team_budget
    });
  }
  res.json(team);
});

router.post('/team/people', signedIn, adminOnly, async function (req, res) {
  const name = clean(req.body.name);
  const email = clean(req.body.email).toLowerCase();
  const role = clean(req.body.role);
  const password = clean(req.body.password);
  let title = clean(req.body.title);

  if (title === '' && ROLES.includes(role)) {
    title = titleFor(role);
  }

  if (name === '' || name.length > 100 || title.length > 100) {
    res.status(400).json({ error: 'Enter their name, up to 100 characters.' });
    return;
  }
  if (!isEmail(email)) {
    res.status(400).json({ error: 'Enter a valid work email.' });
    return;
  }
  if (!ROLES.includes(role)) {
    res.status(400).json({ error: 'Pick a role.' });
    return;
  }
  if (password !== '') {
    const newPersonProblem = passwordRules.problem(password, { name: name, email: email, company: await companyNameOf(req.user.company_id) });
    if (newPersonProblem) {
      res.status(400).json({ error: newPersonProblem + ' Or leave it empty to send an invite.' });
      return;
    }
  }
  const existing = await db.get('SELECT removed FROM users WHERE email = ?', [email]);
  if (existing && existing.removed === 1) {
    res.status(409).json({ error: 'This email belongs to someone who was removed. Use a different email.' });
    return;
  }
  if (existing) {
    res.status(409).json({ error: 'This email already has a Finpulse account.' });
    return;
  }

  let hash = bcrypt.hashSync(password, 10);
  if (password === '') {
    hash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10);
  }
  let isAdmin = 0;
  if (role === 'admin') {
    isAdmin = 1;
  }
  let added;
  try {
    added = await db.run(`
      INSERT INTO users (company_id, name, email, password_hash, role, is_admin, title)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [req.user.company_id, name, email, hash, role, isAdmin, title]);
  } catch (error) {
    res.status(409).json({ error: 'This email already has a Finpulse account.' });
    return;
  }

  if (password !== '') {
    await tools.logActivity(req.user, req.user.name + ' added ' + name + ' as ' + title);
    res.status(201).json({ ok: true });
    return;
  }

  await db.run('UPDATE users SET invited = 1 WHERE id = ?', [added.lastInsertRowid]);
  let invite;
  try {
    invite = await sendInvite(req, { id: added.lastInsertRowid, name: name, email: email });
  } catch (error) {
    console.error('Could not create the invite: ' + error.message);
    res.status(201).json({ ok: true, inviteFailed: true, error: name + ' was added, but the invite could not be made. Use Resend invite on their row.' });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' invited ' + name + ' as ' + title);
  res.status(201).json({ ok: true, inviteLink: invite.link, emailed: invite.emailed, emailReady: tools.emailReady() });
});

async function sendInvite(req, person) {
  const token = await tools.makeToken(person.id, 'invite', 7 * 24);
  const link = tools.siteAddress(req) + '/set-password?token=' + token;
  const emailed = await tools.sendEmail(person.email, req.user.name + ' invited you to Finpulse',
    'Hi ' + person.name + ',\n\n' + req.user.name + ' added you to Finpulse, where your team submits and approves expenses.\n' +
    'Set your password here within 7 days:\n' + link + '\n\nFinpulse');
  return { link: link, emailed: emailed };
}

async function stillAdmin(tx, user) {
  const fresh = await tx.get('SELECT is_admin, removed FROM users WHERE id = ?', [user.id]);
  return Boolean(fresh) && Number(fresh.is_admin) === 1 && Number(fresh.removed) === 0;
}

async function findMember(req, email) {
  return db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ? AND removed = 0
  `, [email, req.user.company_id]);
}

router.post('/team/invite', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const person = await findMember(req, email);
  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.invited !== 1) {
    res.status(400).json({ error: person.name + ' has already set their password.' });
    return;
  }
  if (await tools.tooManyTries('invite:' + email)) {
    res.status(429).json({ error: 'Too many invites sent. Wait 5 minutes and try again.' });
    return;
  }
  let invite;
  try {
    invite = await sendInvite(req, person);
  } catch (error) {
    console.error('Could not resend the invite: ' + error.message);
    res.status(502).json({ error: 'The invite could not be made. Try again in a few minutes.' });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' sent a new invite to ' + person.name);
  res.json({ ok: true, inviteLink: invite.link, emailed: invite.emailed, emailReady: tools.emailReady() });
});

router.post('/team/remove', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const person = await findMember(req, email);
  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'You cannot remove yourself. Ask another admin to do it.' });
    return;
  }

  const done = await db.inTransaction(req.user.company_id, async function (tx) {
    if (!(await stillAdmin(tx, req.user))) {
      return false;
    }
    const changed = await tx.run(`
      UPDATE users
      SET removed = 1, is_admin = 0, invited = 0, manager_id = NULL, delegate_id = NULL, team_budget = NULL, totp_on = 0, totp_secret = NULL
      WHERE id = ? AND removed = 0
    `, [person.id]);
    if (changed.changes !== 1) {
      return false;
    }
    await tx.run('UPDATE users SET manager_id = NULL WHERE manager_id = ?', [person.id]);
    await tx.run('UPDATE users SET delegate_id = NULL WHERE delegate_id = ?', [person.id]);
    await tx.run('UPDATE tokens SET used = 1 WHERE user_id = ?', [person.id]);
    return true;
  });
  if (!done) {
    res.status(409).json({ error: 'This could not be done. Refresh the page and try again.' });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' removed ' + person.name + ' from the company');
  res.json({ ok: true });
});

router.post('/team/password', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const password = clean(req.body.password);

  const person = await db.get(`
    SELECT id, name FROM users
    WHERE email = ? AND company_id = ? AND removed = 0
  `, [email, req.user.company_id]);

  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'Use Change password for your own account.' });
    return;
  }
  const resetProblem = passwordRules.problem(password, { name: person.name, email: email, company: await companyNameOf(req.user.company_id) });
  if (resetProblem) {
    res.status(400).json({ error: resetProblem });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  await db.run('UPDATE users SET password_hash = ?, invited = 0, totp_on = 0, totp_secret = NULL WHERE id = ?', [hash, person.id]);
  await db.run("UPDATE tokens SET used = 1 WHERE user_id = ? AND kind = 'reset'", [person.id]);
  await tools.clearTries(email);
  await tools.logActivity(req.user, req.user.name + ' reset the password of ' + person.name);
  res.json({ ok: true });
});

router.post('/me/password', signedIn, async function (req, res) {
  const currentPassword = clean(req.body.currentPassword);
  const newPassword = clean(req.body.newPassword);

  if (!bcrypt.compareSync(currentPassword, req.user.password_hash)) {
    res.status(400).json({ error: 'Your current password is wrong.' });
    return;
  }
  const changeProblem = passwordRules.problem(newPassword, { name: req.user.name, email: req.user.email, company: await companyNameOf(req.user.company_id) });
  if (changeProblem) {
    res.status(400).json({ error: changeProblem });
    return;
  }
  if (bcrypt.compareSync(newPassword, req.user.password_hash)) {
    res.status(400).json({ error: 'Pick a password you have not used here before.' });
    return;
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  await db.run("UPDATE tokens SET used = 1 WHERE user_id = ? AND kind = 'reset'", [req.user.id]);
  req.session.key = tools.sessionKey({ password_hash: hash });
  await tools.logActivity(req.user, req.user.name + ' changed their password');
  res.json({ ok: true });
});

router.post('/team/role', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const role = clean(req.body.role);

  const person = await db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ? AND removed = 0
  `, [email, req.user.company_id]);

  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'You cannot change your own role.' });
    return;
  }
  if (!ROLES.includes(role)) {
    res.status(400).json({ error: 'Pick a role.' });
    return;
  }

  let title = person.title;
  if (DEFAULT_TITLES.includes(title)) {
    title = titleFor(role);
  }
  let isAdmin = person.is_admin;
  if (role === 'admin') {
    isAdmin = 1;
  }

  await db.run(`
    UPDATE users
    SET role = ?, title = ?, is_admin = ?
    WHERE id = ?
  `, [role, title, isAdmin, person.id]);

  if (role !== 'manager') {
    await db.run('UPDATE users SET manager_id = NULL WHERE manager_id = ?', [person.id]);
    await db.run('UPDATE users SET delegate_id = NULL WHERE delegate_id = ? OR id = ?', [person.id, person.id]);
  }
  if (role !== 'employee') {
    await db.run('UPDATE users SET manager_id = NULL WHERE id = ?', [person.id]);
  }
  await tools.logActivity(req.user, req.user.name + ' made ' + person.name + ' ' + title);
  res.json({ ok: true });
});

router.post('/team/admin', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  if (typeof req.body.admin !== 'boolean') {
    res.status(400).json({ error: 'Say whether they should be an admin.' });
    return;
  }
  const makeAdmin = req.body.admin;
  const person = await findMember(req, email);
  if (!person) {
    res.status(404).json({ error: 'This person is not in your company.' });
    return;
  }
  if (person.id === req.user.id) {
    res.status(400).json({ error: 'Ask another admin to change your admin rights.' });
    return;
  }

  if (makeAdmin) {
    await db.run('UPDATE users SET is_admin = 1 WHERE id = ? AND removed = 0', [person.id]);
    await tools.logActivity(req.user, req.user.name + ' made ' + person.name + ' a company admin');
    res.json({ ok: true });
    return;
  }

  let role = person.role;
  let title = person.title;
  if (role === 'admin') {
    role = 'employee';
    if (DEFAULT_TITLES.includes(title)) {
      title = titleFor(role);
    }
  }
  const done = await db.inTransaction(req.user.company_id, async function (tx) {
    if (!(await stillAdmin(tx, req.user))) {
      return false;
    }
    await tx.run('UPDATE users SET is_admin = 0, role = ?, title = ? WHERE id = ?', [role, title, person.id]);
    return true;
  });
  if (!done) {
    res.status(409).json({ error: 'This could not be done. Refresh the page and try again.' });
    return;
  }
  await tools.logActivity(req.user, req.user.name + ' took away the admin rights of ' + person.name);
  res.json({ ok: true });
});

router.post('/team/manager', signedIn, adminOnly, async function (req, res) {
  const email = clean(req.body.email).toLowerCase();
  const managerEmail = clean(req.body.managerEmail).toLowerCase();

  const person = await db.get(`
    SELECT * FROM users
    WHERE email = ? AND company_id = ? AND removed = 0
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
      WHERE email = ? AND company_id = ? AND removed = 0
    `, [managerEmail, req.user.company_id]);
    if (!manager || manager.role !== 'manager') {
      res.status(400).json({ error: 'Pick a manager from your company.' });
      return;
    }
    managerId = manager.id;
  }

  await db.run('UPDATE users SET manager_id = ? WHERE id = ?', [managerId, person.id]);
  if (managerEmail === '') {
    await tools.logActivity(req.user, req.user.name + ' removed the manager of ' + person.name);
  } else {
    const manager = await db.get('SELECT name FROM users WHERE id = ?', [managerId]);
    await tools.logActivity(req.user, req.user.name + ' set ' + manager.name + ' as the manager of ' + person.name);
  }
  res.json({ ok: true });
});

module.exports = {
  router: router,
  signedIn: signedIn,
  adminOnly: adminOnly
};
