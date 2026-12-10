const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function money(amount) {
  const text = Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return '₹' + text;
}

function plural(count, word) {
  if (count === 1) {
    return count + ' ' + word;
  }
  return count + ' ' + word + 's';
}

function shortDate(date) {
  if (!date) {
    return 'No date';
  }
  const month = Number(date.slice(5, 7));
  const day = date.slice(8, 10);
  return MONTH_NAMES[month - 1].slice(0, 3) + ' ' + day;
}

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return now.getFullYear() + '-' + month + '-' + day;
}

function statusName(status) {
  if (status === 'manager_approved') {
    return 'With finance';
  }
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function makeBadge(status) {
  const badge = document.createElement('span');
  badge.className = 'badge ' + status;
  badge.textContent = statusName(status);
  return badge;
}

const CURRENCY_SIGNS = {
  INR: '₹',
  USD: 'US$',
  EUR: '€',
  GBP: '£',
  SGD: 'S$',
  AUD: 'A$',
  CAD: 'C$',
  JPY: '¥',
  CHF: 'CHF ',
  HKD: 'HK$',
  THB: '฿',
  MYR: 'RM ',
  NZD: 'NZ$',
  CNY: 'CN¥'
};

const CURRENCY_NAMES = {
  INR: 'Indian Rupees',
  USD: 'US Dollars',
  EUR: 'Euros',
  GBP: 'British Pounds',
  SGD: 'Singapore Dollars',
  AUD: 'Australian Dollars',
  CAD: 'Canadian Dollars',
  JPY: 'Japanese Yen',
  CHF: 'Swiss Francs',
  HKD: 'Hong Kong Dollars',
  THB: 'Thai Baht',
  MYR: 'Malaysian Ringgit',
  NZD: 'New Zealand Dollars',
  CNY: 'Chinese Yuan'
};

function currencyLabel(code) {
  if (CURRENCY_NAMES[code]) {
    return code + ' - ' + CURRENCY_NAMES[code];
  }
  return code;
}

function foreignMoney(claim) {
  if (!claim.currency || claim.currency === 'INR') {
    return '';
  }
  const sign = CURRENCY_SIGNS[claim.currency] || claim.currency + ' ';
  const text = Number(claim.originalAmount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return sign + text;
}

function claimStatus(claim) {
  if (claim.status === 'approved' && claim.paidAt) {
    return 'paid';
  }
  return claim.status;
}

function claimBadge(claim) {
  const status = claimStatus(claim);
  const badge = document.createElement('span');
  badge.className = 'badge ' + status;
  badge.textContent = statusName(status);
  return badge;
}

function whenText(when) {
  if (!when) {
    return '';
  }
  const date = when.slice(0, 10);
  let text = shortDate(date) + ' ' + date.slice(0, 4);
  if (when.length > 10) {
    text = text + ', ' + when.slice(11, 16) + ' UTC';
  }
  return text;
}

function historyList(events) {
  const list = document.createElement('ol');
  list.className = 'timeline';
  if (events.length === 0) {
    const item = document.createElement('li');
    item.textContent = 'Nothing has happened to this claim yet.';
    list.appendChild(item);
  }
  for (let i = 0; i < events.length; i++) {
    const item = document.createElement('li');
    item.className = events[i].action;
    const what = document.createElement('p');
    what.className = 'timeline-what';
    what.textContent = events[i].what;
    if (events[i].who) {
      what.textContent = events[i].what + ' · ' + events[i].who;
    }
    item.appendChild(what);
    if (events[i].when) {
      const when = document.createElement('p');
      when.className = 'timeline-when';
      when.textContent = whenText(events[i].when);
      item.appendChild(when);
    }
    if (events[i].note) {
      const note = document.createElement('p');
      note.className = 'timeline-note';
      note.textContent = '"' + events[i].note + '"';
      item.appendChild(note);
    }
    list.appendChild(item);
  }
  return list;
}

function flagList(claim) {
  const box = document.createElement('div');
  box.className = 'flags';
  if (claim.duplicate) {
    const flag = document.createElement('span');
    flag.className = 'flag red';
    flag.textContent = 'Possible duplicate';
    flag.title = claim.duplicate.reason + claim.duplicate.code + ' (' + claim.duplicate.title + ', ' + claim.duplicate.person + ')';
    box.appendChild(flag);
  }
  if (claim.overLimit) {
    const flag = document.createElement('span');
    flag.className = 'flag amber';
    flag.textContent = 'Over the ' + money(claim.overLimit) + ' limit';
    box.appendChild(flag);
  }
  if (claim.currency && claim.currency !== 'INR') {
    const flag = document.createElement('span');
    flag.className = 'flag grey';
    flag.textContent = foreignMoney(claim);
    box.appendChild(flag);
  }
  return box;
}
