let teamClaims = [];
let chosenClaim = null;
let myQueue = 'pending';
let picked = [];
let pickedPay = [];

function showApprovalStats() {
  let waitingTotal = 0;
  let waitingCount = 0;
  let approvedTotal = 0;
  let approvedCount = 0;
  let rejectedTotal = 0;
  let rejectedCount = 0;

  for (let i = 0; i < teamClaims.length; i++) {
    const claim = teamClaims[i];
    if (claim.status === myQueue) {
      waitingTotal = waitingTotal + claim.amount;
      waitingCount = waitingCount + 1;
    }
    if (claim.status === 'approved' || (myQueue === 'pending' && claim.status === 'manager_approved')) {
      approvedTotal = approvedTotal + claim.amount;
      approvedCount = approvedCount + 1;
    }
    if (claim.status === 'rejected') {
      rejectedTotal = rejectedTotal + claim.amount;
      rejectedCount = rejectedCount + 1;
    }
  }

  document.getElementById('waitingTotal').textContent = money(waitingTotal);
  document.getElementById('waitingCount').textContent = plural(waitingCount, 'claim') + ' in the queue';
  document.getElementById('approvedTotal').textContent = money(approvedTotal);
  document.getElementById('approvedCount').textContent = plural(approvedCount, 'claim') + ' approved';
  document.getElementById('rejectedTotal').textContent = money(rejectedTotal);
  document.getElementById('rejectedCount').textContent = plural(rejectedCount, 'claim') + ' rejected';
}

function pickBox(id, list, label, onChange) {
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.className = 'pick';
  box.checked = list.includes(id);
  box.setAttribute('aria-label', label);
  box.addEventListener('click', function (event) {
    event.stopPropagation();
  });
  box.addEventListener('change', function () {
    const place = list.indexOf(id);
    if (box.checked && place === -1) {
      list.push(id);
    }
    if (!box.checked && place !== -1) {
      list.splice(place, 1);
    }
    onChange();
  });
  return box;
}

function queueItem(claim) {
  const item = document.createElement('li');
  item.className = 'queue-row';
  item.dataset.liveKey = 'queue-' + claim.id;
  item.appendChild(pickBox(claim.id, picked, 'Pick ' + claim.title, showBulkBar));

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'queue-item';
  if (chosenClaim && chosenClaim.id === claim.id) {
    button.className = 'queue-item selected';
  }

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

  const person = document.createElement('p');
  person.className = 'queue-person';
  person.textContent = claim.person;

  const meta = document.createElement('p');
  meta.className = 'claim-meta';
  meta.textContent = claim.code + ' · ' + claim.category + ' · ' + shortDate(claim.date);

  button.appendChild(top);
  button.appendChild(person);
  button.appendChild(meta);
  const flags = flagList(claim);
  if (flags.children.length > 0) {
    button.appendChild(flags);
  }
  button.addEventListener('click', function () {
    chooseClaim(claim);
  });

  item.appendChild(button);
  return item;
}

function waitingClaims() {
  const list = [];
  for (let i = teamClaims.length - 1; i >= 0; i--) {
    if (teamClaims[i].status === myQueue) {
      list.push(teamClaims[i]);
    }
  }
  return list;
}

function showQueue() {
  const list = document.getElementById('queue');
  list.innerHTML = '';
  const waiting = waitingClaims();

  const stillWaiting = [];
  for (let i = 0; i < waiting.length; i++) {
    if (picked.includes(waiting[i].id)) {
      stillWaiting.push(waiting[i].id);
    }
  }
  picked = stillWaiting;
  for (let i = 0; i < waiting.length; i++) {
    list.appendChild(queueItem(waiting[i]));
  }

  if (waiting.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'All caught up. No claims are waiting for review.';
    list.appendChild(empty);
  }
  document.getElementById('bulkBar').hidden = waiting.length < 2;
  showBulkBar();
}

