import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  CheckCheck,
  Download,
  FileLock2,
  Hourglass,
  KeyRound,
  ShieldAlert,
  UserMinus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMarkAllRead, useMarkNotificationRead, useNotifications } from '@/api/hooks';
import type { AppNotification, NotificationType } from '@/api/types';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { formatExactTime, formatRelativeTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { notificationTarget } from './notification-target';

const META: Record<NotificationType, { icon: LucideIcon; tint: string; label: string }> = {
  SHARE_RECEIVED: {
    icon: FileLock2,
    tint: 'bg-primary-soft text-primary-emphasis',
    label: 'Shared with you',
  },
  PERMISSION_CHANGED: {
    icon: KeyRound,
    tint: 'bg-info-soft text-info-text',
    label: 'Access changed',
  },
  ACCESS_REVOKED: {
    icon: UserMinus,
    tint: 'bg-subtle text-muted-foreground',
    label: 'Access removed',
  },
  SHARE_EXPIRING: {
    icon: Hourglass,
    tint: 'bg-warning-soft text-warning-text',
    label: 'Expiring soon',
  },
  FILE_DOWNLOADED: {
    icon: Download,
    tint: 'bg-success-soft text-success-text',
    label: 'Downloaded',
  },
  SECURITY_ALERT: {
    icon: ShieldAlert,
    tint: 'bg-danger-soft text-danger-text',
    label: 'Security alert',
  },
};

function isToday(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  return d.toDateString() === now.toDateString();
}

function Item({ n, onOpen }: { n: AppNotification; onOpen: (n: AppNotification) => void }) {
  const meta = META[n.type];
  const Icon = meta.icon;
  const unread = !n.readAt;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.18 }}
    >
      <button
        type="button"
        onClick={() => onOpen(n)}
        className={cn(
          'group flex w-full gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-fast hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          n.type === 'SECURITY_ALERT' && unread && 'bg-danger-soft/60 hover:bg-danger-soft',
        )}
        data-testid="notification-item"
        data-type={n.type}
      >
        <span
          className={cn(
            'mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
            meta.tint,
          )}
        >
          <Icon aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              'text-xs font-medium',
              n.type === 'SECURITY_ALERT' ? 'text-danger-text' : 'text-muted-foreground',
            )}
          >
            {meta.label}
          </span>
          <span className={cn('text-sm text-foreground', unread && 'font-medium')}>
            {n.message}
          </span>
          <time
            dateTime={n.createdAt}
            title={formatExactTime(n.createdAt)}
            className="text-xs text-muted-foreground"
          >
            {formatRelativeTime(n.createdAt)}
          </time>
        </span>
        {unread && (
          <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
        )}
      </button>
    </motion.li>
  );
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllRead();
  const navigate = useNavigate();
  const unread = data?.unreadCount ?? 0;
  const items = data?.items ?? [];
  const today = items.filter((n) => isToday(n.createdAt));
  const earlier = items.filter((n) => !isToday(n.createdAt));

  const openItem = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate(n.id);
    const target = notificationTarget(n);
    setOpen(false);
    if (target) void navigate(target);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          data-testid="notifications-bell"
        >
          <Bell aria-hidden />
          <AnimatePresence>
            {unread > 0 && (
              <motion.span
                key="unread-badge"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold tabular-nums leading-none text-danger-foreground ring-2 ring-surface"
                data-testid="unread-badge"
                aria-hidden
              >
                {unread > 99 ? '99+' : unread}
              </motion.span>
            )}
          </AnimatePresence>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="flex max-h-[min(560px,calc(100vh-5rem))] w-[min(400px,calc(100vw-1.5rem))] flex-col p-0"
        aria-label="Notifications"
      >
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="font-semibold text-foreground">Notifications</h2>
          <Button variant="ghost" size="sm" disabled={!unread} onClick={() => markAll.mutate()}>
            <CheckCheck aria-hidden />
            Mark all as read
          </Button>
        </header>
        <div className="flex-1 overflow-y-auto p-1.5">
          {isLoading ? (
            <div className="flex flex-col gap-2 p-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <span className="inline-flex size-10 items-center justify-center rounded-xl bg-subtle text-muted-foreground">
                <Bell className="size-5" aria-hidden />
              </span>
              <p className="font-medium text-foreground">You’re all caught up</p>
              <p className="text-sm text-muted-foreground">
                Shares, downloads of your files and security alerts appear here.
              </p>
            </div>
          ) : (
            <>
              {[
                { label: 'Today', list: today },
                { label: 'Earlier', list: earlier },
              ]
                .filter((g) => g.list.length)
                .map((g) => (
                  <section key={g.label} aria-label={g.label}>
                    <h3 className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {g.label}
                    </h3>
                    <ul className="flex flex-col">
                      <AnimatePresence initial={false}>
                        {g.list.map((n) => (
                          <Item key={n.id} n={n} onOpen={openItem} />
                        ))}
                      </AnimatePresence>
                    </ul>
                  </section>
                ))}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
