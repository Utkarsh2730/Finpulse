const message = document.getElementById('message');

function showError(text) {
  message.textContent = text;
  message.className = 'message';
}

function showInfo(text) {
  message.textContent = text;
  message.className = 'message info';
}

async function post(address, body) {
  let response;
  try {
    response = await fetch('/api' + address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (error) {
    throw new Error('Could not reach Finpulse. Check your connection and try again.');
  }
  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = { error: 'Something went wrong. Try again.' };
  }
  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong. Try again.');
  }
  return data;
}

async function askForLink(event) {
  event.preventDefault();
  const email = document.getElementById('email').value.trim();
  if (!email.includes('@')) {
    showError('Enter your work email.');
    return;
  }
  try {
    await post('/password/forgot', { email: email });
    showInfo('If ' + email + ' has a Finpulse account, a link is on its way. It works for 1 hour.');
  } catch (error) {
    showError('Could not reach Finpulse. Check your connection and try again.');
  }
}

const token = new URLSearchParams(window.location.search).get('token') || '';

async function checkLink() {
  if (!token) {
    document.getElementById('heading').textContent = 'This link does not work';
    document.getElementById('intro').textContent = 'This page needs the link from your email. Ask for a new one below.';
    document.getElementById('newLink').hidden = false;
    return;
  }
  try {
    const response = await fetch('/api/password/token?token=' + encodeURIComponent(token));
    const data = await response.json();
    if (!response.ok) {
      document.getElementById('heading').textContent = 'This link does not work';
      document.getElementById('intro').textContent = data.error;
      document.getElementById('newLink').hidden = false;
      return;
    }
    window.passwordInfo = { name: data.name, email: data.email, company: data.company };
    if (data.kind === 'invite') {
      document.getElementById('heading').textContent = 'Welcome to Finpulse, ' + data.name.split(' ')[0];
      document.getElementById('intro').textContent = 'Set a password for ' + data.email + ' to finish joining your team.';
    } else {
      document.getElementById('intro').textContent = 'Choose a new password for ' + data.email + '.';
    }
    document.getElementById('setFields').hidden = false;
    document.getElementById('setButton').hidden = false;
    document.getElementById('password').focus();
  } catch (error) {
    document.getElementById('intro').textContent = 'Could not reach Finpulse. Check your connection and refresh.';
  }
}

async function savePassword(event) {
  event.preventDefault();
  const password = document.getElementById('password').value;
  const problem = window.passwordRules ? window.passwordRules.problem(password, window.passwordInfo || {}) : (password.length < 8 ? 'Use at least 8 characters.' : '');
  if (problem) {
    showError(problem);
    return;
  }
  if (password !== document.getElementById('again').value) {
    showError('The two passwords are different.');
    return;
  }
  try {
    await post('/password/set', { token: token, password: password });
    document.getElementById('setFields').hidden = true;
    document.getElementById('setButton').hidden = true;
    message.className = 'message info';
    message.innerHTML = 'Your password is saved. <a href="sign-in.html">Sign in now</a>';
  } catch (error) {
    showError(error.message);
  }
}

if (document.body.dataset.page === 'forgot') {
  document.getElementById('forgotForm').addEventListener('submit', askForLink);
} else {
  document.getElementById('setForm').addEventListener('submit', savePassword);
  checkLink();
}
