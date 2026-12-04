import * as ProgressPrimitive from '@radix-ui/react-progress';
import { cn } from '@/lib/cn';

const tones = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
} as const;

interface ProgressProps {
  /** 0–100. Omit for an indeterminate bar. */
  value?: number | null;
  tone?: keyof typeof tones;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
}

export function Progress({
  value,
  tone = 'primary',
  label,
  className,
  size = 'sm',
}: ProgressProps) {
  const clamped = value == null ? null : Math.min(100, Math.max(0, value));
  return (
    <ProgressPrimitive.Root
      value={clamped}
      aria-label={label}
      className={cn(
        'relative w-full overflow-hidden rounded-full bg-subtle',
        size === 'sm' ? 'h-1.5' : 'h-2.5',
        className,
      )}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          'h-full rounded-full transition-[width] duration-base ease-out',
          tones[tone],
          clamped == null && 'w-1/3 animate-[shimmer_1.2s_linear_infinite]',
        )}
        style={clamped == null ? undefined : { width: `${clamped}%` }}
      />
    </ProgressPrimitive.Root>
  );
}
