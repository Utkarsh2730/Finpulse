function passwordFieldValue(id) {
  const field = document.getElementById(id);
  return field ? field.value : '';
}

function passwordInfoFor(input) {
  const info = {};
  if (input.dataset.useMe && typeof currentUser !== 'undefined' && currentUser) {
    info.name = currentUser.name;
    info.email = currentUser.email;
    info.company = currentUser.company;
  }
  if (input.dataset.useCompany && typeof currentUser !== 'undefined' && currentUser) {
    info.company = currentUser.company;
  }
  if (input.dataset.nameField) {
    info.name = passwordFieldValue(input.dataset.nameField);
  }
  if (input.dataset.emailField) {
    info.email = passwordFieldValue(input.dataset.emailField);
  }
  if (input.dataset.companyField) {
    info.company = passwordFieldValue(input.dataset.companyField);
  }
  if (window.passwordInfo) {
    info.name = window.passwordInfo.name || info.name;
    info.email = window.passwordInfo.email || info.email;
    info.company = window.passwordInfo.company || info.company;
  }
  return info;
}

function showPasswordHint(input, hint) {
  const result = window.passwordRules.strength(input.value, passwordInfoFor(input));
  hint.textContent = result.text;
  hint.className = 'pw-hint ' + result.level;
  hint.hidden = result.level === 'none';
}

function startPasswordHints() {
  if (!window.passwordRules) {
    return;
  }
  const inputs = document.querySelectorAll('input[data-password-hint]');
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const hint = document.createElement('p');
    hint.id = input.id + 'Hint';
    hint.className = 'pw-hint';
    hint.hidden = true;
    hint.setAttribute('aria-live', 'polite');
    input.insertAdjacentElement('afterend', hint);
    input.setAttribute('aria-describedby', hint.id);
    input.addEventListener('input', function () {
      showPasswordHint(input, hint);
    });
    const form = input.form;
    if (form) {
      form.addEventListener('reset', function () {
        hint.hidden = true;
        hint.textContent = '';
      });
    }
  }
}

function passwordProblemFor(input) {
  if (!window.passwordRules) {
    return '';
  }
  return window.passwordRules.problem(input.value, passwordInfoFor(input));
}

startPasswordHints();
