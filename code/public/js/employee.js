const RECEIPT_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const MAX_RECEIPT_SIZE = 3 * 1024 * 1024;
const OCR_SCRIPT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const PDF_SCRIPT = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDF_SCRIPT_HASH = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';
const PDF_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const PDF_PAGES_TO_READ = 5;
const MONTH_WORDS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

let allClaims = [];
let showAll = false;
let editingId = null;
let receiptName = '';
let receiptData = '';
let scanNumber = 0;
let rules = { mileageRate: 9, limits: {}, currencies: ['INR'] };

function fillMonths() {
  const select = document.getElementById('month');
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();

  for (let i = 0; i < 12; i++) {
    const option = document.createElement('option');
    option.value = year + '-' + String(month + 1).padStart(2, '0');
    option.textContent = MONTH_NAMES[month] + ' ' + year;
    select.appendChild(option);

    month = month - 1;
    if (month < 0) {
      month = 11;
      year = year - 1;
    }
  }
}

function fillCurrencies() {
  const select = document.getElementById('currency');
  select.innerHTML = '';
  for (let i = 0; i < rules.currencies.length; i++) {
    const option = document.createElement('option');
    option.value = rules.currencies[i];
    option.textContent = currencyLabel(rules.currencies[i]);
    select.appendChild(option);
  }
}

async function loadRules() {
  try {
    rules = await getData('/claims/rules');
  } catch (error) {
    return;
  }
  fillCurrencies();
  showFormParts();
}

async function loadClaims() {
  try {
    allClaims = await getData('/claims');
  } catch (error) {
    loadFailed(error);
    return;
  }
  showStats();
  showClaims();
}

function showStats() {
  const month = document.getElementById('month').value;
  let pendingTotal = 0;
  let pendingCount = 0;
  let approvedTotal = 0;
  let approvedCount = 0;
  let claimedTotal = 0;
  let claimedCount = 0;

  for (let i = 0; i < allClaims.length; i++) {
    const claim = allClaims[i];
    const inMonth = claim.date.startsWith(month);

    if (claim.status === 'pending' || claim.status === 'manager_approved') {
      pendingTotal = pendingTotal + claim.amount;
      pendingCount = pendingCount + 1;
    }
    if (claim.status === 'approved' && inMonth) {
      approvedTotal = approvedTotal + claim.amount;
      approvedCount = approvedCount + 1;
    }
    if (claim.status !== 'draft' && inMonth) {
      claimedTotal = claimedTotal + claim.amount;
      claimedCount = claimedCount + 1;
    }
  }

  document.getElementById('pendingTotal').textContent = money(pendingTotal);
  document.getElementById('pendingCount').textContent = plural(pendingCount, 'claim') + ' in review';
  document.getElementById('approvedTotal').textContent = money(approvedTotal);
  document.getElementById('approvedCount').textContent = plural(approvedCount, 'claim') + ' approved';
  document.getElementById('claimedTotal').textContent = money(claimedTotal);
  document.getElementById('claimedCount').textContent = plural(claimedCount, 'claim') + ' this month';
}

function managerWord() {
  if (currentUser && currentUser.role !== 'employee') {
    return 'a manager';
  }
  return 'your manager';
}

function claimNote(claim) {
  if (claim.status === 'draft') {
    return 'Saved as a draft. Only you can see it.';
  }
  if (claim.status === 'pending') {
    return 'Waiting for a manager to review.';
  }
  if (claim.status === 'manager_approved') {
    return 'Approved by ' + managerWord() + '. Waiting for finance.';
  }
  if (claim.status === 'approved' && claim.paidAt) {
    return 'Paid on ' + shortDate(claim.paidAt) + '.';
  }
  if (claim.reviewNote) {
    return '"' + claim.reviewNote + '"';
  }
  if (claim.status === 'approved') {
    return 'Approved by ' + managerWord() + ' and finance. Waiting to be paid.';
  }
  return 'This claim was rejected.';
}

