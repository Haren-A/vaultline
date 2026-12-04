import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

const inputBase = [
  'h-9 w-full rounded-input border border-input bg-surface px-3 text-base text-foreground shadow-xs',
  'placeholder:text-muted-foreground/80',
  'transition-[border-color,box-shadow] duration-fast ease-out',
  'hover:border-border-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 focus-visible:ring-offset-0',
  'disabled:cursor-not-allowed disabled:opacity-60',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger/25',
].join(' ');

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Decorative icon rendered inside the field on the left. */
  leadingIcon?: ReactNode;
  /** Element (e.g. a button) rendered inside the field on the right. */
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, leadingIcon, trailing, type = 'text', ...props }, ref) => {
    if (!leadingIcon && !trailing) {
      return <input ref={ref} type={type} className={cn(inputBase, className)} {...props} />;
    }
    return (
      <div className="relative">
        {leadingIcon && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground [&_svg]:size-4"
          >
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          type={type}
          className={cn(inputBase, leadingIcon && 'pl-9', trailing && 'pr-10', className)}
          {...props}
        />
        {trailing && (
          <span className="absolute inset-y-0 right-1 flex items-center">{trailing}</span>
        )}
      </div>
    );
  },
);
Input.displayName = 'Input';
