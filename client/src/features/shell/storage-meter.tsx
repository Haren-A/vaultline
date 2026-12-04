import { HardDrive } from 'lucide-react';
import { useStats } from '@/api/hooks';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';

export function StorageMeter({ compact, className }: { compact?: boolean; className?: string }) {
  const { data } = useStats();
  if (!data) return null;
  const { used, quota } = data.storage;
  const pct = quota ? Math.min(100, (used / quota) * 100) : 0;
  const pctLabel = pct < 1 && used > 0 ? '<1' : String(Math.round(pct));
  const tone = pct >= 90 ? 'danger' : pct >= 75 ? 'warning' : 'primary';
  const label = `${formatBytes(used)} of ${formatBytes(quota)} used`;
  if (compact) {
    return (
      <div className={cn('flex w-36 flex-col gap-1', className)} title={label}>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <HardDrive className="size-3" aria-hidden />
            Storage
          </span>
          <span className="tabular-nums">{pctLabel}%</span>
        </div>
        <Progress value={Math.max(pct, used > 0 ? 1 : 0)} tone={tone} label={label} />
      </div>
    );
  }
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border border-border bg-surface p-3',
        className,
      )}
    >
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <HardDrive className="size-3.5 text-muted-foreground" aria-hidden />
          Storage
        </span>
        <span className="tabular-nums text-muted-foreground">{pctLabel}%</span>
      </div>
      <Progress value={Math.max(pct, used > 0 ? 1 : 0)} tone={tone} label={label} />
      <p className="text-xs tabular-nums text-muted-foreground">{label}</p>
    </div>
  );
}