function showBulkBar() {
  const button = document.getElementById('approveSelected');
  const waiting = waitingClaims();
  button.disabled = picked.length === 0;
  button.textContent = 'Approve selected';
  if (picked.length > 0) {
    button.textContent = 'Approve ' + picked.length + ' selected';
  }
  document.getElementById('selectAll').checked = waiting.length > 0 && picked.length === waiting.length;
}

function selectAll() {
  const checked = document.getElementById('selectAll').checked;
  picked = [];
  if (checked) {
    const waiting = waitingClaims();
    for (let i = 0; i < waiting.length; i++) {
      picked.push(waiting[i].id);
    }
  }
  showQueue();
}

async function approveSelected() {
  let total = 0;
  let flagged = 0;
  for (let i = 0; i < teamClaims.length; i++) {
    if (picked.includes(teamClaims[i].id)) {
      total = total + teamClaims[i].amount;
      if (teamClaims[i].duplicate || teamClaims[i].overLimit) {
        flagged = flagged + 1;
      }
    }
  }
  let message = 'Approve ' + plural(picked.length, 'claim') + ' for ' + money(total) + '?';
  if (flagged > 0) {
    message = message + '\n\n' + plural(flagged, 'claim') + ' has a flag. Check them one by one if you are not sure.';
  }
  if (!window.confirm(message)) {
    return;
  }
  document.getElementById('approveSelected').disabled = true;
  try {
    const result = await sendData('/review/bulk', { ids: picked });
    const doneBox = document.getElementById('reviewDone');
    doneBox.textContent = plural(result.approved, 'claim') + ' approved.';
    if (result.skipped > 0) {
      doneBox.textContent = doneBox.textContent + ' ' + result.skipped + ' had already been decided.';
    }
    doneBox.hidden = false;
    showToast(doneBox.textContent);
    picked = [];
    chosenClaim = null;
    document.getElementById('reviewBox').hidden = true;
    document.getElementById('reviewEmpty').hidden = false;
    await loadTeamClaims();
    loadNotifications();
  } catch (error) {
    window.alert(error.message);
    showBulkBar();
  }
}

function showReceipt(claim) {
  const box = document.getElementById('reviewReceipt');
  box.innerHTML = '';
  if (!claim.hasReceipt) {
    box.textContent = 'No receipt attached';
    return;
  }
  const link = document.createElement('a');
  link.className = 'link';
  link.href = '/api/review/claims/' + claim.id + '/receipt';
  link.target = '_blank';
  link.textContent = claim.receiptName || 'Open receipt';
  box.appendChild(link);
}

function showExtra(number, label, value) {
  document.getElementById('extraLabel' + number).hidden = !value;
  document.getElementById('extraValue' + number).hidden = !value;
  document.getElementById('extraLabel' + number).textContent = label;
  document.getElementById('extraValue' + number).textContent = value;
}

async function showHistory(claim) {
  const box = document.getElementById('reviewHistory');
  box.innerHTML = '';
  try {
    const events = await getData('/review/claims/' + claim.id + '/history');
    if (chosenClaim && chosenClaim.id === claim.id) {
      box.appendChild(historyList(events));
    }
  } catch (error) {
    box.textContent = error.message;
  }
}

