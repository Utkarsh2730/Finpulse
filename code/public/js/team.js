let teamPeople = [];

function roleName(person) {
  if (person.role === 'admin') {
    return 'Admin';
  }
  if (person.role === 'manager') {
    return 'Manager';
  }
  if (person.role === 'finance') {
    return 'Finance';
  }
  return 'Employee';
}

function personItem(person) {
  const item = document.createElement('li');
  item.dataset.liveKey = 'person-' + person.email;

  const left = document.createElement('div');
  const name = document.createElement('p');
  name.className = 'person-name';
  name.textContent = person.name;
  const meta = document.createElement('p');
  meta.className = 'person-meta';
  meta.textContent = person.email + ' · ' + person.title;
  left.appendChild(name);
  left.appendChild(meta);
  if (person.twoStep) {
    const chip = document.createElement('span');
    chip.className = 'flag green';
    chip.textContent = 'Two-step sign-in on';
    left.appendChild(chip);
  }
  if (person.invited) {
    const chip = document.createElement('span');
    chip.className = 'flag amber';
    chip.textContent = 'Invite not accepted yet';
    left.appendChild(chip);
  }
  if (person.role === 'employee') {
    left.appendChild(managerPick(person));
  }

  const right = document.createElement('div');
  right.className = 'person-right';
  const isMe = person.email === currentUser.email;
  if (person.isAdmin && person.role !== 'admin') {
    const adminChip = document.createElement('span');
    adminChip.className = 'role admin';
    adminChip.textContent = 'Admin';
    right.appendChild(adminChip);
  }
  let role;
  if (isMe) {
    role = document.createElement('span');
    role.className = 'role';
    if (person.role === 'admin') {
      role.className = 'role admin';
    }
    role.textContent = roleName(person);
  } else {
    role = roleSelect(person);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  if (person.email === currentUser.email) {
    button.textContent = 'Change password';
    button.addEventListener('click', openPasswordCard);
  } else if (person.invited) {
    button.textContent = 'Resend invite';
    button.addEventListener('click', function () {
      resendInvite(person, button);
    });
  } else {
    button.textContent = 'Reset password';
    button.addEventListener('click', function () {
      resetPassword(person);
    });
  }

  right.appendChild(role);
  if (isMe) {
    right.appendChild(button);
  } else {
    const adminButton = document.createElement('button');
    adminButton.type = 'button';
    adminButton.className = 'btn';
    if (person.isAdmin) {
      adminButton.textContent = 'Remove admin';
    } else {
      adminButton.textContent = 'Make admin';
    }
    adminButton.setAttribute('aria-label', adminButton.textContent + ': ' + person.name);
    adminButton.addEventListener('click', function () {
      changeAdmin(person, adminButton);
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn reject';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove ' + person.name);
    remove.addEventListener('click', function () {
      removePerson(person);
    });

    right.appendChild(actionMenu(person, [button, adminButton, remove]));
  }
  item.appendChild(left);
  item.appendChild(right);
  return item;
}

function actionMenu(person, buttons) {
  const menu = document.createElement('details');
  menu.className = 'person-menu';
  const summary = document.createElement('summary');
  summary.className = 'btn';
  summary.setAttribute('aria-label', 'More actions for ' + person.name);
  summary.textContent = '⋯';
  menu.appendChild(summary);
  const list = document.createElement('div');
  list.className = 'menu-list';
  for (let i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener('click', function () {
      menu.open = false;
    });
    list.appendChild(buttons[i]);
  }
  menu.appendChild(list);
  menu.addEventListener('toggle', function () {
    if (!menu.open) {
      return;
    }
    const others = document.querySelectorAll('.person-menu[open]');
    for (let i = 0; i < others.length; i++) {
      if (others[i] !== menu) {
        others[i].open = false;
      }
    }
  });
  return menu;
}

function closeMenus(event) {
  const open = document.querySelectorAll('.person-menu[open]');
  for (let i = 0; i < open.length; i++) {
    if (!open[i].contains(event.target)) {
      open[i].open = false;
    }
  }
}

document.addEventListener('click', closeMenus);

function roleSelect(person) {
  const select = document.createElement('select');
  select.className = 'role-select';
  select.setAttribute('aria-label', 'Role of ' + person.name);

  const roles = ['employee', 'manager', 'finance', 'admin'];
  const names = ['Employee', 'Manager', 'Finance manager', 'Admin'];
  for (let i = 0; i < roles.length; i++) {
    const option = document.createElement('option');
    option.value = roles[i];
    option.textContent = names[i];
    select.appendChild(option);
  }
  select.value = person.role;

  select.addEventListener('change', function () {
    changeRole(person, select);
  });
  return select;
}

function managerPick(person) {
  const box = document.createElement('label');
  box.className = 'manager-pick';
  box.textContent = 'Reports to ';

  const select = document.createElement('select');
  select.className = 'role-select';
  select.setAttribute('aria-label', 'Manager of ' + person.name);

  const nobody = document.createElement('option');
  nobody.value = '';
  nobody.textContent = 'No manager yet';
  select.appendChild(nobody);

  for (let i = 0; i < teamPeople.length; i++) {
    if (teamPeople[i].role === 'manager') {
      const option = document.createElement('option');
      option.value = teamPeople[i].email;
      option.textContent = teamPeople[i].name;
      select.appendChild(option);
    }
  }
  select.value = person.managerEmail;

  select.addEventListener('change', function () {
    changeManager(person, select);
  });
  box.appendChild(select);
  return box;
}

async function changeManager(person, select) {
  try {
    await sendData('/team/manager', {
      email: person.email,
      managerEmail: select.value
    });
    showTeam();
    showToast('Saved. ' + person.name + ' now reports to ' + select.options[select.selectedIndex].textContent + '.');
  } catch (error) {
    window.alert(error.message);
    select.value = person.managerEmail;
  }
}

async function changeRole(person, select) {
  const newName = select.options[select.selectedIndex].textContent;
  let message = 'Make ' + person.name + ' a ' + newName + '? They will see the ' + newName + ' portal the next time a page loads.';
  if (person.role === 'manager') {
    message = message + ' Their team will have no manager until you pick a new one.';
  }
  if (select.value === 'admin') {
    message = 'Make ' + person.name + ' an Admin? They will see every claim and manage the team, but will not approve claims or send their own.';
  }
  const sure = window.confirm(message);
  if (!sure) {
    select.value = person.role;
    return;
  }

  try {
    await sendData('/team/role', {
      email: person.email,
      role: select.value
    });
    showTeam();
    showToast(person.name + ' is now ' + newName + '.');
  } catch (error) {
    window.alert(error.message);
    select.value = person.role;
  }
}

async function changeAdmin(person, button) {
  let message = 'Make ' + person.name + ' a company admin? They will be able to add and remove people, change roles and see every claim.';
  if (person.isAdmin) {
    message = 'Take away the admin rights of ' + person.name + '? They will no longer manage the team.';
    if (person.role === 'admin') {
      message = message + ' Admin is their only role, so they will become an Employee.';
    }
  }
  if (!window.confirm(message)) {
    return;
  }
  button.disabled = true;
  try {
    await sendData('/team/admin', { email: person.email, admin: !person.isAdmin });
    showTeam();
    if (person.isAdmin) {
      showToast(person.name + ' is no longer an admin.');
    } else {
      showToast(person.name + ' is now an admin.');
    }
    showActivity();
  } catch (error) {
    window.alert(error.message);
    button.disabled = false;
  }
}

async function showTeam() {
  try {
    teamPeople = await getData('/team');
  } catch (error) {
    loadFailed(error);
    return;
  }
  const list = document.getElementById('team');
  list.innerHTML = '';

  for (let i = 0; i < teamPeople.length; i++) {
    list.appendChild(personItem(teamPeople[i]));
  }
}

function showDetails(intro, name, email, password) {
  const text = 'Hi ' + name + ', here are your Finpulse sign-in details.\n' +
    'Sign in at: ' + window.location.origin + '/sign-in\n' +
    'Email: ' + email + '\n' +
    'Password: ' + password;

  document.getElementById('detailsIntro').textContent = intro;
  document.getElementById('detailsText').textContent = text;
  document.getElementById('detailsNote').textContent = 'Finpulse cannot show this password again. Copy it now and send it to them.';
  document.getElementById('copyDetails').textContent = 'Copy details';
  document.getElementById('details').hidden = false;
  document.getElementById('details').scrollIntoView({
    behavior: 'smooth',
    block: 'center'
  });
}

async function copyDetails() {
  const text = document.getElementById('detailsText').textContent;
  await navigator.clipboard.writeText(text);
  document.getElementById('copyDetails').textContent = 'Copied';
}

function inviteText(name, result) {
  if (result.emailed) {
    return name + ' is invited. Finpulse emailed them this link. You can also send it yourself.';
  }
  if (result.emailReady) {
    return 'The email to ' + name + ' could not be sent just now. Copy the link below and send it to them yourself, or try Resend invite later.';
  }
  return 'Not emailed. Email sending is not set up yet, so ' + name + ' did not get this invite. Copy the link below and send it to them yourself, for example on WhatsApp.';
}

function showInvite(name, link, result) {
  const intro = document.getElementById('detailsIntro');
  intro.textContent = inviteText(name, result);
  intro.classList.toggle('warn', !result.emailed);
  document.getElementById('detailsText').textContent = link;
  document.getElementById('detailsNote').textContent = 'The link works once and expires in 7 days.';
  document.getElementById('copyDetails').textContent = 'Copy link';
  document.getElementById('details').hidden = false;
  document.getElementById('details').scrollIntoView({
    behavior: 'smooth',
    block: 'center'
  });
}

async function resendInvite(person, button) {
  button.disabled = true;
  try {
    const result = await sendData('/team/invite', { email: person.email });
    showInvite(person.name, result.inviteLink, result);
    if (result.emailed) {
      showToast('A new invite is on its way to ' + person.name + '.');
      document.getElementById('detailsIntro').textContent = 'A new invite is on its way to ' + person.name + '. Their old link no longer works. You can also send this one yourself.';
    } else {
      showToast('New link made. It was not emailed, so send it yourself.');
    }
    showActivity();
    showEmails();
  } catch (error) {
    window.alert(error.message);
  }
  button.disabled = false;
}

async function removePerson(person) {
  let message = 'Remove ' + person.name + ' from the company?\n\nThey will be signed out and cannot sign in again. Their past claims stay on record, and any claim still waiting will still be reviewed.';
  if (person.role === 'manager') {
    message = message + '\n\nThe people who report to them will have no manager until you pick a new one.';
  }
  if (!window.confirm(message)) {
    return;
  }
  try {
    await sendData('/team/remove', { email: person.email });
    showTeam();
    showToast(person.name + ' was removed.');
    showActivity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function resetPassword(person) {
  let question = 'Type a new password for ' + person.name + ' (at least 8 characters, not a common or easy to guess one).';
  if (person.twoStep) {
    question = question + ' This also turns off their two-step sign-in.';
  }
  const password = window.prompt(question);
  if (password === null) {
    return;
  }

  try {
    await sendData('/team/password', {
      email: person.email,
      password: password
    });
    showDetails('Password reset for ' + person.name + '. Send them these details.', person.name, person.email, password);
    showToast('Password reset for ' + person.name + '.');
    showTeam();
    showActivity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function addPerson(event) {
  event.preventDefault();
  const errorBox = document.getElementById('personError');
  errorBox.textContent = '';

  const name = document.getElementById('personName').value;
  const email = document.getElementById('personEmail').value;
  const password = document.getElementById('personPassword').value;

  try {
    const result = await sendData('/team/people', {
      name: name,
      email: email,
      role: document.getElementById('personRole').value,
      title: document.getElementById('personTitle').value,
      password: password
    });
    if (result.inviteFailed) {
      errorBox.textContent = result.error;
    } else if (result.inviteLink) {
      showInvite(name, result.inviteLink, result);
    } else {
      showDetails(name + ' is added. Send them these details.', name, email.trim().toLowerCase(), password);
    }
    document.getElementById('addPerson').reset();
    showTeam();
    showActivity();
    showEmails();
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

function openPasswordCard() {
  const card = document.getElementById('passwordCard');
  card.reset();
  document.getElementById('passwordError').textContent = '';
  document.getElementById('passwordDone').hidden = true;
  card.hidden = false;
  document.getElementById('currentPassword').focus();
}

function closePasswordCard() {
  document.getElementById('passwordCard').hidden = true;
}

async function changeMyPassword(event) {
  event.preventDefault();
  const errorBox = document.getElementById('passwordError');
  errorBox.textContent = '';
  document.getElementById('passwordDone').hidden = true;

  try {
    await sendData('/me/password', {
      currentPassword: document.getElementById('currentPassword').value,
      newPassword: document.getElementById('newPassword').value
    });
    document.getElementById('passwordCard').reset();
    document.getElementById('passwordDone').hidden = false;
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

function limitInput(label, value, data) {
  const box = document.createElement('div');
  box.className = 'field';
  const id = 'rule' + document.querySelectorAll('.limit-grid .field').length;
  const labelTag = document.createElement('label');
  labelTag.htmlFor = id;
  labelTag.textContent = label;
  const input = document.createElement('input');
  input.id = id;
  input.type = 'number';
  input.min = '0';
  input.inputMode = 'decimal';
  input.placeholder = 'No limit';
  if (value) {
    input.value = value;
  }
  input.dataset.key = data;
  box.appendChild(labelTag);
  box.appendChild(input);
  return box;
}

async function showRules() {
  let settings;
  try {
    settings = await getData('/company/settings');
  } catch (error) {
    loadFailed(error);
    return;
  }
  document.getElementById('mileageRate').value = settings.mileageRate;
  const limits = document.getElementById('limitGrid');
  limits.innerHTML = '';
  for (let i = 0; i < settings.categories.length; i++) {
    const category = settings.categories[i];
    if (category === 'Mileage') {
      continue;
    }
    limits.appendChild(limitInput(category, settings.limits[category], category));
  }
  const budgets = document.getElementById('budgetGrid');
  budgets.innerHTML = '';
  for (let i = 0; i < settings.budgets.length; i++) {
    const field = limitInput(settings.budgets[i].name + "'s team", settings.budgets[i].budget, settings.budgets[i].email);
    field.querySelector('input').placeholder = 'No budget';
    budgets.appendChild(field);
  }
  if (settings.budgets.length === 0) {
    const note = document.createElement('p');
    note.className = 'claim-note';
    note.textContent = 'Make someone a manager to give their team a budget.';
    budgets.appendChild(note);
  }
}

async function saveRules(event) {
  event.preventDefault();
  const errorBox = document.getElementById('rulesError');
  const doneBox = document.getElementById('rulesDone');
  errorBox.textContent = '';
  doneBox.hidden = true;

  const limits = {};
  const limitInputs = document.querySelectorAll('#limitGrid input');
  for (let i = 0; i < limitInputs.length; i++) {
    limits[limitInputs[i].dataset.key] = limitInputs[i].value;
  }
  const budgets = [];
  const budgetInputs = document.querySelectorAll('#budgetGrid input');
  for (let i = 0; i < budgetInputs.length; i++) {
    budgets.push({ email: budgetInputs[i].dataset.key, budget: budgetInputs[i].value });
  }

  try {
    await sendData('/company/settings', {
      mileageRate: document.getElementById('mileageRate').value,
      limits: limits,
      budgets: budgets
    });
    doneBox.hidden = false;
    showToast('Rules saved.');
    showActivity();
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

function activityItem(main, small) {
  const item = document.createElement('li');
  item.dataset.liveKey = 'act-' + main + '-' + small;
  const text = document.createElement('p');
  text.className = 'activity-what';
  text.textContent = main;
  const when = document.createElement('p');
  when.className = 'claim-meta';
  when.textContent = small;
  item.appendChild(text);
  item.appendChild(when);
  return item;
}

async function showActivity() {
  const list = document.getElementById('activityList');
  let rows;
  try {
    rows = await getData('/company/activity');
  } catch (error) {
    console.error(error);
    return;
  }
  list.innerHTML = '';
  for (let i = 0; i < rows.length && i < 30; i++) {
    list.appendChild(activityItem(rows[i].what, whenText(rows[i].when)));
  }
  if (rows.length === 0) {
    list.appendChild(activityItem('Nothing has changed yet.', ''));
  }
}

async function showEmails() {
  let data;
  try {
    data = await getData('/company/emails');
  } catch (error) {
    console.error(error);
    return;
  }
  const card = document.getElementById('emailCard');
  card.hidden = data.sending || data.emails.length === 0;
  const list = document.getElementById('emailList');
  list.innerHTML = '';
  for (let i = 0; i < data.emails.length && i < 10; i++) {
    const item = activityItem(data.emails[i].subject, 'To ' + data.emails[i].to + ' · ' + whenText(data.emails[i].when));
    const more = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Read the email';
    const body = document.createElement('pre');
    body.textContent = data.emails[i].body;
    more.appendChild(summary);
    more.appendChild(body);
    item.appendChild(more);
    list.appendChild(item);
  }
}

function startTeam(me) {
  document.getElementById('signInLink').textContent = window.location.origin + '/sign-in';
  if (!me.isAdmin) {
    document.getElementById('notAdmin').hidden = false;
    return;
  }
  document.getElementById('teamTools').hidden = false;
  document.getElementById('adminTools').hidden = false;
  showTeam();
  showRules();
  showActivity();
  showEmails();
  showPlan();
  document.getElementById('rulesCard').addEventListener('submit', saveRules);
  document.getElementById('addPerson').addEventListener('submit', addPerson);
  document.getElementById('copyDetails').addEventListener('click', copyDetails);
  document.getElementById('passwordCard').addEventListener('submit', changeMyPassword);
  document.getElementById('passwordCancel').addEventListener('click', closePasswordCard);
  onLiveChange(refreshTeam);
}

async function refreshTeam() {
  const busy = document.querySelector('.person-menu[open]') || document.getElementById('team').contains(document.activeElement);
  if (!busy) {
    await showTeam();
  }
  showActivity();
  showEmails();
  showPlan();
}
