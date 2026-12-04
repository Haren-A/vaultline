import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { cn } from '@/lib/cn';
import { initialsFromEmail } from '@/lib/format';

/* Deterministic, accessible avatar colours (white text on each passes AA). */
const PALETTE = [
  'bg-[#4f46e5]',
  'bg-[#0369a1]',
  'bg-[#047857]',
  'bg-[#b45309]',
  'bg-[#be123c]',
  'bg-[#7c3aed]',
  'bg-[#0f766e]',
  'bg-[#475569]',
];

function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length] ?? 'bg-[#475569]';
}

const sizes = {
  xs: 'size-5 text-[9px]',
  sm: 'size-6 text-[10px]',
  md: 'size-8 text-xs',
  lg: 'size-10 text-sm',
};

interface AvatarProps {
  email: string;
  size?: keyof typeof sizes;
  className?: string;
  /** Hide from assistive tech when the email is already shown next to it. */
  decorative?: boolean;
}

export function Avatar({ email, size = 'md', className, decorative }: AvatarProps) {
  return (
    <AvatarPrimitive.Root
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ring-2 ring-surface',
        sizes[size],
        colorFor(email.toLowerCase()),
        className,
      )}
      aria-hidden={decorative || undefined}
      title={decorative ? undefined : email}
    >
      <AvatarPrimitive.Fallback delayMs={0}>
        <span aria-hidden>{initialsFromEmail(email)}</span>
        {!decorative && <span className="sr-only">{email}</span>}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

interface AvatarStackProps {
  emails: string[];
  max?: number;
  size?: keyof typeof sizes;
  className?: string;
}

export function AvatarStack({ emails, max = 3, size = 'sm', className }: AvatarStackProps) {
  const shown = emails.slice(0, max);
  const extra = emails.length - shown.length;
  return (
    <div
      className={cn('flex items-center -space-x-1.5', className)}
      role="group"
      aria-label={`Shared with ${emails.length} ${emails.length === 1 ? 'person' : 'people'}`}
    >
      {shown.map((email) => (
        <Avatar key={email} email={email} size={size} />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            'inline-flex items-center justify-center rounded-full bg-subtle font-semibold text-muted-foreground ring-2 ring-surface',
            sizes[size],
          )}
          title={emails.slice(max).join(', ')}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