function chooseClaim(claim) {
  chosenClaim = claim;
  document.getElementById('reviewEmpty').hidden = true;
  document.getElementById('reviewDone').hidden = true;
  document.getElementById('reviewBox').hidden = false;
  document.getElementById('reviewError').textContent = '';
  document.getElementById('reviewNote').value = '';

  document.getElementById('reviewCode').textContent = claim.code;
  document.getElementById('reviewTitle').textContent = claim.title;
  document.getElementById('reviewPerson').textContent = 'From ' + claim.person + ', ' + claim.personTitle;
  document.getElementById('reviewAmount').textContent = money(claim.amount);
  document.getElementById('reviewCategory').textContent = claim.category;
  document.getElementById('reviewDate').textContent = shortDate(claim.date);
  document.getElementById('reviewReason').textContent = claim.reason;
  document.getElementById('managerNote').textContent = claim.managerNote;
  document.getElementById('managerNoteBox').hidden = !(myQueue === 'manager_approved' && claim.managerNote);

  const flagBox = document.getElementById('reviewFlags');
  flagBox.innerHTML = '';
  const flags = flagList(claim);
  while (flags.firstChild) {
    flagBox.appendChild(flags.firstChild);
  }
  if (claim.duplicate) {
    const why = document.createElement('p');
    why.className = 'claim-note';
    why.textContent = claim.duplicate.reason + claim.duplicate.code + ' (' + claim.duplicate.title + ', ' + claim.duplicate.person + ').';
    flagBox.appendChild(why);
  }

  if (claim.kilometres) {
    showExtra(1, 'Distance', claim.kilometres + ' km');
  } else if (claim.currency && claim.currency !== 'INR') {
    showExtra(1, 'Paid in', foreignMoney(claim) + ' at ' + money(claim.exchangeRate) + ' each');
  } else {
    showExtra(1, '', '');
  }
  if (claim.gstAmount || claim.gstin) {
    let gstText = money(claim.gstAmount || 0);
    if (claim.gstin) {
      gstText = gstText + ' · GSTIN ' + claim.gstin;
    }
    showExtra(2, 'GST', gstText);
  } else {
    showExtra(2, '', '');
  }

  showReceipt(claim);
  showHistory(claim);
  showQueue();
  if (onPhone()) {
    openReviewScreen();
  }
}

let listScroll = 0;

function onPhone() {
  return window.matchMedia('(max-width: 1023px)').matches;
}

function openReviewScreen() {
  if (!document.body.classList.contains('reviewing')) {
    listScroll = window.scrollY;
    document.body.classList.add('reviewing');
    history.pushState({ reviewing: true }, '');
  }
  window.scrollTo(0, 0);
}

function closeReviewScreen() {
  if (!document.body.classList.contains('reviewing')) {
    return;
  }
  document.body.classList.remove('reviewing');
  window.scrollTo(0, listScroll);
}

function backToList() {
  if (history.state && history.state.reviewing) {
    history.back();
  } else {
    closeReviewScreen();
  }
}

async function decide(decision) {
  const errorBox = document.getElementById('reviewError');
  errorBox.textContent = '';
  const note = document.getElementById('reviewNote').value.trim();

  if (decision === 'rejected' && note === '') {
    errorBox.textContent = 'Add a note so they know why it was rejected.';
    return;
  }

  const buttons = [document.getElementById('approve'), document.getElementById('reject')];
  setBusy(buttons, true);
  let result;
  try {
    result = await sendData('/review/claims/' + chosenClaim.id, {
      decision: decision,
      note: note
    });
  } catch (error) {
    setBusy(buttons, false);
    errorBox.textContent = error.message;
    return;
  }
  setBusy(buttons, false);

  let word = 'approved';
  if (decision === 'rejected') {
    word = 'rejected';
  } else if (result.status === 'manager_approved') {
    word = 'approved and sent to finance';
  }
  const doneBox = document.getElementById('reviewDone');
  doneBox.textContent = chosenClaim.title + ' from ' + chosenClaim.person + ' is ' + word + '.';
  doneBox.hidden = false;
  showToast(doneBox.textContent);
  if (document.body.classList.contains('reviewing')) {
    backToList();
  }
  document.getElementById('reviewBox').hidden = true;
  document.getElementById('reviewEmpty').hidden = false;
  chosenClaim = null;

  await loadTeamClaims();
  loadNotifications();
}

function readyToPay() {
  const list = [];
  for (let i = teamClaims.length - 1; i >= 0; i--) {
    if (teamClaims[i].status === 'approved' && !teamClaims[i].paidAt) {
      list.push(teamClaims[i]);
    }
  }
  return list;
}

