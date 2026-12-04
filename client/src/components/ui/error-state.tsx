import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

/** Shown when a list or panel fails to load: what failed, the server's reason, and a retry. */
export function ErrorState({
  title,
  error,
  onRetry,
  retrying = false,
  className,
}: {
  title: string;
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const message =
    error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.';
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-card border border-danger/25 bg-danger-soft/40 px-6 py-10 text-center',
        className,
      )}
    >
      <span
        className="flex size-10 items-center justify-center rounded-full bg-danger-soft text-danger-text"
        aria-hidden
      >
        <AlertTriangle className="size-5" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <h3 className="text-md font-semibold text-foreground">{title}</h3>
        <p className="text-base text-muted-foreground">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry} loading={retrying}>
          <RotateCcw aria-hidden />
          Try again
        </Button>
      )}
    </div>
  );
}
