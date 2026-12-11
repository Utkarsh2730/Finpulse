let currentUser = null;

async function readReply(response) {
  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = { error: 'Something went wrong. Try again.' };
    if (response.status === 413) {
      data = { error: 'That file is too big. Receipts can be up to 3 MB.' };
    }
  }
  if (!response.ok) {
    const error = new Error(data.error || 'Something went wrong. Try again.');
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

const OFFLINE_TEXT = 'Could not reach Finpulse. Check your connection and try again.';

async function getData(address) {
  let response;
  try {
    response = await fetch('/api' + address);
  } catch (error) {
    throw new Error(OFFLINE_TEXT);
  }
  return readReply(response);
}

function loadFailed(error) {
  console.error(error);
  if (error.status === 401) {
    localStorage.removeItem('finpulse.profile');
    window.location.href = 'sign-in.html';
    return;
  }
  let text = error.message || 'Something went wrong. Try again.';
  if (!navigator.onLine) {
    text = 'You are offline. Finpulse will catch up when you are back online.';
  }
  if (typeof showToast === 'function') {
    showToast(text);
  }
}

window.addEventListener('unhandledrejection', function (event) {
  event.preventDefault();
  loadFailed(event.reason || new Error('Something went wrong. Try again.'));
});

async function sendData(address, body) {
  let response;
  try {
    response = await fetch('/api' + address, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
  } catch (error) {
    throw new Error(OFFLINE_TEXT);
  }
  return readReply(response);
}

function setBusy(buttons, busy) {
  for (let i = 0; i < buttons.length; i++) {
    if (buttons[i]) {
      buttons[i].disabled = busy;
    }
  }
}

async function signOut() {
  try {
    await sendData('/signout', {});
  } catch (error) {
    console.error(error);
  }
  localStorage.removeItem('finpulse.profile');
  window.location.href = 'sign-in.html';
}

let toastTimer = null;

function showToast(text) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    toast.classList.remove('show');
  }, 3500);
}

function setText(id, text) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = text;
  }
}

async function startPortal() {
  let me;
  try {
    me = await getData('/me');
  } catch (error) {
    localStorage.removeItem('finpulse.profile');
    window.location.href = 'sign-in.html';
    return;
  }

  const portals = document.body.dataset.portal.split(' ');
  const adminWithAnotherJob = me.isAdmin && portals.includes('admin');
  if (!portals.includes(me.role) && !adminWithAnotherJob) {
    window.location.href = me.role + '.html';
    return;
  }

  currentUser = me;
  localStorage.setItem('finpulse.profile', JSON.stringify(me));
  setText('who', me.name);
  setText('title', me.title);
  setText('email', me.email);
  setText('company', me.company);

  const page = document.body.dataset.page;
  if (document.getElementById('bell')) {
    loadNotifications();
  }
  if (page === 'expenses') {
    startEmployee();
  }
  if (page === 'overview') {
    startOverview(me);
  }
  if (page === 'reports') {
    startReports();
  }
  if (page === 'approvals') {
    startApprovals(me);
  }
  if (page === 'all-claims') {
    startAllClaims();
  }
  if (page === 'team') {
    startTeam(me);
  }
  if (page === 'company-reports') {
    startCompanyReports();
  }
  if (page === 'account') {
    startAccount(me);
  }
  if (page === 'admin') {
    startAdmin(me);
  }

  const roleLinks = document.querySelectorAll('[data-roles]');
  for (let i = 0; i < roleLinks.length; i++) {
    roleLinks[i].hidden = !roleLinks[i].dataset.roles.split(' ').includes(me.role);
  }
  const approvalsFoot = document.getElementById('approvalsFoot');
  if (approvalsFoot && me.role === 'employee') {
    approvalsFoot.href = 'employee.html';
    approvalsFoot.textContent = 'See your claims';
  }

  const teamNav = document.getElementById('teamNav');
  if (teamNav && me.isAdmin) {
    teamNav.hidden = false;
  }

  const helpAdmin = document.getElementById('helpAdmin');
  if (helpAdmin && me.isAdmin) {
    helpAdmin.hidden = false;
    document.getElementById('helpText').hidden = true;
  }

  if (me.role === 'finance' && document.getElementById('approvalsNav')) {
    document.getElementById('approvalsNav').href = 'finance.html';
    document.getElementById('approvalsFoot').href = 'finance.html';
    setText('workspaceChip', 'Finance workspace');
  }

  const reportsNav = document.getElementById('reportsNav');
  if (reportsNav && (me.role === 'finance' || me.role === 'admin')) {
    reportsNav.hidden = false;
  }

  if (me.role === 'admin') {
    showAdminLinks();
  }
  if (me.role !== 'employee') {
    addExpenseLinks(me, ['expenses', 'overview', 'reports'].includes(page));
  }
  if (me.isAdmin && me.role !== 'admin') {
    addOverviewLinks(me, page);
  }
  addTabBar();
  startLiveUpdates();
}

