import {
  Activity,
  Binary,
  FolderLock,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  admin?: boolean;
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/files', label: 'My Files', icon: FolderLock },
  { to: '/shared', label: 'Shared with me', icon: UsersRound },
  { to: '/activity', label: 'Activity', icon: Activity },
];

export const ADMIN_NAV: NavItem[] = [
  { to: '/admin/users', label: 'Users', icon: Users, admin: true },
  { to: '/admin/security', label: 'Security Center', icon: ShieldCheck, admin: true },
  { to: '/admin/crypto-log', label: 'Crypto log', icon: Binary, admin: true },
];

export const SETTINGS_NAV: NavItem = { to: '/settings', label: 'Settings', icon: Settings };
