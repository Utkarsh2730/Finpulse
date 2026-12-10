(function (root) {
  const MIN_LENGTH = 8;
  const MAX_LENGTH = 128;

  const COMMON = [
    'password', 'passw0rd', 'passcode', 'passport', 'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbn', 'zxcvbnm',
    'qazwsx', 'abcdef', 'abcdefgh', 'abc', 'letmein', 'welcome', 'admin', 'administrator', 'login', 'iloveyou',
    'monkey', 'dragon', 'sunshine', 'princess', 'football', 'cricket', 'baseball', 'superman', 'batman', 'starwars',
    'master', 'shadow', 'michael', 'jordan', 'hello', 'freedom', 'whatever', 'trustno', 'secret', 'computer',
    'internet', 'samsung', 'apple', 'google', 'facebook', 'instagram', 'whatsapp', 'india', 'bharat', 'hindustan',
    'mumbai', 'delhi', 'bangalore', 'bengaluru', 'chennai', 'kolkata', 'hyderabad', 'pune', 'krishna', 'ganesh',
    'shiva', 'sairam', 'jaimatadi', 'omsairam', 'jaishriram', 'love', 'lovely', 'killer', 'pokemon', 'naruto',
    'flower', 'summer', 'winter', 'spring', 'autumn', 'monday', 'friday', 'sunday', 'january', 'december',
    'company', 'office', 'finance', 'account', 'accounts', 'money', 'salary', 'expense', 'expenses', 'test',
    'tester', 'testing', 'demo', 'default', 'changeme', 'temp', 'temppass', 'newpass', 'mypass', 'mypassword',
    'user', 'guest', 'root', 'manager', 'employee', 'boss', 'family', 'mother', 'father', 'baby',
    'angel', 'blessed', 'happy', 'smile', 'pass', 'finpulse', 'ubhar', 'india', 'cheese', 'chocolate',
    'football', 'soccer', 'hockey', 'charlie', 'thomas', 'ashley', 'jessica', 'daniel', 'andrew', 'matrix'
  ];

  const ROWS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1qaz2wsx3edc'];

  const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i' };

  function letters(text) {
    let out = '';
    const lower = String(text || '').toLowerCase();
    for (let i = 0; i < lower.length; i++) {
      const ch = lower[i];
      if (LEET[ch] && /[a-z]/.test(lower.slice(i - 1, i)) && /[a-z]/.test(lower.slice(i + 1, i + 2))) {
        out += LEET[ch];
      } else if (/[a-z]/.test(ch)) {
        out += ch;
      }
    }
    return out;
  }

  function isRun(text, shortest) {
    const lower = text.toLowerCase();
    if (lower.length < (shortest || 4)) {
      return false;
    }
    for (let i = 0; i < ROWS.length; i++) {
      const row = ROWS[i];
      const back = row.split('').reverse().join('');
      if (row.includes(lower) || back.includes(lower)) {
        return true;
      }
    }
    return false;
  }

  function personalParts(info) {
    const parts = [];
    const add = function (value) {
      const word = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (word.length >= 3 && !parts.includes(word)) {
        parts.push(word);
      }
    };
    if (info) {
      String(info.name || '').split(/\s+/).forEach(add);
      add(String(info.email || '').split('@')[0]);
      String(String(info.email || '').split('@')[0]).split(/[._-]+/).forEach(add);
      String(info.company || '').split(/\s+/).forEach(add);
      add(info.company);
    }
    return parts;
  }

  function problem(password, info) {
    const text = String(password || '');
    if (text.length < MIN_LENGTH) {
      return 'Use at least ' + MIN_LENGTH + ' characters.';
    }
    if (text.length > MAX_LENGTH) {
      return 'Use at most ' + MAX_LENGTH + ' characters.';
    }
    const lower = text.toLowerCase();
    if (/^(.)\1+$/.test(lower)) {
      return 'Do not repeat one character.';
    }
    if (/^\d+$/.test(text)) {
      return 'Use more than numbers.';
    }
    const plain = lower.replace(/[^a-z0-9]/g, '');
    const groups = plain.match(/[a-z]+|[0-9]+/g) || [];
    const allRuns = groups.every(function (group) {
      return (/^[0-9]+$/.test(group) && group.length <= 3) || isRun(group, 3);
    });
    if (isRun(plain) || isRun(lower) || allRuns) {
      return 'Do not use a keyboard or number run like 12345678 or qwerty.';
    }
    const core = letters(text);
    const lettersOnly = lower.replace(/[^a-z]/g, '');
    const parts = personalParts(info);
    for (let i = 0; i < parts.length; i++) {
      const partLetters = letters(parts[i]);
      const lettersMatch = partLetters.length >= 3 && (core.includes(partLetters) || lettersOnly.includes(partLetters));
      if (plain.includes(parts[i]) || lettersMatch) {
        return 'Do not use your name, email or company name in it.';
      }
    }
    if (core === '' || COMMON.includes(core) || COMMON.includes(lettersOnly) || COMMON.includes(lower) || COMMON.includes(plain)) {
      return 'This is a common password. Pick something harder to guess.';
    }
    const words = core.match(/[a-z]+/g) || [];
    if (words.length === 1 && core.length <= 4) {
      return 'Add more letters. A few words in a row works well.';
    }
    return '';
  }

  function strength(password, info) {
    const text = String(password || '');
    if (text === '') {
      return { level: 'none', text: '' };
    }
    const issue = problem(text, info);
    if (issue) {
      return { level: 'weak', text: 'Weak. ' + issue };
    }
    let kinds = 0;
    if (/[a-z]/.test(text)) kinds++;
    if (/[A-Z]/.test(text)) kinds++;
    if (/\d/.test(text)) kinds++;
    if (/[^A-Za-z0-9]/.test(text)) kinds++;
    const words = text.trim().split(/\s+/).length;
    if (text.length >= 14 || (text.length >= 12 && kinds >= 2) || words >= 3) {
      return { level: 'strong', text: 'Strong password.' };
    }
    return { level: 'okay', text: 'Okay. A longer password, or a few words in a row, is stronger.' };
  }

  const api = { problem: problem, strength: strength, MIN_LENGTH: MIN_LENGTH, MAX_LENGTH: MAX_LENGTH };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.passwordRules = api;
  }
})(this);
