function setupItem(done, text, note) {
  const item = document.createElement('li');
  if (done) {
    item.className = 'done-step';
  }
  const tick = document.createElement('span');
  tick.className = 'setup-tick';
  if (done) {
    tick.textContent = '✓';
  }
  const box = document.createElement('div');
  const main = document.createElement('p');
  main.className = 'setup-text';
  main.textContent = text;
  box.appendChild(main);
  if (!done && note) {
    const small = document.createElement('p');
    small.className = 'claim-meta';
    small.textContent = note;
    box.appendChild(small);
  }
  item.appendChild(tick);
  item.appendChild(box);
  if (!done) {
    const link = document.createElement('a');
    link.className = 'link';
    link.href = 'team.html';
    link.textContent = 'Go to Team';
    item.appendChild(link);
  }
  return item;
}

function invitedNote(invited) {
  if (invited === 1) {
    return '1 person has not set a password yet. You can resend the invite.';
  }
  if (invited > 1) {
    return invited + ' people have not set a password yet. You can resend their invites.';
  }
  return 'Add people to your company first.';
}

function showSetup(team) {
  let finance = 0;
  let managers = 0;
  let employees = 0;
  let withoutManager = 0;
  let budgets = 0;
  let invited = 0;
  for (let i = 0; i < team.length; i++) {
    const person = team[i];
    if (person.role === 'finance') {
      finance = finance + 1;
    }
    if (person.role === 'manager') {
      managers = managers + 1;
      if (person.budget) {
        budgets = budgets + 1;
      }
    }
    if (person.role === 'employee') {
      employees = employees + 1;
      if (!person.managerEmail) {
        withoutManager = withoutManager + 1;
      }
    }
    if (person.invited) {
      invited = invited + 1;
    }
  }

  const smallTeam = typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'finance' && managers === 0;
  let steps = [
    [finance > 0, 'Add your finance manager', 'Finance gives the final approval and marks claims as paid. Until then, a manager approval is final and nobody can mark claims paid.'],
    [managers > 0, 'Add your managers', 'Managers give the first approval for their team.'],
    [employees > 0 && withoutManager === 0, 'Add your employees and pick who they report to', employees === 0 ? 'Nobody can send claims yet.' : plural(withoutManager, 'employee') + ' without a manager. Their claims go to every manager.'],
    [budgets > 0, 'Set a monthly budget for each team', 'Optional. Managers and finance see how much of the budget is used.'],
    [team.length > 1 && invited === 0, 'Everyone has accepted their invite', invitedNote(invited)]
  ];

  if (smallTeam) {
    steps = [
      [true, 'You approve and pay claims', 'Claims from your team come straight to you, and you mark them as paid. Add a manager only if someone else should check claims first.'],
      [employees > 0, 'Add your team', employees === 0 ? 'Nobody can send claims yet.' : plural(employees, 'teammate') + ' can send claims to you.'],
      [team.length > 1 && invited === 0, 'Everyone has accepted their invite', invitedNote(invited)]
    ];
  }

  const list = document.getElementById('setupList');
  list.innerHTML = '';
  let doneCount = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i][0]) {
      doneCount = doneCount + 1;
    }
    list.appendChild(setupItem(steps[i][0], steps[i][1], steps[i][2]));
  }

  document.getElementById('setupCard').hidden = false;
  if (doneCount === steps.length) {
    document.getElementById('setupHeading').textContent = 'Your company is set up';
    document.getElementById('setupNote').textContent = 'Everything on the list is done.';
    list.hidden = true;
  } else {
    document.getElementById('setupNote').textContent = doneCount + ' of ' + steps.length + ' done.';
  }
}

function daysSince(when) {
  if (!when) {
    return 0;
  }
  const start = new Date(when.replace(' ', 'T') + 'Z');
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
}

function waitingOn(claim) {
  if (claim.status === 'pending' && claim.managerName) {
    return 'With ' + claim.managerName;
  }
  if (claim.status === 'pending') {
    return 'With any manager';
  }
  if (claim.status === 'manager_approved') {
    return 'With finance';
  }
  return 'Waiting to be paid';
}

function waitingItem(claim) {
  const item = document.createElement('li');
  item.dataset.liveKey = 'wait-' + claim.id + '-' + claim.status;
  const top = document.createElement('div');
  top.className = 'claim-top';
  const title = document.createElement('span');
  title.className = 'claim-title';
  title.textContent = claim.title;
  const amount = document.createElement('span');
  amount.className = 'claim-amount';
  amount.textContent = money(claim.amount);
  top.appendChild(title);
  top.appendChild(amount);

  const meta = document.createElement('p');
  meta.className = 'claim-meta';
  const days = daysSince(claim.submittedAt);
  let age = 'sent today';
  if (days > 0) {
    age = 'waiting ' + plural(days, 'day');
  }
  meta.textContent = claim.code + ' · ' + claim.person + ' · ' + age;

  const who = document.createElement('p');
  who.className = 'claim-meta';
  who.textContent = waitingOn(claim);

  item.appendChild(top);
  item.appendChild(meta);
  item.appendChild(who);
  item.appendChild(claimBadge(claim));
  return item;
}

