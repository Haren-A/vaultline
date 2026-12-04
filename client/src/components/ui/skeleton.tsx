import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/** Loading placeholder. Pair with an aria-busy container and an sr-only "Loading" label. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-md bg-subtle bg-[length:200%_100%]',
        'bg-[linear-gradient(90deg,transparent_0%,rgb(var(--color-border)/0.7)_50%,transparent_100%)]',
        className,
      )}
      {...props}
    />
  );
}
