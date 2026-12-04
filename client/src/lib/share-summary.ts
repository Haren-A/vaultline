import type { PermissionLevel } from '@/api/types';

const dateFmt = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

/** “bob can view and download until Jan 12, 2027”. */
export function shareSummary(email: string, level: PermissionLevel, expires: Date | null): string {
  const name = email.split('@')[0] || email;
  const verb = level === 'DOWNLOAD' ? 'can view and download' : 'can view (no download)';
  return `${name} ${verb}${expires ? ` until ${dateFmt.format(expires)}` : ', with no expiry'}`;
}
