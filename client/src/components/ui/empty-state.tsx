import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Illustrated empty state: an icon on layered "file cards" so every list has a designed blank. */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-4 rounded-card border border-dashed border-border-strong px-6 py-12 text-center',
        className,
      )}
    >
      <div aria-hidden className="relative h-20 w-24">
        <div className="absolute left-2 top-3 h-14 w-12 -rotate-12 rounded-lg border border-border bg-surface shadow-sm" />
        <div className="absolute right-2 top-3 h-14 w-12 rotate-12 rounded-lg border border-border bg-surface shadow-sm" />
        <div className="absolute left-1/2 top-0 flex h-16 w-14 -translate-x-1/2 items-center justify-center rounded-lg border border-primary/25 bg-primary-soft text-primary-emphasis shadow-md [&_svg]:size-6">
          {icon}
        </div>
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <h3 className="text-md font-semibold text-foreground">{title}</h3>
        <p className="text-base text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}
