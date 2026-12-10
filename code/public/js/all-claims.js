let allClaims = [];

function fillPeople() {
  const select = document.getElementById('personFilter');
  const categorySelect = document.getElementById('categoryFilter');
  const keepPerson = select.value;
  const keepCategory = categorySelect.value;
  select.length = 1;
  categorySelect.length = 1;
  const names = [];
  const categories = [];
  for (let i = 0; i < allClaims.length; i++) {
    if (!names.includes(allClaims[i].person)) {
      names.push(allClaims[i].person);
    }
    if (!categories.includes(allClaims[i].category)) {
      categories.push(allClaims[i].category);
    }
  }
  names.sort();
  categories.sort();

  for (let i = 0; i < names.length; i++) {
    const option = document.createElement('option');
    option.value = names[i];
    option.textContent = names[i];
    select.appendChild(option);
  }
  for (let i = 0; i < categories.length; i++) {
    const option = document.createElement('option');
    option.value = categories[i];
    option.textContent = categories[i];
    categorySelect.appendChild(option);
  }
  if (names.includes(keepPerson)) {
    select.value = keepPerson;
  }
  if (categories.includes(keepCategory)) {
    categorySelect.value = keepCategory;
  }
}

function readValue(id) {
  return document.getElementById(id).value.trim();
}

function pickedClaims() {
  const person = readValue('personFilter');
  const status = readValue('statusFilter');
  const category = readValue('categoryFilter');
  const words = readValue('search').toLowerCase();
  const fromDate = readValue('fromDate');
  const toDate = readValue('toDate');
  const minAmount = readValue('minAmount');
  const maxAmount = readValue('maxAmount');
  const year = readValue('yearFilter');
  const list = [];

  for (let i = 0; i < allClaims.length; i++) {
    const claim = allClaims[i];
    if (year && !claim.date.startsWith(year)) {
      continue;
    }
    if (person !== 'all' && claim.person !== person) {
      continue;
    }
    if (status !== 'all' && claim.status !== status && claimStatus(claim) !== status) {
      continue;
    }
    if (category !== 'all' && claim.category !== category) {
      continue;
    }
    if (fromDate && claim.date < fromDate) {
      continue;
    }
    if (toDate && claim.date > toDate) {
      continue;
    }
    if (minAmount !== '' && claim.amount < Number(minAmount)) {
      continue;
    }
    if (maxAmount !== '' && claim.amount > Number(maxAmount)) {
      continue;
    }
    if (words) {
      const text = (claim.code + ' ' + claim.person + ' ' + claim.title + ' ' + claim.reason + ' ' + claim.category).toLowerCase();
      if (!text.includes(words)) {
        continue;
      }
    }
    list.push(claim);
  }
  return list;
}

function addTableCell(row, text, className) {
  const cell = document.createElement('td');
  if (typeof text === 'string') {
    cell.textContent = text;
  } else {
    cell.appendChild(text);
  }
  if (className) {
    cell.className = className;
  }
  row.appendChild(cell);
}

function titleCell(claim) {
  const box = document.createElement('div');
  const title = document.createElement('span');
  title.textContent = claim.title;
  box.appendChild(title);
  const flags = flagList(claim);
  if (flags.children.length > 0) {
    box.appendChild(flags);
  }
  return box;
}

function showAllClaims() {
  const claims = pickedClaims();
  const rows = document.getElementById('claimRows');
  rows.innerHTML = '';

  let total = 0;
  for (let i = 0; i < claims.length; i++) {
    total = total + claims[i].amount;
  }
  document.getElementById('matchNote').textContent = plural(claims.length, 'claim') + ' · ' + money(total);

  if (claims.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.className = 'empty';
    cell.textContent = 'No claims match this filter.';
    row.appendChild(cell);
    rows.appendChild(row);
    return;
  }

  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    const row = document.createElement('tr');
    row.dataset.liveKey = 'row-' + claim.id + '-' + claimStatus(claim);
    addTableCell(row, claim.code, 'muted');
    addTableCell(row, claim.person, '');
    addTableCell(row, titleCell(claim), '');
    addTableCell(row, claim.category, '');
    addTableCell(row, shortDate(claim.date), '');
    addTableCell(row, claimBadge(claim), '');
    addTableCell(row, money(claim.amount), 'right');
    rows.appendChild(row);
  }
}