const MORE_ICON = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>';

function tabFor(link) {
  const tab = document.createElement('a');
  tab.className = 'tab';
  if (link.classList.contains('active')) {
    tab.className = 'tab active';
    tab.setAttribute('aria-current', 'page');
  }
  tab.href = link.getAttribute('href');
  const icon = link.querySelector('svg');
  if (icon) {
    tab.appendChild(icon.cloneNode(true));
  }
  const label = document.createElement('span');
  let text = link.dataset.tab || link.textContent.trim();
  if (text === 'My expenses') {
    text = 'Expenses';
  }
  label.textContent = text;
  tab.appendChild(label);
  return tab;
}

function addTabBar() {
  if (document.querySelector('.tab-bar')) {
    return;
  }
  const links = document.querySelectorAll('.sidebar nav.nav a');
  const shown = [];
  for (let i = 0; i < links.length; i++) {
    if (!links[i].hidden && shown.length < 4) {
      shown.push(links[i]);
    }
  }
  if (shown.length === 0) {
    return;
  }

  const bar = document.createElement('nav');
  bar.className = 'tab-bar';
  bar.setAttribute('aria-label', 'Main');
  for (let i = 0; i < shown.length; i++) {
    bar.appendChild(tabFor(shown[i]));
  }

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'tab';
  more.innerHTML = MORE_ICON;
  const moreLabel = document.createElement('span');
  moreLabel.textContent = 'More';
  more.appendChild(moreLabel);
  more.addEventListener('click', function (event) {
    event.stopPropagation();
    document.body.classList.toggle('menu-open');
  });
  bar.appendChild(more);

  bar.style.gridTemplateColumns = 'repeat(' + (shown.length + 1) + ', 1fr)';
  document.body.appendChild(bar);
  document.body.classList.add('has-tabs');
}

const EXPENSES_ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/><path d="M7 6V4h10v2"/></svg>';
const BACK_ICON = '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';

function navLink(href, icon, text) {
  const link = document.createElement('a');
  link.className = 'nav-item';
  link.href = href;
  link.innerHTML = icon;
  link.appendChild(document.createTextNode(' ' + text));
  return link;
}

function addExpenseLinks(me, onExpensePage) {
  const nav = document.querySelector('.sidebar .nav');
  if (!nav) {
    return;
  }
  if (!onExpensePage) {
    nav.appendChild(navLink('employee.html', EXPENSES_ICON, 'My expenses'));
    return;
  }

  let home = me.role + '.html';
  let homeName = 'Back to approvals';
  if (me.role === 'admin') {
    homeName = 'Back to admin';
  }
  const heading = document.createElement('p');
  heading.className = 'nav-heading';
  heading.textContent = 'Your portal';
  const homeNav = document.createElement('nav');
  homeNav.className = 'nav';
  const homeLink = navLink(home, BACK_ICON, homeName);
  homeLink.dataset.tab = 'Approvals';
  if (me.role === 'admin') {
    homeLink.dataset.tab = 'Admin';
  }
  homeNav.appendChild(homeLink);
  const oldHeading = nav.previousElementSibling;
  if (oldHeading && oldHeading.classList.contains('nav-heading')) {
    oldHeading.textContent = 'Your own expenses';
  }
  nav.parentNode.insertBefore(heading, oldHeading || nav);
  nav.parentNode.insertBefore(homeNav, oldHeading || nav);
  const chip = document.querySelector('.workspace-chip');
  if (chip) {
    chip.textContent = 'Your expenses';
  }
}

const OVERVIEW_ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
const APPROVALS_ICON = '<svg viewBox="0 0 24 24"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';

function navLink(href, icon, text, tabText, active) {
  const link = document.createElement('a');
  link.className = active ? 'nav-item active' : 'nav-item';
  link.href = href;
  link.dataset.tab = tabText;
  link.innerHTML = icon;
  link.appendChild(document.createTextNode(' ' + text + ' '));
  return link;
}