function isOpen(claim) {
  if (claim.status === 'pending' || claim.status === 'manager_approved') {
    return true;
  }
  return claim.status === 'approved' && !claim.paidAt;
}

function showClaims(claims) {
  const month = today().slice(0, 7);
  const totals = { pending: 0, manager_approved: 0, unpaid: 0, paid: 0 };
  const counts = { pending: 0, manager_approved: 0, unpaid: 0, paid: 0 };
  const open = [];

  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    let key = '';
    if (claim.status === 'pending' || claim.status === 'manager_approved') {
      key = claim.status;
    } else if (claim.status === 'approved' && !claim.paidAt) {
      key = 'unpaid';
    } else if (claim.status === 'approved' && claim.paidAt.startsWith(month)) {
      key = 'paid';
    }
    if (key) {
      totals[key] = totals[key] + claim.amount;
      counts[key] = counts[key] + 1;
    }
    if (isOpen(claim)) {
      open.push(claim);
    }
  }

  document.getElementById('managerTotal').textContent = money(totals.pending);
  document.getElementById('managerCount').textContent = plural(counts.pending, 'claim') + ' waiting';
  document.getElementById('financeTotal').textContent = money(totals.manager_approved);
  document.getElementById('financeCount').textContent = plural(counts.manager_approved, 'claim') + ' waiting';
  document.getElementById('unpaidTotal').textContent = money(totals.unpaid);
  document.getElementById('unpaidCount').textContent = plural(counts.unpaid, 'claim') + ' to pay';
  document.getElementById('paidTotal').textContent = money(totals.paid);
  document.getElementById('paidCount').textContent = plural(counts.paid, 'claim') + ' paid';

  open.sort(function (a, b) {
    if (a.submittedAt < b.submittedAt) {
      return -1;
    }
    if (a.submittedAt > b.submittedAt) {
      return 1;
    }
    return a.id - b.id;
  });
  const list = document.getElementById('waitingList');
  list.innerHTML = '';
  for (let i = 0; i < open.length && i < 6; i++) {
    list.appendChild(waitingItem(open[i]));
  }
  if (open.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Nothing is waiting. Every claim has been decided and paid.';
    list.appendChild(empty);
  }
}

function showAdminBudgets(data) {
  const list = document.getElementById('budgetList');
  list.innerHTML = '';
  for (let i = 0; i < data.teams.length; i++) {
    const team = data.teams[i];
    const item = document.createElement('li');
    const top = document.createElement('div');
    top.className = 'claim-top';
    const name = document.createElement('span');
    name.className = 'claim-title';
    name.textContent = team.manager + "'s team";
    const amount = document.createElement('span');
    amount.className = 'claim-meta';
    if (team.budget) {
      amount.textContent = money(team.spent) + ' of ' + money(team.budget);
    } else {
      amount.textContent = money(team.spent) + ' · no budget set';
    }
    top.appendChild(name);
    top.appendChild(amount);
    item.appendChild(top);
    if (team.budget) {
      const bar = document.createElement('div');
      bar.className = 'budget-bar';
      const fill = document.createElement('span');
      const share = Math.min(100, Math.round(team.spent / team.budget * 100));
      fill.style.width = share + '%';
      if (team.spent > team.budget) {
        bar.className = 'budget-bar over';
      } else if (share >= 80) {
        bar.className = 'budget-bar near';
      }
      bar.appendChild(fill);
      item.appendChild(bar);
    }
    list.appendChild(item);
  }
  if (data.teams.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'No managers yet. Add one on the Team page.';
    list.appendChild(empty);
  }
}

function showAdminActivity(rows) {
  const list = document.getElementById('activityList');
  list.innerHTML = '';
  for (let i = 0; i < rows.length && i < 8; i++) {
    const item = document.createElement('li');
    item.dataset.liveKey = 'act-' + rows[i].when + '-' + rows[i].what;
    const text = document.createElement('p');
    text.className = 'activity-what';
    text.textContent = rows[i].what;
    const when = document.createElement('p');
    when.className = 'claim-meta';
    when.textContent = whenText(rows[i].when);
    item.appendChild(text);
    item.appendChild(when);
    list.appendChild(item);
  }
  if (rows.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Nothing has changed yet.';
    list.appendChild(empty);
  }
}

async function startAdmin(me) {
  document.getElementById('greeting').textContent = 'Hi, ' + me.name.split(' ')[0];
  document.getElementById('companyName').textContent = me.company;
  onLiveChange(function () {
    return startAdmin(me);
  });
  try {
    const team = await getData('/team');
    showSetup(team);
    showPlan();
    showClaims(await getData('/review/claims'));
    showAdminBudgets(await getData('/review/budgets'));
    showAdminActivity(await getData('/company/activity'));
  } catch (error) {
    loadFailed(error);
  }
}
