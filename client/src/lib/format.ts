const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 2516582 -> "2.4 MB". Uses 1024 steps, one decimal under 10, none above. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value < 10 ? 1 : 0;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "3 minutes ago", "in 2 days", "just now". */
export function formatRelativeTime(date: Date | string | number, now: Date = new Date()): string {
  const target = new Date(date);
  const diffSeconds = Math.round((target.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 45) return 'just now';
  for (const [unit, seconds] of STEPS) {
    if (abs >= seconds) return rtf.format(Math.round(diffSeconds / seconds), unit);
  }
  return rtf.format(Math.round(diffSeconds / 60), 'minute');
}

const exact = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

/** "Dec 3, 2026, 9:41 AM" — shown in tooltips next to relative times. */
export function formatExactTime(date: Date | string | number): string {
  return exact.format(new Date(date));
}

/** "alice@example.com" -> "AL"; "alice.smith@x.io" -> "AS". */
export function initialsFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters =
    parts.length >= 2 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : local.slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** "alice.smith@x.io" -> "Alice". Used for friendly greetings only; never for identity. */
export function firstNameFromEmail(email: string): string {
  const first = (email.split('@')[0] ?? '').split(/[._-]+/).find(Boolean) ?? '';
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : email;
}
