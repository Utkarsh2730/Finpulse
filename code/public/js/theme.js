function pickedTheme() {
  try {
    return localStorage.getItem('finpulse.theme') || 'system';
  } catch (error) {
    return 'system';
  }
}

function applyTheme() {
  let theme = pickedTheme();
  if (theme === 'system') {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
}

applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

function loadFont() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap';
  document.head.appendChild(link);
}

if (document.readyState === 'complete') {
  loadFont();
} else {
  window.addEventListener('load', loadFont);
}
