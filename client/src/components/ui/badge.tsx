import type { HTMLAttributes } from 'react';
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium [&_svg]:size-3',
  {
    variants: {
      tone: {
        neutral: 'border-border bg-subtle text-muted-foreground',
        primary: 'border-primary/20 bg-primary-soft text-primary-emphasis',
        success: 'border-success/20 bg-success-soft text-success-text',
        warning: 'border-warning/25 bg-warning-soft text-warning-text',
        danger: 'border-danger/20 bg-danger-soft text-danger-text',
        info: 'border-info/20 bg-info-soft text-info-text',
      },
      mono: { true: 'font-mono tracking-tight', false: '' },
    },
    defaultVariants: { tone: 'neutral', mono: false },
  },
);

const dotColor = {
  neutral: 'bg-muted-foreground',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
} as const;

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({ className, tone, mono, dot, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone, mono }), className)} {...props}>
      {dot && (
        <span aria-hidden className={cn('size-1.5 rounded-full', dotColor[tone ?? 'neutral'])} />
      )}
      {children}
    </span>
  );
}
