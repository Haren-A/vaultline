import { cn } from '@/lib/cn';

/** The Vaultline mark: a padlock on an indigo tile (same artwork as the favicon). */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('shrink-0', className)} aria-hidden focusable="false">
      <rect width="32" height="32" rx="8" fill="#4F46E5" />
      <path
        d="M11 14v-3a5 5 0 0 1 10 0v3"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="8.5" y="14" width="15" height="11" rx="2.5" fill="#fff" />
      <circle cx="16" cy="19.5" r="1.8" fill="#4F46E5" />
    </svg>
  );
}