function showClaims() {
  const list = document.getElementById('claimList');
  const viewAll = document.getElementById('viewAll');
  list.innerHTML = '';

  if (allClaims.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'No claims yet. Your first one will show up here.';
    list.appendChild(empty);
  }

  let howMany = allClaims.length;
  if (!showAll && howMany > 3) {
    howMany = 3;
  }

  for (let i = 0; i < howMany; i++) {
    list.appendChild(claimItem(allClaims[i]));
  }

  viewAll.hidden = allClaims.length <= 3;
  if (showAll) {
    viewAll.firstChild.textContent = 'Show less ';
  } else {
    viewAll.firstChild.textContent = 'View all ';
  }
}

function smallButton(text, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link';
  button.textContent = text;
  button.addEventListener('click', action);
  return button;
}

async function toggleHistory(claim, item, button) {
  const open = item.querySelector('.timeline');
  if (open) {
    open.remove();
    button.textContent = 'Show history';
    return;
  }
  try {
    const events = await getData('/claims/' + claim.id + '/history');
    item.appendChild(historyList(events));
    button.textContent = 'Hide history';
  } catch (error) {
    window.alert(error.message);
  }
}

async function withdrawClaim(claim) {
  const sure = window.confirm('Take ' + claim.title + ' back to edit it? It goes back to your drafts until you submit it again.');
  if (!sure) {
    return;
  }
  try {
    await sendData('/claims/' + claim.id + '/withdraw', {});
    await loadClaims();
    const fresh = allClaims.find(function (item) {
      return item.id === claim.id;
    });
    if (fresh) {
      editDraft(fresh);
    }
  } catch (error) {
    window.alert(error.message);
    loadClaims();
  }
}

function claimItem(claim) {
  const item = document.createElement('li');
  item.dataset.liveKey = 'mine-' + claim.id + '-' + claimStatus(claim);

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
  let metaText = claim.code + ' · ' + shortDate(claim.date);
  if (foreignMoney(claim)) {
    metaText = metaText + ' · ' + foreignMoney(claim);
  }
  if (claim.kilometres) {
    metaText = metaText + ' · ' + claim.kilometres + ' km';
  }
  meta.textContent = metaText;

  const note = document.createElement('p');
  note.className = 'claim-note';
  note.textContent = claimNote(claim);

  item.appendChild(top);
  item.appendChild(meta);
  item.appendChild(claimBadge(claim));
  item.appendChild(note);

  const actions = document.createElement('div');
  actions.className = 'claim-actions';
  if (claim.status === 'draft') {
    actions.appendChild(smallButton('Continue editing', function () {
      editDraft(claim);
    }));
  }
  if (claim.status === 'pending') {
    actions.appendChild(smallButton('Withdraw to edit', function () {
      withdrawClaim(claim);
    }));
  }
  if (claim.status !== 'draft') {
    const historyButton = smallButton('Show history', function () {
      toggleHistory(claim, item, historyButton);
    });
    actions.appendChild(historyButton);
  }
  item.appendChild(actions);

  return item;
}

function toggleAll() {
  showAll = !showAll;
  showClaims();
}

function useReceipt(file) {
  const errorBox = document.getElementById('formError');
  errorBox.textContent = '';

  if (!RECEIPT_TYPES.includes(file.type)) {
    errorBox.textContent = 'The receipt must be a PDF, PNG or JPG file.';
    return;
  }
  if (file.size > MAX_RECEIPT_SIZE) {
    errorBox.textContent = 'The receipt must be 3 MB or smaller.';
    return;
  }

  const reader = new FileReader();
  reader.addEventListener('load', function () {
    receiptName = file.name;
    receiptData = reader.result;
    document.getElementById('dropText').textContent = 'Attached: ' + file.name;
    document.getElementById('drop').classList.add('has-file');
    document.getElementById('readReceipt').hidden = false;
    document.getElementById('readStatus').textContent = '';
    readReceipt();
  });
  reader.readAsDataURL(file);
}

function pickReceipt(event) {
  const file = event.target.files[0];
  if (file) {
    useReceipt(file);
  }
}

function dragOver(event) {
  event.preventDefault();
  document.getElementById('drop').classList.add('dragging');
}

function dragLeave() {
  document.getElementById('drop').classList.remove('dragging');
}

function dropReceipt(event) {
  event.preventDefault();
  dragLeave();
  const file = event.dataTransfer.files[0];
  if (file) {
    useReceipt(file);
  }
}