function showPayList() {
  if (myQueue !== 'manager_approved') {
    return;
  }
  const claims = readyToPay();
  const list = document.getElementById('payList');
  list.innerHTML = '';
  let total = 0;
  const stillThere = [];
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    total = total + claim.amount;
    if (pickedPay.includes(claim.id)) {
      stillThere.push(claim.id);
    }
  }
  pickedPay = stillThere;

  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    const item = document.createElement('li');
    item.dataset.liveKey = 'pay-' + claim.id;
    const label = document.createElement('label');
    label.className = 'pay-item';
    label.appendChild(pickBox(claim.id, pickedPay, 'Pay ' + claim.title, showPayButton));
    const text = document.createElement('span');
    text.className = 'pay-text';
    const title = document.createElement('span');
    title.className = 'claim-title';
    title.textContent = claim.person + ' · ' + claim.title;
    const meta = document.createElement('span');
    meta.className = 'claim-meta';
    meta.textContent = claim.code + ' · ' + shortDate(claim.date);
    text.appendChild(title);
    text.appendChild(meta);
    const amount = document.createElement('span');
    amount.className = 'claim-amount';
    amount.textContent = money(claim.amount);
    label.appendChild(text);
    label.appendChild(amount);
    item.appendChild(label);
    list.appendChild(item);
  }
  if (claims.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Nothing to pay. Every approved claim has been paid.';
    list.appendChild(empty);
  }
  document.getElementById('payNote').textContent = plural(claims.length, 'approved claim') + ' waiting to be paid, ' + money(total) + ' in all.';
  showPayButton();
}

function showPayButton() {
  const button = document.getElementById('markPaid');
  let total = 0;
  for (let i = 0; i < teamClaims.length; i++) {
    if (pickedPay.includes(teamClaims[i].id)) {
      total = total + teamClaims[i].amount;
    }
  }
  button.disabled = pickedPay.length === 0;
  button.textContent = 'Mark as paid';
  if (pickedPay.length > 0) {
    button.textContent = 'Mark ' + pickedPay.length + ' as paid (' + money(total) + ')';
  }
  const ready = readyToPay();
  document.getElementById('selectAllPay').checked = ready.length > 0 && pickedPay.length === ready.length;
}

function selectAllPay() {
  pickedPay = [];
  if (document.getElementById('selectAllPay').checked) {
    const ready = readyToPay();
    for (let i = 0; i < ready.length; i++) {
      pickedPay.push(ready[i].id);
    }
  }
  showPayList();
}

async function markPaid() {
  const errorBox = document.getElementById('payError');
  const doneBox = document.getElementById('payDone');
  errorBox.textContent = '';
  doneBox.hidden = true;
  document.getElementById('markPaid').disabled = true;
  try {
    const result = await sendData('/review/paid', {
      ids: pickedPay,
      date: document.getElementById('payDate').value
    });
    doneBox.textContent = plural(result.paid, 'claim') + ' marked as paid. Each person gets an email.';
    doneBox.hidden = false;
    showToast(plural(result.paid, 'claim') + ' marked as paid.');
    pickedPay = [];
    await loadTeamClaims();
  } catch (error) {
    errorBox.textContent = error.message;
    showPayButton();
  }
}

async function showBudgets() {
  let data;
  try {
    data = await getData('/review/budgets');
  } catch (error) {
    return;
  }
  const list = document.getElementById('budgetList');
  list.innerHTML = '';
  let shown = 0;
  for (let i = 0; i < data.teams.length; i++) {
    const team = data.teams[i];
    if (!team.budget && myQueue === 'pending') {
      continue;
    }
    const item = document.createElement('li');
    const top = document.createElement('div');
    top.className = 'claim-top';
    const name = document.createElement('span');
    name.className = 'claim-title';
    name.textContent = myQueue === 'pending' ? MONTH_NAMES[Number(data.month.slice(5)) - 1] : team.manager + "'s team";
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
    shown = shown + 1;
  }
  document.getElementById('budgetCard').hidden = shown === 0;
  if (myQueue === 'manager_approved') {
    document.getElementById('budgetHeading').textContent = 'Team budgets this month';
  }
  document.getElementById('teamTools').hidden = shown === 0 && myQueue !== 'pending';
}

