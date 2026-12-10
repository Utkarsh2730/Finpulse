let installEvent = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  });
}

function closeMenu() {
  document.body.classList.remove('menu-open');
}

function addMenuButton() {
  const topbar = document.querySelector('.topbar');
  const sidebar = document.querySelector('.sidebar');
  if (!topbar || !sidebar) {
    return;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'menu-button';
  button.setAttribute('aria-label', 'Open the menu');
  button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  button.addEventListener('click', function (event) {
    event.stopPropagation();
    document.body.classList.toggle('menu-open');
  });
  topbar.insertBefore(button, topbar.firstChild);

  const shade = document.createElement('div');
  shade.className = 'menu-shade';
  shade.addEventListener('click', closeMenu);
  document.body.appendChild(shade);

  const links = sidebar.querySelectorAll('a');
  for (let i = 0; i < links.length; i++) {
    links[i].addEventListener('click', closeMenu);
  }
}

function showInstallCards() {
  const card = document.getElementById('installCard');
  const iosCard = document.getElementById('iosInstall');
  const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (card) {
    card.hidden = !installEvent || installed;
  }
  if (iosCard) {
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    iosCard.hidden = !isIos || installed;
  }
}

window.addEventListener('beforeinstallprompt', function (event) {
  event.preventDefault();
  installEvent = event;
  showInstallCards();
});

window.addEventListener('appinstalled', function () {
  installEvent = null;
  showInstallCards();
});

function startThemePicker() {
  const choices = document.querySelectorAll('input[name="theme"]');
  for (let i = 0; i < choices.length; i++) {
    choices[i].checked = choices[i].value === pickedTheme();
    choices[i].addEventListener('change', function () {
      try {
        localStorage.setItem('finpulse.theme', choices[i].value);
      } catch (error) {
        return;
      }
      applyTheme();
    });
  }
}

function startInstallButton() {
  const button = document.getElementById('installButton');
  if (!button) {
    return;
  }
  button.addEventListener('click', async function () {
    if (!installEvent) {
      return;
    }
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    showInstallCards();
  });
}

function startPullToRefresh() {
  const installed = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!installed || !document.querySelector('.sidebar')) {
    return;
  }
  const hint = document.createElement('div');
  hint.className = 'pull-hint';
  hint.textContent = 'Pull to refresh';
  document.body.appendChild(hint);
  let startY = null;
  let pulled = 0;

  document.addEventListener('touchstart', function (event) {
    if (window.scrollY === 0 && !document.body.classList.contains('menu-open')) {
      startY = event.touches[0].clientY;
    } else {
      startY = null;
    }
  }, { passive: true });

  document.addEventListener('touchmove', function (event) {
    if (startY === null) {
      return;
    }
    pulled = event.touches[0].clientY - startY;
    if (pulled > 10) {
      hint.classList.add('show');
      hint.style.transform = 'translate(-50%, ' + Math.min(pulled / 2, 60) + 'px)';
      if (pulled > 90) {
        hint.textContent = 'Let go to refresh';
      } else {
        hint.textContent = 'Pull to refresh';
      }
    }
  }, { passive: true });

  document.addEventListener('touchend', function () {
    if (startY !== null && pulled > 90) {
      hint.textContent = 'Refreshing...';
      window.location.reload();
      return;
    }
    hint.classList.remove('show');
    hint.style.transform = '';
    startY = null;
    pulled = 0;
  });
}

function fitStatValues() {
  const values = document.querySelectorAll('.stat-value');
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    value.style.fontSize = '';
    let size = parseFloat(window.getComputedStyle(value).fontSize);
    while (value.scrollWidth > value.clientWidth && size > 12) {
      size = size - 1;
      value.style.fontSize = size + 'px';
    }
  }
}

function startFittingStats() {
  const groups = document.querySelectorAll('.stats');
  if (groups.length === 0) {
    return;
  }
  const watcher = new MutationObserver(fitStatValues);
  for (let i = 0; i < groups.length; i++) {
    watcher.observe(groups[i], { childList: true, characterData: true, subtree: true });
  }
  window.addEventListener('resize', fitStatValues);
  fitStatValues();
}

function isTypingField(element) {
  if (!element) {
    return false;
  }
  if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') {
    return true;
  }
  if (element.tagName !== 'INPUT') {
    return false;
  }
  const skip = ['checkbox', 'radio', 'file', 'button', 'submit', 'range'];
  return !skip.includes(element.type);
}

function startTypingMode() {
  document.addEventListener('focusin', function (event) {
    if (isTypingField(event.target)) {
      document.body.classList.add('typing');
    }
  });
  document.addEventListener('focusout', function () {
    setTimeout(function () {
      if (!isTypingField(document.activeElement)) {
        document.body.classList.remove('typing');
      }
    }, 100);
  });
}

addMenuButton();
startTypingMode();
startFittingStats();
startPullToRefresh();
startThemePicker();
startInstallButton();
showInstallCards();