function loadOcr() {
  return new Promise(function (resolve, reject) {
    if (window.Tesseract) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = OCR_SCRIPT;
    script.addEventListener('load', resolve);
    script.addEventListener('error', reject);
    document.head.appendChild(script);
  });
}

function loadPdfReader() {
  return new Promise(function (resolve, reject) {
    if (window.pdfjsLib) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = PDF_SCRIPT;
    script.integrity = PDF_SCRIPT_HASH;
    script.crossOrigin = 'anonymous';
    script.addEventListener('load', function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      resolve();
    });
    script.addEventListener('error', reject);
    document.head.appendChild(script);
  });
}

function bytesOf(dataUrl) {
  const text = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i);
  }
  return bytes;
}

function linesOfPage(content) {
  const rows = [];
  for (let i = 0; i < content.items.length; i++) {
    const item = content.items[i];
    if (!item.str || item.str.trim() === '') {
      continue;
    }
    const y = Math.round(item.transform[5]);
    let row = null;
    for (let j = 0; j < rows.length; j++) {
      if (Math.abs(rows[j].y - y) <= 3) {
        row = rows[j];
      }
    }
    if (!row) {
      row = { y: y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x: item.transform[4], text: item.str });
  }
  rows.sort(function (a, b) {
    return b.y - a.y;
  });
  return rows.map(function (row) {
    row.parts.sort(function (a, b) {
      return a.x - b.x;
    });
    return row.parts.map(function (part) {
      return part.text;
    }).join(' ').replace(/\s+/g, ' ').trim();
  });
}

async function readPdf(dataUrl) {
  await loadPdfReader();
  const pdf = await window.pdfjsLib.getDocument({ data: bytesOf(dataUrl), isEvalSupported: false }).promise;
  let lines = [];
  const pageNumbers = [];
  for (let n = 1; n <= Math.min(pdf.numPages, PDF_PAGES_TO_READ); n++) {
    pageNumbers.push(n);
  }
  if (!pageNumbers.includes(pdf.numPages)) {
    pageNumbers.push(pdf.numPages);
  }
  for (let i = 0; i < pageNumbers.length; i++) {
    const page = await pdf.getPage(pageNumbers[i]);
    lines = lines.concat(linesOfPage(await page.getTextContent()));
  }
  const text = lines.join('\n');
  if (text.replace(/\s/g, '').length >= 20) {
    return text;
  }
  const first = await pdf.getPage(1);
  const viewport = first.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await first.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
  await loadOcr();
  const result = await window.Tesseract.recognize(canvas.toDataURL('image/png'), 'eng');
  return result.data.text;
}

async function readPhoto(dataUrl) {
  await loadOcr();
  const result = await window.Tesseract.recognize(dataUrl, 'eng');
  return result.data.text;
}

function numbersIn(line) {
  const found = line.match(/\d{1,3}(,\d{2,3})+(\.\d{1,2})?|\d+\.\d{1,2}|\d+/g) || [];
  const numbers = [];
  for (let i = 0; i < found.length; i++) {
    numbers.push(Number(found[i].replaceAll(',', '')));
  }
  return numbers;
}

function findAmount(lines) {
  const words = ['grand total', 'net amount', 'amount due', 'total amount', 'total', 'amount payable', 'balance'];
  for (let w = 0; w < words.length; w++) {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].toLowerCase().includes(words[w]) && !lines[i].toLowerCase().includes('sub')) {
        const numbers = numbersIn(lines[i]);
        if (numbers.length > 0 && numbers[numbers.length - 1] > 0) {
          return numbers[numbers.length - 1];
        }
      }
    }
  }
  let biggest = 0;
  for (let i = 0; i < lines.length; i++) {
    const decimals = lines[i].match(/\d[\d,]*\.\d{2}/g) || [];
    for (let j = 0; j < decimals.length; j++) {
      const number = Number(decimals[j].replaceAll(',', ''));
      if (number > biggest) {
        biggest = number;
      }
    }
  }
  return biggest;
}