async function showDelegate() {
  let data;
  try {
    data = await getData('/review/delegate');
  } catch (error) {
    return;
  }
  const select = document.getElementById('delegatePick');
  while (select.options.length > 1) {
    select.remove(1);
  }
  for (let i = 0; i < data.managers.length; i++) {
    const option = document.createElement('option');
    option.value = data.managers[i].email;
    option.textContent = data.managers[i].name + ' covers for me';
    if (data.managers[i].away) {
      option.textContent = data.managers[i].name + ' (away)';
      option.disabled = true;
    }
    select.appendChild(option);
  }
  if (data.delegate) {
    select.value = data.delegate.email;
    document.getElementById('delegateNote').textContent = data.delegate.name + ' can review your team while you are away. You can still review too.';
  } else {
    document.getElementById('delegateNote').textContent = 'Hand your approvals to another manager until you are back.';
  }
  const covering = document.getElementById('coveringNote');
  covering.hidden = data.coveringFor.length === 0;
  covering.textContent = 'You are covering for ' + data.coveringFor.join(' and ') + ', so their team is in your queue too.';
  document.getElementById('delegateCard').hidden = data.managers.length === 0;
  document.getElementById('teamTools').hidden = false;
}

async function saveDelegate(event) {
  event.preventDefault();
  const errorBox = document.getElementById('delegateError');
  errorBox.textContent = '';
  try {
    await sendData('/review/delegate', { email: document.getElementById('delegatePick').value });
    await showDelegate();
    showToast('Saved.');
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function refreshApprovals() {
  await loadTeamClaims();
  showBudgets();
  if (!chosenClaim) {
    return;
  }
  const waiting = waitingClaims();
  for (let i = 0; i < waiting.length; i++) {
    if (waiting[i].id === chosenClaim.id) {
      return;
    }
  }
  showToast(chosenClaim.title + ' from ' + chosenClaim.person + ' was already decided by someone else.');
  chosenClaim = null;
  document.getElementById('reviewBox').hidden = true;
  document.getElementById('reviewEmpty').hidden = false;
  if (document.body.classList.contains('reviewing')) {
    backToList();
  }
}

async function loadTeamClaims() {
  try {
    teamClaims = await getData('/review/claims');
  } catch (error) {
    loadFailed(error);
    return;
  }
  showApprovalStats();
  showQueue();
  showPayList();
}

async function startApprovals(me) {
  if (me.role === 'finance') {
    myQueue = 'manager_approved';
    document.getElementById('payCard').hidden = false;
    document.getElementById('payDate').value = today();
    document.getElementById('payDate').max = today();
  }
  if (window.location.search.includes('new=1')) {
    document.getElementById('welcome').hidden = false;
  }
  await loadTeamClaims();
  showBudgets();
  if (me.role === 'manager') {
    showDelegate();
  }
  document.getElementById('approve').addEventListener('click', function () {
    decide('approved');
  });
  document.getElementById('reject').addEventListener('click', function () {
    decide('rejected');
  });
  document.getElementById('selectAll').addEventListener('change', selectAll);
  document.getElementById('approveSelected').addEventListener('click', approveSelected);
  document.getElementById('selectAllPay').addEventListener('change', selectAllPay);
  document.getElementById('markPaid').addEventListener('click', markPaid);
  document.getElementById('delegateCard').addEventListener('submit', saveDelegate);
  document.getElementById('reviewBack').addEventListener('click', backToList);
  onLiveChange(refreshApprovals);
  window.addEventListener('popstate', closeReviewScreen);
}
