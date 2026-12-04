export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  hint: string;
}

const COMMON = [
  'password',
  'qwerty',
  'letmein',
  'welcome',
  'admin',
  'iloveyou',
  'monkey',
  'dragon',
  '123456',
  'abc123',
];

/**
 * A dependency-free estimate: length matters most, then variety; common words and repeats cost.
 * The server enforces only the 12-character minimum (NIST 800-63B); this meter guides users.
 */
export function passwordStrength(password: string, email = ''): Strength {
  if (password.length < 12) {
    return { score: 0, label: 'Too short', hint: `${12 - password.length} more characters needed` };
  }
  let points = 0;
  points += Math.min(4, Math.floor((password.length - 8) / 4));
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) =>
    r.test(password),
  ).length;
  points += classes - 1;
  const lower = password.toLowerCase();
  if (COMMON.some((w) => lower.includes(w))) points -= 2;
  const local = email.split('@')[0]?.toLowerCase();
  if (local && local.length >= 3 && lower.includes(local)) points -= 2;
  if (/(.)\1{3,}/.test(password)) points -= 1;
  if (new Set(password).size < 6) points -= 2;

  if (points <= 1)
    return { score: 1, label: 'Weak', hint: 'Add more words or mix in numbers and symbols' };
  if (points <= 3)
    return { score: 2, label: 'Fair', hint: 'Longer is stronger: try a short sentence' };
  if (points <= 5) return { score: 3, label: 'Good', hint: 'Good password' };
  return { score: 4, label: 'Strong', hint: 'Strong password' };
}