function addOverviewLinks(me, page) {
  const nav = document.querySelector('.sidebar nav') || document.querySelector('nav');
  if (!nav) {
    return;
  }
  if (page === 'admin') {
    const overview = nav.querySelector('a[href="admin.html"]');
    const approvals = navLink(me.role + '.html', APPROVALS_ICON, 'Approvals', 'Approvals', false);
    if (overview && overview.nextSibling) {
      nav.insertBefore(approvals, overview.nextSibling);
    } else {
      nav.appendChild(approvals);
    }
    setText('workspaceChip', 'Admin workspace');
    return;
  }
  if (!nav.querySelector('a[href="admin.html"]')) {
    const overview = navLink('admin.html', OVERVIEW_ICON, 'Company overview', 'Company', false);
    const team = document.getElementById('teamNav');
    if (team && team.parentNode === nav) {
      nav.insertBefore(overview, team);
    } else {
      nav.appendChild(overview);
    }
  }
}

function showAdminLinks() {
  setText('workspaceChip', 'Admin workspace');
  const approvalsNav = document.getElementById('approvalsNav');
  if (approvalsNav) {
    approvalsNav.href = 'admin.html';
    approvalsNav.lastChild.textContent = ' Overview ';
  }
  const approvalsFoot = document.getElementById('approvalsFoot');
  if (approvalsFoot) {
    approvalsFoot.href = 'all-claims.html';
    approvalsFoot.textContent = 'See all claims';
  }
}

function toggleHelp(event) {
  event.stopPropagation();
  const box = document.getElementById('helpBox');
  box.hidden = !box.hidden;
}

function closeHelp(event) {
  const box = document.getElementById('helpBox');
  if (event.target.id === 'helpClose' || !box.contains(event.target)) {
    box.hidden = true;
  }
}

function notificationText(claim) {
  if (claim.person && claim.status === 'manager_approved') {
    return 'A manager approved ' + claim.title + ' from ' + claim.person + '.';
  }
  if (claim.person) {
    return claim.person + ' sent ' + claim.title + ' for review.';
  }
  if (claim.status === 'manager_approved') {
    return claim.title + ' was approved by your manager and is with finance.';
  }
  if (claim.status === 'approved' && claim.paidAt) {
    return claim.title + ' was paid on ' + shortDate(claim.paidAt) + '.';
  }
  if (claim.status === 'approved') {
    return claim.title + ' was approved.';
  }
  if (claim.status === 'rejected') {
    return claim.title + ' was rejected.';
  }
  return claim.title + ' is waiting for review.';
}

let notificationKeys = [];
let notificationsLoaded = false;

function tellAboutNew(claims, oldKeys) {
  const fresh = [];
  for (let i = 0; i < claims.length; i++) {
    if (claims[i].status === 'draft') {
      continue;
    }
    if (currentUser.role === 'employee' && claims[i].status === 'pending') {
      continue;
    }
    if (!oldKeys.includes(claims[i].id + '-' + claimStatus(claims[i]))) {
      fresh.push(claims[i]);
    }
  }
  if (fresh.length === 1) {
    showToast(notificationText(fresh[0]));
  } else if (fresh.length > 1) {
    showToast(notificationText(fresh[0]) + ' And ' + plural(fresh.length - 1, 'more update') + '.');
  }
}

let liveStamp = null;
let liveRefresh = null;
let liveBusy = false;

function onLiveChange(refresh) {
  liveRefresh = refresh;
}

function liveKeys() {
  const keys = [];
  const items = document.querySelectorAll('[data-live-key]');
  for (let i = 0; i < items.length; i++) {
    keys.push(items[i].dataset.liveKey);
  }
  return keys;
}

function firstVisibleItem() {
  const items = document.querySelectorAll('[data-live-key]');
  for (let i = 0; i < items.length; i++) {
    const box = items[i].getBoundingClientRect();
    if (box.height > 0 && box.top >= 60) {
      return { key: items[i].dataset.liveKey, top: box.top };
    }
  }
  return null;
}

function markFresh(oldKeys) {
  const items = document.querySelectorAll('[data-live-key]');
  for (let i = 0; i < items.length; i++) {
    if (!oldKeys.includes(items[i].dataset.liveKey)) {
      items[i].classList.add('fresh');
    }
  }
}

function keepPlace(anchor) {
  if (!anchor || window.scrollY < 10) {
    return;
  }
  const items = document.querySelectorAll('[data-live-key]');
  for (let i = 0; i < items.length; i++) {
    if (items[i].dataset.liveKey === anchor.key) {
      window.scrollBy(0, items[i].getBoundingClientRect().top - anchor.top);
      return;
    }
  }
}