function csvCell(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

function csvLine(values) {
  const cells = [];
  for (let i = 0; i < values.length; i++) {
    cells.push(csvCell(values[i]));
  }
  return cells.join(',');
}

function saveFile(text, name, type) {
  const file = new Blob([text], { type: type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function numberText(value) {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  return Number(value).toFixed(2);
}

function downloadTeamCsv() {
  const claims = pickedClaims();
  const lines = ['Claim,Person,Title,Category,Date,Status,Amount (INR),Original amount,Currency,GST (INR),GSTIN,Kilometres,Paid on,Note'];

  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    lines.push(csvLine([claim.code, claim.person, claim.title, claim.category, claim.date, statusName(claimStatus(claim)), claim.amount.toFixed(2), numberText(claim.originalAmount), claim.currency || 'INR', numberText(claim.gstAmount), claim.gstin || '', claim.kilometres || '', claim.paidAt || '', claim.reviewNote || '']));
  }
  saveFile(lines.join('\n'), 'finpulse-claims.csv', 'text/csv');
}

function approvedOnly() {
  const claims = pickedClaims();
  const list = [];
  for (let i = 0; i < claims.length; i++) {
    if (claims[i].status === 'approved') {
      list.push(claims[i]);
    }
  }
  if (list.length === 0) {
    window.alert('No approved claims match this filter.');
  }
  return list;
}

function xmlText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function downloadTally() {
  const claims = approvedOnly();
  if (claims.length === 0) {
    return;
  }
  const vouchers = [];
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    const amount = claim.amount.toFixed(2);
    vouchers.push(
      '      <TALLYMESSAGE xmlns:UDF="TallyUDF">\n' +
      '        <VOUCHER VCHTYPE="Journal" ACTION="Create">\n' +
      '          <DATE>' + claim.date.replaceAll('-', '') + '</DATE>\n' +
      '          <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>\n' +
      '          <VOUCHERNUMBER>' + xmlText(claim.code) + '</VOUCHERNUMBER>\n' +
      '          <NARRATION>' + xmlText(claim.person + ': ' + claim.title) + '</NARRATION>\n' +
      '          <ALLLEDGERENTRIES.LIST>\n' +
      '            <LEDGERNAME>' + xmlText(claim.category) + '</LEDGERNAME>\n' +
      '            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>\n' +
      '            <AMOUNT>-' + amount + '</AMOUNT>\n' +
      '          </ALLLEDGERENTRIES.LIST>\n' +
      '          <ALLLEDGERENTRIES.LIST>\n' +
      '            <LEDGERNAME>Employee reimbursements</LEDGERNAME>\n' +
      '            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>\n' +
      '            <AMOUNT>' + amount + '</AMOUNT>\n' +
      '          </ALLLEDGERENTRIES.LIST>\n' +
      '        </VOUCHER>\n' +
      '      </TALLYMESSAGE>');
  }
  const xml = '<ENVELOPE>\n' +
    '  <HEADER>\n    <TALLYREQUEST>Import Data</TALLYREQUEST>\n  </HEADER>\n' +
    '  <BODY>\n    <IMPORTDATA>\n' +
    '      <REQUESTDESC>\n        <REPORTNAME>Vouchers</REPORTNAME>\n      </REQUESTDESC>\n' +
    '      <REQUESTDATA>\n' + vouchers.join('\n') + '\n      </REQUESTDATA>\n' +
    '    </IMPORTDATA>\n  </BODY>\n</ENVELOPE>\n';
  saveFile(xml, 'finpulse-tally.xml', 'application/xml');
}

function downloadZoho() {
  const claims = approvedOnly();
  if (claims.length === 0) {
    return;
  }
  const lines = ['Journal Date,Reference Number,Notes,Account,Description,Debit,Credit,Currency'];
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i];
    const notes = claim.person + ': ' + claim.title;
    lines.push(csvLine([claim.date, claim.code, notes, claim.category, claim.reason, claim.amount.toFixed(2), '', 'INR']));
    lines.push(csvLine([claim.date, claim.code, notes, 'Employee reimbursements', claim.person, '', claim.amount.toFixed(2), 'INR']));
  }
  saveFile(lines.join('\n'), 'finpulse-zoho-books.csv', 'text/csv');
}

async function loadYear() {
  const year = document.getElementById('yearFilter').value;
  try {
    allClaims = await getData('/review/claims?year=' + year);
  } catch (error) {
    loadFailed(error);
    return;
  }
  fillPeople();
  showAllClaims();
}

async function fillYears(id) {
  const select = document.getElementById(id);
  let years;
  try {
    years = await getData('/review/years');
  } catch (error) {
    years = [String(new Date().getFullYear())];
  }
  for (let i = 0; i < years.length; i++) {
    const option = document.createElement('option');
    option.value = years[i];
    option.textContent = years[i];
    select.appendChild(option);
  }
}

async function startAllClaims() {
  await fillYears('yearFilter');
  await loadYear();
  document.getElementById('yearFilter').addEventListener('change', loadYear);
  const filters = ['personFilter', 'statusFilter', 'categoryFilter', 'fromDate', 'toDate'];
  for (let i = 0; i < filters.length; i++) {
    document.getElementById(filters[i]).addEventListener('change', showAllClaims);
  }
  const typed = ['search', 'minAmount', 'maxAmount'];
  for (let i = 0; i < typed.length; i++) {
    document.getElementById(typed[i]).addEventListener('input', showAllClaims);
  }
  document.getElementById('download').addEventListener('click', downloadTeamCsv);
  document.getElementById('downloadTally').addEventListener('click', downloadTally);
  document.getElementById('downloadZoho').addEventListener('click', downloadZoho);
  onLiveChange(loadYear);
}
