import {
  Ban,
  CloudUpload,
  Download,
  Eye,
  FileX2,
  KeyRound,
  LogIn,
  LogOut,
  Pencil,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  UserMinus,
  UserPlus,
  Activity,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

const ICONS: Record<string, LucideIcon> = {
  REGISTER: UserPlus,
  LOGIN_SUCCESS: LogIn,
  LOGIN_FAILED: Ban,
  ACCOUNT_LOCKED: ShieldOff,
  LOGOUT: LogOut,
  TOKEN_REUSE: ShieldAlert,
  PASSWORD_CHANGED: KeyRound,
  SESSION_REVOKED: LogOut,
  FILE_UPLOAD: CloudUpload,
  UPLOAD_REJECTED: Ban,
  FILE_DOWNLOAD: Download,
  FILE_VIEW: Eye,
  FILE_RENAME: Pencil,
  FILE_DELETE: FileX2,
  SHARE_GRANT: Share2,
  SHARE_UPDATE: KeyRound,
  SHARE_REVOKE: UserMinus,
  ACCESS_DENIED: ShieldAlert,
  INTEGRITY_FAILURE: ShieldAlert,
  RATE_LIMITED: Ban,
  USER_DISABLED: UserMinus,
  USER_ENABLED: ShieldCheck,
};

export function ActionIcon({
  action,
  result,
  className,
}: {
  action: string;
  result: string;
  className?: string;
}) {
  const Icon = ICONS[action] ?? Activity;
  const danger = result === 'DENIED' || action === 'INTEGRITY_FAILURE' || action === 'TOKEN_REUSE';
  const good = action === 'FILE_UPLOAD' || action === 'SHARE_GRANT';
  return (
    <span
      aria-hidden
      className={cn(
        'relative z-[1] inline-flex size-7 shrink-0 items-center justify-center rounded-full border [&_svg]:size-3.5',
        danger
          ? 'border-danger/30 bg-danger-soft text-danger-text'
          : good
            ? 'border-primary/20 bg-primary-soft text-primary-emphasis'
            : 'border-border bg-surface text-muted-foreground',
        className,
      )}
    >
      <Icon />
    </span>
  );
}
