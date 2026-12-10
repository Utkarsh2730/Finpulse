const signInForm = document.getElementById('signInForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const rememberBox = document.getElementById('remember');
const showButton = document.getElementById('showPassword');
const message = document.getElementById('message');
const signInButton = document.querySelector('.submit');

function showError(text) {
  message.textContent = text;
  message.className = 'message';
}

function showInfo(text) {
  message.textContent = text;
  message.className = 'message info';
}

function togglePassword() {
  if (passwordInput.type === 'password') {
    passwordInput.type = 'text';
    showButton.textContent = 'Hide';
  } else {
    passwordInput.type = 'password';
    showButton.textContent = 'Show';
  }
}

function contactSupport(event) {
  event.preventDefault();
  showInfo("Your company's Finpulse admin can check your account and reset your password.");
}

async function signIn(event) {
  event.preventDefault();

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (email === '' || password === '') {
    showError('Enter your work email and password.');
    return;
  }

  showError('');
  signInButton.disabled = true;

  try {
    const response = await fetch('/api/signin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        password: password,
        remember: rememberBox.checked
      })
    });
    const data = await response.json();

    if (!response.ok) {
      showError(data.error);
      signInButton.disabled = false;
      return;
    }

    if (data.needsCode) {
      signInForm.hidden = true;
      document.getElementById('codeForm').hidden = false;
      document.getElementById('code').focus();
      return;
    }

    goToPortal(data);
  } catch (error) {
    showError('Could not reach Finpulse. Check your connection and try again.');
    signInButton.disabled = false;
  }
}

function goToPortal(data) {
  localStorage.setItem('finpulse.profile', JSON.stringify(data));
  window.location.href = data.role + '.html';
}

async function sendCode(event) {
  event.preventDefault();
  const codeMessage = document.getElementById('codeMessage');
  const button = document.getElementById('codeButton');
  const code = document.getElementById('code').value.trim();
  codeMessage.textContent = '';
  if (!/^\d{6}$/.test(code)) {
    codeMessage.textContent = 'Type the 6 digits from your app.';
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch('/api/signin/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code })
    });
    const data = await response.json();
    if (!response.ok) {
      codeMessage.textContent = data.error;
      button.disabled = false;
      return;
    }
    goToPortal(data);
  } catch (error) {
    codeMessage.textContent = 'Could not reach Finpulse. Check your connection and try again.';
    button.disabled = false;
  }
}

showButton.addEventListener('click', togglePassword);
document.getElementById('codeForm').addEventListener('submit', sendCode);
document.getElementById('support').addEventListener('click', contactSupport);
signInForm.addEventListener('submit', signIn);

async function skipIfSignedIn() {
  try {
    const response = await fetch('/api/session');
    const data = await response.json();
    if (data.signedIn) {
      goToPortal(data.user);
    }
  } catch (error) {
    return;
  }
}

skipIfSignedIn();