function findDate(text) {
  let match = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return match[1] + '-' + match[2] + '-' + match[3];
  }
  match = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (match) {
    let year = match[3];
    if (year.length === 2) {
      year = '20' + year;
    }
    const month = Number(match[2]);
    const day = Number(match[1]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    }
  }
  match = text.match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,]*(\d{4})/i);
  if (match) {
    const month = MONTH_WORDS.indexOf(match[2].toLowerCase()) + 1;
    return match[3] + '-' + String(month).padStart(2, '0') + '-' + String(match[1]).padStart(2, '0');
  }
  return '';
}

const GSTIN_PATTERN = /[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]/;
const AS_DIGIT = { O: '0', D: '0', Q: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' };
const AS_LETTER = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '2': 'Z', '6': 'G' };
const DIGIT_SPOTS = [0, 1, 7, 8, 9, 10];
const LETTER_SPOTS = [2, 3, 4, 5, 6, 11];

function fixGstin(piece) {
  const chars = piece.split('');
  for (let i = 0; i < DIGIT_SPOTS.length; i++) {
    const spot = DIGIT_SPOTS[i];
    chars[spot] = AS_DIGIT[chars[spot]] || chars[spot];
  }
  for (let i = 0; i < LETTER_SPOTS.length; i++) {
    const spot = LETTER_SPOTS[i];
    chars[spot] = AS_LETTER[chars[spot]] || chars[spot];
  }
  if (chars[13] === '7' || chars[13] === '2') {
    chars[13] = 'Z';
  }
  return chars.join('');
}

function findGstin(text) {
  const upper = text.toUpperCase();
  const clean = upper.replace(/\s/g, '').match(GSTIN_PATTERN);
  if (clean) {
    return clean[0];
  }
  const lines = upper.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/GST/.test(lines[i])) {
      continue;
    }
    const compact = lines[i].replace(/GSTIN|GST\s*NO|GST\s*NUMBER|GST/g, ' ').replace(/[^A-Z0-9]/g, '');
    for (let start = 0; start + 15 <= compact.length; start++) {
      const fixed = fixGstin(compact.slice(start, start + 15));
      if (GSTIN_PATTERN.test(fixed) && fixed === fixed.match(GSTIN_PATTERN)[0]) {
        return fixed;
      }
    }
  }
  return '';
}

function findGst(lines) {
  let total = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(cgst|sgst|igst|utgst)/i.test(lines[i])) {
      const numbers = numbersIn(lines[i]);
      if (numbers.length > 0) {
        total = total + numbers[numbers.length - 1];
      }
    }
  }
  if (total === 0) {
    for (let i = 0; i < lines.length; i++) {
      if (/\bgst\b/i.test(lines[i]) && !/gstin/i.test(lines[i])) {
        const numbers = numbersIn(lines[i]);
        if (numbers.length > 1) {
          total = numbers[numbers.length - 1];
        }
      }
    }
  }
  return Math.round(total * 100) / 100;
}

function fillIfEmpty(id, value) {
  const input = document.getElementById(id);
  if (value && input.value === '') {
    input.value = value;
    return true;
  }
  return false;
}

async function readReceipt() {
  const status = document.getElementById('readStatus');
  const button = document.getElementById('readReceipt');
  scanNumber = scanNumber + 1;
  const thisScan = scanNumber;
  const photo = receiptData;
  button.disabled = true;
  status.textContent = 'Reading the receipt. This can take a few seconds.';
  try {
    let text;
    if (photo.startsWith('data:application/pdf')) {
      text = await readPdf(photo);
    } else {
      text = await readPhoto(photo);
    }
    if (thisScan !== scanNumber) {
      return;
    }
    const lines = text.split('\n').filter(function (line) {
      return line.trim() !== '';
    });

    const filled = [];
    let shop = '';
    for (let i = 0; i < lines.length && shop === ''; i++) {
      if (/[a-z]{3,}/i.test(lines[i]) && !/invoice|receipt|bill|tax/i.test(lines[i])) {
        shop = lines[i].trim().slice(0, 60);
      }
    }
    if (fillIfEmpty('claimTitle', shop)) {
      filled.push('title');
    }
    const amount = findAmount(lines);
    if (document.getElementById('currency').value === 'INR' && fillIfEmpty('amount', amount > 0 ? amount.toFixed(2) : '')) {
      filled.push('amount');
    }
    const date = findDate(text);
    const dateBox = document.getElementById('date');
    if (date && (dateBox.value === '' || dateBox.value === today())) {
      dateBox.value = date;
      filled.push('date');
    }
    const gstin = findGstin(text);
    if (gstin && fillIfEmpty('gstin', gstin)) {
      filled.push('GSTIN');
    }
    const gst = findGst(lines);
    if (gst > 0 && fillIfEmpty('gstAmount', gst.toFixed(2))) {
      filled.push('GST');
    }

    const foundSomething = shop !== '' || amount > 0 || Boolean(date) || Boolean(gstin) || gst > 0;
    if (filled.length === 0 && foundSomething) {
      status.textContent = 'Read the receipt. Kept the details you already typed.';
    } else if (filled.length === 0) {
      status.textContent = 'Could not read the details. Type them in yourself.';
    } else {
      status.textContent = 'Filled the ' + filled.join(', ') + '. Check them before you submit.';
    }
  } catch (error) {
    if (thisScan === scanNumber && photo.startsWith('data:application/pdf')) {
      status.textContent = 'Could not read this PDF. Type the details in yourself. It is still attached.';
    } else if (thisScan === scanNumber) {
      status.textContent = 'Could not read the receipt. Check your connection, or type the details in.';
    }
  }
  if (thisScan === scanNumber) {
    button.disabled = false;
  }
}

