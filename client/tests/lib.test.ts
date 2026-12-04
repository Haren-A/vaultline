import { describe, expect, it } from 'vitest';
import { describeAudit, isAlarming } from '@/lib/describe-audit';
import { safeReturnPath } from '@/lib/return-path';
import { shareSummary } from '@/lib/share-summary';
import { describeAgent } from '@/lib/user-agent';
import { fileKind } from '@/lib/file-kind';
import { firstNameFromEmail, formatBytes, initialsFromEmail } from '@/lib/format';
import { filenameFromDisposition, buildUrl } from '@/api/client';
import { passwordStrength } from '@/features/auth/password-strength';
import { createSseParser } from '@/features/notifications/use-notification-stream';
import type { SseEvent } from '@/features/notifications/use-notification-stream';
import { notificationTarget } from '@/features/notifications/notification-target';
import type { AuditEntry } from '@/api/types';

const alice = { id: 'u-alice', email: 'alice@demo.test' };

const entry = (over: Partial<AuditEntry>): AuditEntry => ({
  id: 'a1',
  action: 'FILE_UPLOAD',
  result: 'ALLOWED',
  actor: 'u-alice',
  actorEmail: 'alice@demo.test',
  file: 'f1',
  fileName: 'Exam.pdf',
  fileOwner: 'u-alice',
  targetUser: null,
  targetEmail: null,
  ip: '127.0.0.1',
  userAgent: null,
  meta: {},
  requestId: null,
  createdAt: new Date().toISOString(),
  ...over,
});

describe('describeAudit', () => {
  it('writes from the viewer’s side', () => {
    expect(describeAudit(entry({}), alice)).toBe('You uploaded Exam.pdf (encrypted)');
    expect(
      describeAudit(
        entry({
          action: 'SHARE_GRANT',
          targetUser: 'u-bob',
          targetEmail: 'bob@demo.test',
          meta: { level: 'DOWNLOAD' },
        }),
        alice,
      ),
    ).toBe('You shared Exam.pdf with bob@demo.test (DOWNLOAD)');
    expect(
      describeAudit(
        entry({
          action: 'SHARE_REVOKE',
          actor: 'u-alice',
          targetUser: 'u-bob',
          targetEmail: 'bob@demo.test',
        }),
        {
          id: 'u-bob',
          email: 'bob@demo.test',
        },
      ),
    ).toBe('alice@demo.test revoked your access to Exam.pdf');
  });

  it('describes blocked attempts on the owner’s file without leaking more than needed', () => {
    const denied = entry({
      action: 'ACCESS_DENIED',
      result: 'DENIED',
      actor: 'u-charlie',
      actorEmail: 'charlie@demo.test',
      meta: { reason: 'NO_PERMISSION' },
    });
    expect(describeAudit(denied, alice)).toBe('Blocked: charlie@demo.test tried to open your file');
    expect(describeAudit({ ...denied, meta: { reason: 'VIEW_ONLY' } }, alice)).toBe(
      'Blocked: charlie@demo.test tried to download your file',
    );
    expect(describeAudit({ ...denied, file: null, fileName: null, fileOwner: null }, alice)).toBe(
      'Blocked: charlie@demo.test was denied access to an admin area',
    );
    expect(isAlarming(denied)).toBe(true);
    expect(isAlarming(entry({}))).toBe(false);
  });

  it('covers every security event with a readable sentence', () => {
    const cases: [Partial<AuditEntry>, RegExp][] = [
      [
        {
          action: 'LOGIN_FAILED',
          result: 'DENIED',
          actor: null,
          actorEmail: null,
          meta: { email: 'x@y.z' },
        },
        /Failed sign-in for x@y\.z/,
      ],
      [{ action: 'ACCOUNT_LOCKED', result: 'DENIED' }, /locked after repeated failed sign-ins/],
      [{ action: 'TOKEN_REUSE', result: 'DENIED' }, /reused session token/],
      [
        {
          action: 'UPLOAD_REJECTED',
          result: 'DENIED',
          meta: { reason: 'TOO_LARGE', fileName: 'big.zip' },
        },
        /big\.zip .*too large/,
      ],
      [
        { action: 'UPLOAD_REJECTED', result: 'DENIED', meta: { reason: 'UNSUPPORTED_TYPE' } },
        /file type not allowed/,
      ],
      [{ action: 'INTEGRITY_FAILURE', result: 'DENIED' }, /was modified and was not sent/],
      [
        { action: 'RATE_LIMITED', result: 'DENIED', actorEmail: null, actor: null },
        /too many requests from 127\.0\.0\.1/,
      ],
      [{ action: 'FILE_RENAME', meta: { from: 'Old.pdf' } }, /renamed Old\.pdf to Exam\.pdf/],
      [
        { action: 'USER_DISABLED', targetEmail: 'bob@demo.test', targetUser: 'u-bob' },
        /You disabled bob@demo\.test/,
      ],
      [{ action: 'SOMETHING_NEW' }, /You: SOMETHING_NEW/],
    ];
    for (const [over, expected] of cases)
      expect(describeAudit(entry(over), alice)).toMatch(expected);
  });
});

