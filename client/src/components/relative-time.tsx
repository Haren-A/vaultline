import { useEffect, useState } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { formatExactTime, formatRelativeTime } from '@/lib/format';

/** “3 minutes ago”, with the exact time in a tooltip. Re-renders every minute. */
export function RelativeTime({ date, className }: { date: string | Date; className?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const iso = new Date(date).toISOString();
  return (
    <Tooltip content={formatExactTime(date)}>
      <time dateTime={iso} className={className}>
        {formatRelativeTime(date)}
      </time>
    </Tooltip>
  );
}
