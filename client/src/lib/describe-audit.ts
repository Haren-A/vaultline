import type { AuditEntry } from '@/api/types';

export interface Viewer {
  id: string;
  email: string;
}

const who = (email: string | null, viewer: Viewer, id: string | null) =>
  id === viewer.id || (email && email === viewer.email) ? 'You' : (email ?? 'Someone');
const whom = (email: string | null, viewer: Viewer, id: string | null) =>
  id === viewer.id || (email && email === viewer.email) ? 'you' : (email ?? 'someone');
const level = (meta: Record<string, unknown>) => (meta.level === 'DOWNLOAD' ? 'DOWNLOAD' : 'VIEW');
const file = (e: AuditEntry) => e.fileName ?? 'a file';

/**
 * Plain-language sentence for an audit entry, written from the viewer's side:
 * “You shared Exam.pdf with bob (VIEW)”, “alice revoked your access to Exam.pdf”,
 * “Blocked: charlie tried to open your file”.
 */
export function describeAudit(e: AuditEntry, viewer: Viewer): string {
  const actor = who(e.actorEmail, viewer, e.actor);
  const target = whom(e.targetEmail, viewer, e.targetUser);
  const yours = e.fileOwner === viewer.id;
  const theFile = yours && actor !== 'You' ? `your file ${file(e)}` : file(e);
  const m = e.meta ?? {};
  const reason = typeof m.reason === 'string' ? m.reason : '';

  switch (e.action) {
    case 'REGISTER':
      return `${actor === 'You' ? 'You' : actor} created an account`;
    case 'LOGIN_SUCCESS':
      return `${actor} signed in`;
    case 'LOGIN_FAILED':
      return `Failed sign-in for ${e.actorEmail ?? (typeof m.email === 'string' ? m.email : 'an account')}`;
    case 'ACCOUNT_LOCKED':
      return `${e.actorEmail ?? 'An account'} was locked after repeated failed sign-ins`;
    case 'LOGOUT':
      return `${actor} signed out`;
    case 'TOKEN_REUSE':
      return `Blocked: a stolen or reused session token for ${e.actorEmail ?? 'an account'} — all its sessions were ended`;
    case 'PASSWORD_CHANGED':
      return `${actor} changed ${actor === 'You' ? 'your' : 'their'} password`;
    case 'SESSION_REVOKED':
      return `${actor} signed out a session`;
    case 'FILE_UPLOAD':
      return `${actor} uploaded ${file(e)} (encrypted)`;
    case 'UPLOAD_REJECTED': {
      const why =
        reason === 'TOO_LARGE'
          ? 'too large'
          : reason === 'QUOTA_EXCEEDED'
            ? 'storage limit reached'
            : 'file type not allowed';
      const name = typeof m.fileName === 'string' ? ` ${m.fileName}` : '';
      return `Upload${name} by ${whom(e.actorEmail, viewer, e.actor)} was rejected: ${why}`;
    }
    case 'FILE_DOWNLOAD':
      return `${actor} downloaded ${theFile}`;
    case 'FILE_VIEW':
      return `${actor} opened ${theFile} in the viewer`;
    case 'FILE_RENAME':
      return `${actor} renamed ${typeof m.from === 'string' ? m.from : 'a file'} to ${file(e)}`;
    case 'FILE_DELETE':
      return `${actor} deleted ${theFile}`;
    case 'SHARE_GRANT':
      return `${actor} shared ${theFile} with ${target} (${level(m)})`;
    case 'SHARE_UPDATE':
      return `${actor} changed ${target === 'you' ? 'your' : `${target}’s`} access to ${file(e)} to ${level(m)}`;
    case 'SHARE_REVOKE':
      return `${actor} revoked ${target === 'you' ? 'your' : `${target}’s`} access to ${file(e)}`;
    case 'ACCESS_DENIED': {
      if (!e.file)
        return `Blocked: ${actor === 'You' ? 'you were' : `${actor} was`} denied access to an admin area`;
      const verb = reason === 'VIEW_ONLY' ? 'download' : reason === 'NOT_OWNER' ? 'change' : 'open';
      const subject = actor === 'You' ? 'you' : actor;
      return `Blocked: ${subject} tried to ${verb} ${yours && actor !== 'You' ? 'your file' : file(e)}${reason === 'SHARE_EXPIRED' ? ' (share expired)' : ''}`;
    }
    case 'INTEGRITY_FAILURE':
      return `Integrity check failed for ${file(e)}: the stored file was modified and was not sent`;
    case 'RATE_LIMITED':
      return `Blocked: too many requests from ${e.actorEmail ?? e.ip ?? 'a client'}`;
    case 'USER_DISABLED':
      return `${actor} disabled ${target}`;
    case 'USER_ENABLED':
      return `${actor} enabled ${target}`;
    default:
      return `${actor}: ${e.action}`;
  }
}

export const ACTION_LABELS: Record<string, string> = {
  REGISTER: 'Account created',
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILED: 'Failed sign-in',
  ACCOUNT_LOCKED: 'Account locked',
  LOGOUT: 'Signed out',
  TOKEN_REUSE: 'Token reuse',
  PASSWORD_CHANGED: 'Password changed',
  SESSION_REVOKED: 'Session revoked',
  FILE_UPLOAD: 'Upload',
  UPLOAD_REJECTED: 'Upload rejected',
  FILE_DOWNLOAD: 'Download',
  FILE_VIEW: 'Opened',
  FILE_RENAME: 'Rename',
  FILE_DELETE: 'Delete',
  SHARE_GRANT: 'Shared',
  SHARE_UPDATE: 'Access changed',
  SHARE_REVOKE: 'Access revoked',
  ACCESS_DENIED: 'Access denied',
  INTEGRITY_FAILURE: 'Integrity failure',
  RATE_LIMITED: 'Rate limited',
  USER_DISABLED: 'User disabled',
  USER_ENABLED: 'User enabled',
};

/** Denied and integrity events stand out. */
export function isAlarming(e: Pick<AuditEntry, 'action' | 'result'>): boolean {
  return e.result === 'DENIED' || e.action === 'INTEGRITY_FAILURE' || e.action === 'TOKEN_REUSE';
}