async function checkForChanges() {
  if (document.hidden || liveBusy || !currentUser) {
    return;
  }
  liveBusy = true;
  try {
    const data = await getData('/changes');
    if (data.role !== currentUser.role) {
      window.location.href = data.role + '.html';
      return;
    }
    if (data.isAdmin !== currentUser.isAdmin) {
      window.location.reload();
      return;
    }
    if (liveStamp !== null && data.stamp !== liveStamp) {
      const oldKeys = liveKeys();
      const anchor = firstVisibleItem();
      if (document.getElementById('bell')) {
        await loadNotifications(true);
      }
      if (liveRefresh) {
        await liveRefresh();
      }
      markFresh(oldKeys);
      keepPlace(anchor);
    }
    liveStamp = data.stamp;
  } catch (error) {
    liveBusy = false;
    if (error.status === 401) {
      localStorage.removeItem('finpulse.profile');
      window.location.href = 'sign-in.html';
    }
    return;
  }
  liveBusy = false;
}

function startLiveUpdates() {
  checkForChanges();
  setInterval(checkForChanges, 20000);
  document.addEventListener('visibilitychange', checkForChanges);
  window.addEventListener('focus', checkForChanges);
  window.addEventListener('online', checkForChanges);
}

function seenStorageKey() {
  return 'finpulse.seen.' + currentUser.email;
}

function readSeen() {
  const saved = localStorage.getItem(seenStorageKey());
  if (saved) {
    return JSON.parse(saved);
  }
  return [];
}

function markAllSeen() {
  localStorage.setItem(seenStorageKey(), JSON.stringify(notificationKeys));
  document.getElementById('bellCount').hidden = true;
}

async function loadNotifications(fromLive) {
  const oldKeys = notificationKeys;
  const hadKeys = notificationsLoaded;
  let claims = [];
  let waitingStatus = 'pending';
  const role = currentUser.role;
  if (role === 'finance') {
    waitingStatus = 'manager_approved';
  }
  try {
    if (role === 'employee') {
      claims = await getData('/claims');
    } else if (role === 'admin') {
      const openList = await getData('/review/claims?open=1');
      for (let i = 0; i < openList.length; i++) {
        if (openList[i].status === 'pending' || openList[i].status === 'manager_approved') {
          claims.push(openList[i]);
        }
      }
    } else {
      const teamList = await getData('/review/claims?open=1');
      for (let i = 0; i < teamList.length; i++) {
        if (teamList[i].status === waitingStatus) {
          claims.push(teamList[i]);
        }
      }
    }
  } catch (error) {
    console.error(error);
    return;
  }
  const list = document.getElementById('notificationList');
  list.innerHTML = '';
  const seen = readSeen();
  notificationKeys = [];
  let shown = 0;
  let waiting = 0;
  let unseen = 0;

  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    if (claim.status === 'draft') {
      continue;
    }
    if (claim.status === waitingStatus || (role !== 'manager' && role !== 'finance' && claim.status === 'manager_approved')) {
      waiting = waiting + 1;
    }

    const key = claim.id + '-' + claimStatus(claim);
    notificationKeys.push(key);
    const isNew = !seen.includes(key);
    if (isNew) {
      unseen = unseen + 1;
    }
    if (shown === 6) {
      continue;
    }

    const item = document.createElement('li');
    if (isNew) {
      item.className = 'unseen';
    }
    const dot = document.createElement('span');
    dot.className = 'dot ' + claim.status;
    const textBox = document.createElement('div');
    const text = document.createElement('p');
    text.className = 'notification-text';
    text.textContent = notificationText(claim);
    const meta = document.createElement('p');
    meta.className = 'notification-meta';
    meta.textContent = claim.code + ' · ' + money(claim.amount) + ' · ' + shortDate(claim.date);
    textBox.appendChild(text);
    textBox.appendChild(meta);
    item.appendChild(dot);
    item.appendChild(textBox);
    list.appendChild(item);
    shown = shown + 1;
  }

  if (shown === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'You have no notifications.';
    list.appendChild(empty);
  }

  notificationsLoaded = true;
  if (fromLive === true && hadKeys) {
    tellAboutNew(claims, oldKeys);
  }

  const count = document.getElementById('bellCount');
  count.textContent = unseen;
  count.hidden = unseen === 0;
  document.getElementById('notificationsNote').textContent = waiting + ' waiting for review';
}

async function toggleNotifications(event) {
  event.stopPropagation();
  const panel = document.getElementById('notifications');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    await loadNotifications();
    markAllSeen();
  }
}

function closeNotifications(event) {
  const panel = document.getElementById('notifications');
  if (!panel.hidden && !panel.contains(event.target)) {
    panel.hidden = true;
  }
}

const bellButton = document.getElementById('bell');
if (bellButton) {
  bellButton.addEventListener('click', toggleNotifications);
  document.addEventListener('click', closeNotifications);
}

const helpButton = document.getElementById('help');
if (helpButton) {
  helpButton.addEventListener('click', toggleHelp);
  document.addEventListener('click', closeHelp);
}

document.getElementById('signOut').addEventListener('click', signOut);
startPortal();
