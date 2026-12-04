/* Shapes returned by the Vaultline API (see API.md). */

export type Role = 'user' | 'admin';
export type PermissionLevel = 'VIEW' | 'DOWNLOAD';
export type Access = 'OWNER' | PermissionLevel;
export type IntegrityStatus = 'OK' | 'FAILED' | 'UNCHECKED';

export interface User {
  id: string;
  email: string;
  role: Role;
  status: 'active' | 'disabled';
  lastLoginAt: string | null;
  storageUsed: number;
  createdAt: string;
  quota?: number;
}

export interface SharedWithEntry {
  email: string;
  level: PermissionLevel;
  expiresAt: string | null;
}

export interface FileItem {
  id: string;
  owner: string;
  originalName: string;
  mimeType: string;
  size: number;
  encryptedSize: number;
  keyVersion: number;
  chunkSize: number;
  integrityStatus: IntegrityStatus;
  lastIntegrityCheckAt: string | null;
  createdAt: string;
  updatedAt: string;
  access: 'OWNER';
  sharedWith: SharedWithEntry[];
}

export interface FileDetail {
  id: string;
  owner: { id: string; email: string };
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
  access: Access;
  integrityStatus: IntegrityStatus;
  lastIntegrityCheckAt: string | null;
  encryption: {
    algorithm: string;
    mode: string;
    keyVersion: number;
    chunkSize: number;
    encryptedSize: number;
    integrityStatus: IntegrityStatus;
    lastIntegrityCheckAt: string | null;
  };
  permission?: { level: PermissionLevel; expiresAt: string | null };
}

export interface SharedFile {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  integrityStatus: IntegrityStatus;
  owner: { id: string; email: string };
  permission: { id: string; level: PermissionLevel; expiresAt: string | null; sharedAt: string };
}

export interface Permission {
  id: string;
  level: PermissionLevel;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  expired: boolean;
  grantee: { id: string; email: string };
}

export type AuditAction =
  | 'REGISTER'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'LOGOUT'
  | 'TOKEN_REUSE'
  | 'PASSWORD_CHANGED'
  | 'SESSION_REVOKED'
  | 'FILE_UPLOAD'
  | 'UPLOAD_REJECTED'
  | 'FILE_DOWNLOAD'
  | 'FILE_VIEW'
  | 'FILE_RENAME'
  | 'FILE_DELETE'
  | 'SHARE_GRANT'
  | 'SHARE_UPDATE'
  | 'SHARE_REVOKE'
  | 'ACCESS_DENIED'
  | 'INTEGRITY_FAILURE'
  | 'RATE_LIMITED'
  | 'USER_DISABLED'
  | 'USER_ENABLED';

export interface AuditEntry {
  id: string;
  action: AuditAction | string;
  result: 'ALLOWED' | 'DENIED';
  actor: string | null;
  actorEmail: string | null;
  file: string | null;
  fileName: string | null;
  fileOwner: string | null;
  targetUser: string | null;
  targetEmail: string | null;
  ip: string | null;
  userAgent: string | null;
  meta: Record<string, unknown>;
  requestId: string | null;
  createdAt: string;
}

export type TraceKind =
  | 'PASSWORD_HASHED'
  | 'SIGNED_IN'
  | 'SESSION_ROTATED'
  | 'TOKEN_REUSE_DETECTED'
  | 'FILE_ENCRYPTED'
  | 'FILE_DECRYPTED'
  | 'INTEGRITY_FAILED'
  | 'ACCESS_CHECK_FAILED'
  | 'SIGN_IN_FAILED'
  | 'UPLOAD_REJECTED'
  | 'SHARE_GRANTED'
  | 'SHARE_CHANGED'
  | 'SHARE_REVOKED'
  | 'TOKEN_REJECTED'
  | 'ROLE_CHECK_FAILED'
  | 'INPUT_REJECTED';

/** One step of what the security machinery did. Values are public by construction. */
export interface TraceStep {
  label: string;
  value: string;
  note: string | null;
}

export interface CryptoTrace {
  id: string;
  kind: TraceKind | string;
  title: string;
  actor: string | null;
  actorEmail: string | null;
  file: string | null;
  fileName: string | null;
  fileOwner: string | null;
  steps: TraceStep[];
  durationMs: number | null;
  requestId: string | null;
  ip: string | null;
  createdAt: string;
}

export type NotificationType =
  | 'SHARE_RECEIVED'
  | 'PERMISSION_CHANGED'
  | 'ACCESS_REVOKED'
  | 'SHARE_EXPIRING'
  | 'FILE_DOWNLOADED'
  | 'SECURITY_ALERT';

export interface AppNotification {
  id: string;
  recipient: string;
  type: NotificationType;
  file: string | null;
  actor: string | null;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface Session {
  id: string;
  ip: string | null;
  userAgent: string | null;
  lastUsedAt: string;
  createdAt: string;
  current: boolean;
}

export interface Trend {
  count: number;
  trend: number[];
}

export interface Stats {
  files: Trend;
  storage: { used: number; quota: number };
  outgoingShares: Trend;
  sharedWithMe: Trend;
  securityEvents7d: Trend;
  recentActivity: AuditEntry[];
  recentlyShared: {
    fileId: string;
    fileName: string;
    mimeType: string;
    size: number;
    level: PermissionLevel;
    expiresAt: string | null;
    sharedAt: string;
    ownerEmail: string;
  }[];
  deniedAttempts: AuditEntry[];
}

export interface AdminUser extends User {
  locked: boolean;
  fileCount: number;
}

export interface SecurityOverview {
  tiles: {
    blockedToday: number;
    failedLoginsToday: number;
    lockedAccounts: number;
    failedIntegrity: number;
    totalFiles: number;
    users: number;
  };
  deniedSeries: { day: string; denied: number; failedLogins: number }[];
  mostTargeted: {
    fileId: string;
    fileName: string;
    count: number;
    lastAttemptAt: string;
    ownerEmail: string | null;
  }[];
  recentDenied: AuditEntry[];
}

export interface ScanFailure {
  id: string;
  name: string;
  ownerEmail: string;
  reason: 'TAG_MISMATCH' | 'MISSING' | 'KEY_UNAVAILABLE';
}

export type ScanLine =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; scanned: number; ok: number; failed: ScanFailure[]; durationMs: number };
