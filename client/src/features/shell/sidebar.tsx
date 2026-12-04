import { NavLink } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Logo } from '@/components/logo';
import { Tooltip } from '@/components/ui/tooltip';
import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/cn';
import { useAuth } from '@/features/auth/auth-context';
import { ADMIN_NAV, NAV, SETTINGS_NAV } from './nav';
import type { NavItem } from './nav';
import { StorageMeter } from './storage-meter';

function Item({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-base font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isActive
            ? 'bg-primary-soft text-primary-emphasis'
            : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
          collapsed && 'justify-center px-0',
        )
      }
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className="truncate">{item.label}</span>
      )}
    </NavLink>
  );
  return collapsed ? (
    <Tooltip content={item.label} side="right">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

export function SidebarContent({
  collapsed = false,
  onToggle,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const { user } = useAuth();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div
        className={cn('flex h-10 items-center gap-2.5 px-1.5', collapsed && 'justify-center px-0')}
      >
        <Logo className="size-7" />
        {!collapsed && (
          <span className="text-md font-semibold tracking-tight text-foreground">{BRAND.name}</span>
        )}
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto">
        <ul className="flex flex-col gap-0.5">
          {NAV.map((item) => (
            <li key={item.to}>
              <Item item={item} collapsed={collapsed} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
        {user?.role === 'admin' && (
          <div className="flex flex-col gap-1">
            {!collapsed && (
              <p className="px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Admin
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {ADMIN_NAV.map((item) => (
                <li key={item.to}>
                  <Item item={item} collapsed={collapsed} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
      <div className="flex flex-col gap-3">
        {!collapsed && <StorageMeter />}
        <ul className="flex flex-col gap-0.5">
          <li>
            <Item item={SETTINGS_NAV} collapsed={collapsed} onNavigate={onNavigate} />
          </li>
        </ul>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn(
              'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors duration-fast hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              collapsed && 'justify-center px-0',
            )}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" aria-hidden />
            ) : (
              <PanelLeftClose className="size-4" aria-hidden />
            )}
            {!collapsed && 'Collapse'}
          </button>
        )}
      </div>
    </div>
  );
}
