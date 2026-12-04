export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const PERMISSION_LEVELS = ['VIEW', 'DOWNLOAD'] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

export const AUDIT_ACTIONS = [
  'REGISTER',
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'LOGOUT',
  'TOKEN_REUSE',
  'FILE_UPLOAD',
  'FILE_DOWNLOAD',
  'FILE_VIEW',
  'FILE_DELETE',
  'FILE_RENAME',
  'SHARE_GRANT',
  'SHARE_UPDATE',
  'SHARE_REVOKE',
  'ACCESS_DENIED',
  'INTEGRITY_FAILURE',
  'UPLOAD_REJECTED',
  'RATE_LIMITED',
  'USER_DISABLED',
  'USER_ENABLED',
  'PASSWORD_CHANGED',
  'SESSION_REVOKED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_RESULTS = ['ALLOWED', 'DENIED'] as const;
export type AuditResult = (typeof AUDIT_RESULTS)[number];

export const NOTIFICATION_TYPES = [
  'SHARE_RECEIVED',
  'PERMISSION_CHANGED',
  'ACCESS_REVOKED',
  'SHARE_EXPIRING',
  'FILE_DOWNLOADED',
  'SECURITY_ALERT',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Upload allowlist. The detected type (from magic bytes) and the extension must agree.
 * DOCX/XLSX/PPTX are ZIP containers; detection distinguishes them by their internal structure.
 */
export const ALLOWED_FILE_TYPES = {
  pdf: { mime: 'application/pdf', extensions: ['pdf'] },
  png: { mime: 'image/png', extensions: ['png'] },
  jpg: { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'] },
  txt: { mime: 'text/plain', extensions: ['txt'] },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extensions: ['docx'],
  },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extensions: ['xlsx'],
  },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    extensions: ['pptx'],
  },
  zip: { mime: 'application/zip', extensions: ['zip'] },
} as const;

/** Types a View-level recipient can read inside the app (no download). */
export const PREVIEWABLE_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
]);

export const CRYPTO = {
  algorithm: 'aes-256-gcm',
  keyBytes: 32,
  ivBytes: 12,
  tagBytes: 16,
  /** Plaintext bytes per encrypted chunk; each chunk carries its own 16-byte tag. */
  chunkBytes: 64 * 1024,
} as const;

export const SECURITY = {
  passwordMinLength: 12,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  notificationTtlDays: 90,
  passwordMaxLength: 128,
  jwtIssuer: 'vaultline-api',
  jwtAudience: 'vaultline-web',
  refreshCookieName: 'vl_rt',
  refreshCookiePath: '/api',
  shareExpiringWindowHours: 24,
} as const;
