import type { AuditEntry } from '@/api/types';
import { RelativeTime } from '@/components/relative-time';
import { useUser } from '@/features/auth/auth-context';
import { ActionIcon } from './action-icon';
import { describeAudit, isAlarming } from '@/lib/describe-audit';
import { cn } from '@/lib/cn';

export function ActivityTimeline({ items, dense }: { items: AuditEntry[]; dense?: boolean }) {
  const user = useUser();
  return (
    <ol className="relative flex flex-col">
      {items.map((e, i) => {
        const alarm = isAlarming(e);
        return (
          <li
            key={e.id}
            className={cn('relative flex gap-3', dense ? 'pb-3' : 'pb-4')}
            data-testid="timeline-item"
            data-action={e.action}
          >
            {i < items.length - 1 && (
              <span
                aria-hidden
                className="absolute left-[13px] top-7 h-[calc(100%-20px)] w-px bg-border"
              />
            )}
            <ActionIcon action={e.action} result={e.result} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
              <p
                className={cn(
                  'text-sm',
                  alarm ? 'font-medium text-danger-text' : 'text-foreground',
                )}
              >
                {describeAudit(e, user)}
              </p>
              <p className="text-xs text-muted-foreground">
                <RelativeTime date={e.createdAt} />
                {e.ip && !dense ? <span> · {e.ip}</span> : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
