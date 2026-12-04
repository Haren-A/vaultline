import {
  Activity,
  Ban,
  FileX2,
  KeyRound,
  Lock,
  LockOpen,
  LogIn,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldOff,
  ShieldX,
  UserCog,
  UserMinus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TraceKind } from '@/api/types';

export type TraceTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export const TRACE_KINDS: Record<TraceKind, { label: string; icon: LucideIcon; tone: TraceTone }> =
  {
    PASSWORD_HASHED: { label: 'Password hashed', icon: KeyRound, tone: 'primary' },
    SIGNED_IN: { label: 'Signed in', icon: LogIn, tone: 'primary' },
    SESSION_ROTATED: { label: 'Session rotated', icon: RefreshCw, tone: 'neutral' },
    FILE_ENCRYPTED: { label: 'Encrypted', icon: Lock, tone: 'success' },
    FILE_DECRYPTED: { label: 'Decrypted', icon: LockOpen, tone: 'info' },
    SHARE_GRANTED: { label: 'Shared', icon: Share2, tone: 'primary' },
    SHARE_CHANGED: { label: 'Access changed', icon: UserCog, tone: 'neutral' },
    SHARE_REVOKED: { label: 'Access revoked', icon: UserMinus, tone: 'warning' },
    SIGN_IN_FAILED: { label: 'Wrong password', icon: Ban, tone: 'warning' },
    ACCESS_CHECK_FAILED: { label: 'Access refused', icon: ShieldX, tone: 'danger' },
    UPLOAD_REJECTED: { label: 'Upload refused', icon: FileX2, tone: 'danger' },
    INTEGRITY_FAILED: { label: 'Integrity failure', icon: ShieldAlert, tone: 'danger' },
    TOKEN_REUSE_DETECTED: { label: 'Token reuse', icon: ShieldAlert, tone: 'danger' },
    TOKEN_REJECTED: { label: 'Token rejected', icon: ShieldAlert, tone: 'danger' },
    ROLE_CHECK_FAILED: { label: 'Role refused', icon: ShieldOff, tone: 'danger' },
    INPUT_REJECTED: { label: 'Injection blocked', icon: Ban, tone: 'danger' },
  };

export function traceKind(kind: string) {
  return (
    TRACE_KINDS[kind as TraceKind] ?? { label: kind, icon: Activity, tone: 'neutral' as TraceTone }
  );
}