function showFormParts() {
  const category = document.getElementById('category').value;
  const currency = document.getElementById('currency').value;
  const isMileage = category === 'Mileage';
  document.getElementById('amountRow').hidden = isMileage;
  document.getElementById('kilometresRow').hidden = !isMileage;
  document.getElementById('currencyNote').hidden = isMileage || currency === 'INR';
  document.getElementById('gstBox').hidden = !isMileage && currency !== 'INR';
  if (isMileage) {
    document.getElementById('gstBox').hidden = true;
    const km = Number(document.getElementById('kilometres').value);
    let text = 'Paid at ' + money(rules.mileageRate) + ' per km.';
    if (km > 0) {
      text = text + ' This claim is ' + money(km * rules.mileageRate) + '.';
    }
    document.getElementById('mileageNote').textContent = text;
  }
}

function resetForm() {
  scanNumber = scanNumber + 1;
  document.getElementById('readReceipt').disabled = false;
  document.getElementById('readStatus').textContent = '';
  document.getElementById('claimForm').reset();
  document.getElementById('date').value = today();
  document.getElementById('dropText').innerHTML = 'Drop your receipt here, or <u>browse files</u>';
  document.getElementById('drop').classList.remove('has-file');
  document.getElementById('formHeading').textContent = 'New expense claim';
  document.getElementById('cancelDraft').hidden = true;
  document.getElementById('formError').textContent = '';
  document.getElementById('readReceipt').hidden = true;
  document.getElementById('readStatus').textContent = '';
  editingId = null;
  receiptName = '';
  receiptData = '';
  showFormParts();
}

function setValue(id, value) {
  if (value === null || value === undefined) {
    document.getElementById(id).value = '';
  } else {
    document.getElementById(id).value = value;
  }
}