describe('safeReturnPath', () => {
  it.each([
    ['/files?q=exam', '/files?q=exam'],
    [null, '/'],
    ['https://evil.example', '/'],
    ['//evil.example/x', '/'],
    ['/\\evil.example', '/'],
    ['/sign-in?next=/files', '/'],
    ['javascript:alert(1)', '/'],
  ])('%s → %s', (input, expected) => expect(safeReturnPath(input)).toBe(expected));
});

describe('shareSummary', () => {
  it('states level and expiry in plain words', () => {
    expect(shareSummary('bob@demo.test', 'VIEW', null)).toBe(
      'bob can view (no download), with no expiry',
    );
    expect(shareSummary('bob@demo.test', 'DOWNLOAD', new Date('2027-01-12T12:00:00Z'))).toMatch(
      /^bob can view and download until Jan 12, 2027$/,
    );
  });
});

describe('filenameFromDisposition', () => {
  it('prefers the RFC 5987 name, falls back to the plain one', () => {
    expect(
      filenameFromDisposition(
        `attachment; filename="Exam.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9.pdf`,
      ),
    ).toBe('Résumé.pdf');
    expect(filenameFromDisposition('attachment; filename="Exam.pdf"')).toBe('Exam.pdf');
    expect(
      filenameFromDisposition(`attachment; filename*=UTF-8''%E0%A4%A; filename="safe.pdf"`),
    ).toBe('safe.pdf');
    expect(filenameFromDisposition(null)).toBeNull();
  });

  it('builds query strings without empty values', () => {
    expect(buildUrl('/api/files', { q: 'exam', page: 2, type: '', sort: undefined })).toBe(
      '/api/files?q=exam&page=2',
    );
    expect(buildUrl('/api/files')).toBe('/api/files');
  });
});

describe('passwordStrength', () => {
  it('requires 12 characters, then rewards length and variety', () => {
    expect(passwordStrength('short').label).toBe('Too short');
    expect(passwordStrength('aaaaaaaaaaaa').score).toBeLessThanOrEqual(1);
    expect(passwordStrength('password1234').score).toBeLessThanOrEqual(1);
    expect(passwordStrength('Correct-Horse-Battery-Staple-42').label).toBe('Strong');
  });

  it('penalises passwords built from the email name', () => {
    const withName = passwordStrength('alice-was-here-2026', 'alice@demo.test');
    const without = passwordStrength('maple-was-here-2026', 'alice@demo.test');
    expect(withName.score).toBeLessThan(without.score);
  });
});

describe('createSseParser', () => {
  it('handles events split across chunks, comments and CRLF', () => {
    const events: SseEvent[] = [];
    const feed = createSseParser((e) => events.push(e));
    feed(': keep-alive\n\n');
    feed('event: notification\ndata: {"a":');
    feed('1}\r\n\r\nevent: signed-out\ndata: {}\n\n');
    feed('data: line one\ndata: line two\n\n');
    expect(events).toEqual([
      { event: 'notification', data: '{"a":1}' },
      { event: 'signed-out', data: '{}' },
      { event: 'message', data: 'line one\nline two' },
    ]);
  });
});

describe('notificationTarget', () => {
  it('sends owners to their file and recipients to their shared list', () => {
    expect(notificationTarget({ type: 'SECURITY_ALERT', file: 'f1' })).toBe('/files?open=f1');
    expect(notificationTarget({ type: 'FILE_DOWNLOADED', file: 'f1' })).toBe('/files?open=f1');
    expect(notificationTarget({ type: 'SHARE_RECEIVED', file: 'f1' })).toBe('/shared?open=f1');
    expect(notificationTarget({ type: 'ACCESS_REVOKED', file: 'f1' })).toBe('/shared');
    expect(notificationTarget({ type: 'SHARE_RECEIVED', file: null })).toBeNull();
  });
});

describe('small formatters', () => {
  it('describes devices, kinds, names and sizes', () => {
    expect(
      describeAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
      ),
    ).toEqual({
      label: 'Safari on macOS',
      mobile: false,
    });
    expect(
      describeAgent('Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36'),
    ).toEqual({ label: 'Chrome on Android', mobile: true });
    expect(describeAgent('curl/8.5.0').label).toBe('curl');
    expect(describeAgent(null).label).toBe('Unknown device');
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(fileKind('image/png')).toBe('image');
    expect(fileKind('application/x-unknown')).toBe('other');
    expect(firstNameFromEmail('alice.smith@x.io')).toBe('Alice');
    expect(firstNameFromEmail('@x.io')).toBe('@x.io');
    expect(initialsFromEmail('alice.smith@x.io')).toBe('AS');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });
});
