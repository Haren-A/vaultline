import type { AppNotification } from '@/api/types';

/** Where a notification leads: owners go to their file, recipients to the shared list. */
export function notificationTarget(n: Pick<AppNotification, 'type' | 'file'>): string | null {
  if (!n.file) return null;
  if (n.type === 'ACCESS_REVOKED') return '/shared';
  if (n.type === 'FILE_DOWNLOADED' || n.type === 'SECURITY_ALERT') return `/files?open=${n.file}`;
  return `/shared?open=${n.file}`;
}
