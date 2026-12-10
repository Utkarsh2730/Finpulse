const QR_SCRIPT = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';

function roleText(me) {
  let text = 'Employee';
  if (me.role === 'manager') {
    text = 'Manager';
  }
  if (me.role === 'finance') {
    text = 'Finance manager';
  }
  if (me.role === 'admin') {
    text = 'Company admin';
  } else if (me.isAdmin) {
    text = text + ' and company admin';
  }
  return text + ' at ' + me.company;
}

function showTwoStep(on) {
  document.getElementById('twoStepOn').hidden = !on;
  document.getElementById('twoStepOff').hidden = !on;
  document.getElementById('twoStepStartRow').hidden = on;
  document.getElementById('twoStepSetup').hidden = true;
  if (on) {
    document.getElementById('twoStepNote').textContent = 'Finpulse asks for a code from your authenticator app each time you sign in.';
  }
}

function loadQr() {
  return new Promise(function (resolve, reject) {
    if (window.qrcode) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = QR_SCRIPT;
    script.addEventListener('load', resolve);
    script.addEventListener('error', reject);
    document.head.appendChild(script);
  });
}

async function startTwoStep() {
  const errorBox = document.getElementById('twoStepError');
  errorBox.textContent = '';
  try {
    const data = await sendData('/me/twostep/start', {});
    document.getElementById('secretText').textContent = data.secret.match(/.{1,4}/g).join(' ');
    document.getElementById('twoStepSetup').hidden = false;
    document.getElementById('twoStepStartRow').hidden = true;
    const box = document.getElementById('qrBox');
    box.innerHTML = '';
    try {
      await loadQr();
      const qr = window.qrcode(0, 'M');
      qr.addData(data.link);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (error) {
      box.textContent = 'Could not draw the code. Type the key into your app instead.';
    }
    document.getElementById('twoStepCode').focus();
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function turnOnTwoStep(event) {
  event.preventDefault();
  const errorBox = document.getElementById('twoStepError');
  const doneBox = document.getElementById('twoStepDone');
  errorBox.textContent = '';
  doneBox.hidden = true;
  try {
    await sendData('/me/twostep/on', { code: document.getElementById('twoStepCode').value });
    showTwoStep(true);
    doneBox.textContent = 'Two-step sign-in is on. Keep your phone with you when you sign in.';
    doneBox.hidden = false;
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function turnOffTwoStep(event) {
  event.preventDefault();
  const errorBox = document.getElementById('twoStepError');
  const doneBox = document.getElementById('twoStepDone');
  errorBox.textContent = '';
  doneBox.hidden = true;
  try {
    await sendData('/me/twostep/off', { password: document.getElementById('offPassword').value });
    document.getElementById('twoStepOff').reset();
    showTwoStep(false);
    doneBox.textContent = 'Two-step sign-in is off.';
    doneBox.hidden = false;
  } catch (error) {
    errorBox.textContent = error.message;
  }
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

function startAccount(me) {
  document.getElementById('accountRole').textContent = roleText(me);
  showTwoStep(me.twoStep);
  document.getElementById('twoStepStart').addEventListener('click', startTwoStep);
  document.getElementById('twoStepSetup').addEventListener('submit', turnOnTwoStep);
  document.getElementById('twoStepOff').addEventListener('submit', turnOffTwoStep);
  document.getElementById('passwordCard').addEventListener('submit', changeMyPassword);
}
