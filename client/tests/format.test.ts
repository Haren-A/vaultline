import { describe, expect, it } from 'vitest';
import { formatBytes, formatRelativeTime, initialsFromEmail } from '@/lib/format';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [2_516_582, '2.4 MB'],
    [52_428_800, '50 MB'],
    [1024 ** 3, '1.0 GB'],
  ])('%d -> %s', (input, expected) => {
    expect(formatBytes(input)).toBe(expected);
  });

  it('handles invalid input', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  it.each([
    [new Date('2026-12-03T11:59:40Z'), 'just now'],
    [new Date('2026-12-03T11:57:00Z'), '3 minutes ago'],
    [new Date('2026-12-03T09:00:00Z'), '3 hours ago'],
    [new Date('2026-12-02T12:00:00Z'), 'yesterday'],
    [new Date('2026-12-05T12:00:00Z'), 'in 2 days'],
  ])('%s -> %s', (date, expected) => {
    expect(formatRelativeTime(date, now)).toBe(expected);
  });
});

describe('initialsFromEmail', () => {
  it.each([
    ['alice@example.com', 'AL'],
    ['bob.martin@example.com', 'BM'],
    ['x@example.com', 'X'],
    ['@example.com', '?'],
  ])('%s -> %s', (email, expected) => {
    expect(initialsFromEmail(email)).toBe(expected);
  });
});