function editDraft(claim) {
  resetForm();
  editingId = claim.id;
  document.getElementById('formHeading').textContent = 'Edit draft ' + claim.code;
  document.getElementById('cancelDraft').hidden = false;
  document.getElementById('formDone').hidden = true;
  document.getElementById('formWarn').hidden = true;
  setValue('claimTitle', claim.title);
  setValue('category', claim.category);
  setValue('date', claim.date);
  setValue('reason', claim.reason);
  setValue('currency', claim.currency || 'INR');
  setValue('kilometres', claim.kilometres);
  setValue('gstAmount', claim.gstAmount);
  setValue('gstin', claim.gstin);
  if (claim.originalAmount > 0) {
    document.getElementById('amount').value = claim.originalAmount;
  } else {
    document.getElementById('amount').value = '';
  }
  if (claim.receiptName) {
    document.getElementById('dropText').textContent = 'Attached: ' + claim.receiptName;
    document.getElementById('drop').classList.add('has-file');
  }
  showFormParts();
  document.getElementById('claimForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('claimTitle').focus({ preventScroll: true });
}

async function saveClaim(status, confirmDuplicate) {
  const errorBox = document.getElementById('formError');
  const doneBox = document.getElementById('formDone');
  const warnBox = document.getElementById('formWarn');
  errorBox.textContent = '';
  doneBox.hidden = true;
  warnBox.hidden = true;

  const claim = {
    title: document.getElementById('claimTitle').value,
    category: document.getElementById('category').value,
    date: document.getElementById('date').value,
    amount: document.getElementById('amount').value,
    currency: document.getElementById('currency').value,
    kilometres: document.getElementById('kilometres').value,
    gstAmount: document.getElementById('gstAmount').value,
    gstin: document.getElementById('gstin').value,
    reason: document.getElementById('reason').value,
    receiptName: receiptName,
    receipt: receiptData,
    status: status,
    confirmDuplicate: confirmDuplicate === true
  };
  if (claim.category !== 'Mileage') {
    claim.kilometres = '';
  }
  if (claim.category === 'Mileage' || claim.currency !== 'INR') {
    claim.gstAmount = '';
    claim.gstin = '';
  }

  let address = '/claims';
  if (editingId) {
    address = '/claims/' + editingId;
  }

  const buttons = document.querySelectorAll('#claimForm button');
  setBusy(buttons, true);
  try {
    const result = await sendData(address, claim);
    resetForm();
    if (status === 'draft') {
      doneBox.textContent = 'Draft saved. You can finish it from Recent claims.';
    } else {
      doneBox.textContent = 'Claim submitted for ' + money(result.amount) + '. A manager will review it, then finance.';
      if (result.status === 'manager_approved') {
        doneBox.textContent = 'Claim submitted for ' + money(result.amount) + '. No other manager can review it, so it went straight to finance.';
      }
      if (result.status === 'approved') {
        doneBox.textContent = 'Claim submitted for ' + money(result.amount) + '. Nobody else can review it, so it is approved.';
      }
    }
    doneBox.hidden = false;
    if (status === 'draft') {
      showToast('Draft saved.');
    } else {
      showToast('Claim sent for ' + money(result.amount) + '.');
    }
    if (result.warning) {
      warnBox.textContent = result.warning;
      warnBox.hidden = false;
    }
    await loadClaims();
  } catch (error) {
    setBusy(buttons, false);
    if (error.status === 409 && error.data && error.data.duplicate) {
      const sure = window.confirm(error.message + '\n\nPress OK to submit it anyway, or Cancel to check it first.');
      if (sure) {
        await saveClaim(status, true);
        return;
      }
    }
    errorBox.textContent = error.message;
  }
  setBusy(buttons, false);
}

function submitClaim(event) {
  event.preventDefault();
  saveClaim('pending');
}

function saveDraft() {
  saveClaim('draft');
}

function startEmployee() {
  fillMonths();
  document.getElementById('date').value = today();
  document.getElementById('date').max = today();
  document.getElementById('month').addEventListener('change', showStats);
  document.getElementById('viewAll').addEventListener('click', toggleAll);
  document.getElementById('receipt').addEventListener('change', pickReceipt);
  document.getElementById('camera').addEventListener('change', pickReceipt);
  document.getElementById('readReceipt').addEventListener('click', readReceipt);
  document.getElementById('drop').addEventListener('dragover', dragOver);
  document.getElementById('drop').addEventListener('dragleave', dragLeave);
  document.getElementById('drop').addEventListener('drop', dropReceipt);
  document.getElementById('category').addEventListener('change', showFormParts);
  document.getElementById('currency').addEventListener('change', showFormParts);
  document.getElementById('kilometres').addEventListener('input', showFormParts);
  document.getElementById('claimForm').addEventListener('submit', submitClaim);
  document.getElementById('saveDraft').addEventListener('click', saveDraft);
  document.getElementById('cancelDraft').addEventListener('click', resetForm);
  loadRules();
  openPage();
  onLiveChange(loadClaims);
}

async function openPage() {
  await loadClaims();
  const params = new URLSearchParams(window.location.search);
  const draftId = Number(params.get('draft'));
  for (let i = 0; i < allClaims.length; i++) {
    if (allClaims[i].id === draftId && allClaims[i].status === 'draft') {
      editDraft(allClaims[i]);
    }
  }
}
