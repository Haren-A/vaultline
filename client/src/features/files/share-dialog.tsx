import { useEffect, useId, useMemo, useState } from 'react';
import { CalendarClock, Download, Eye, Loader2, Mail, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { lookupUser, useGrantAccess } from '@/api/hooks';
import type { PermissionLevel } from '@/api/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { canPreview } from '@/lib/file-kind';
import { shareSummary } from '@/lib/share-summary';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toInputDate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const addDays = (n: number) => new Date(Date.now() + n * 86_400_000);

/** End of the chosen local day, so “until 12 Jan” includes 12 January. */
function endOfDay(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 23, 59, 59);
}

type Lookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; email: string }
  | { state: 'self' }
  | { state: 'missing' };

export function ShareDialog({
  open,
  onOpenChange,
  file,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: { id: string; originalName: string; mimeType?: string };
}) {
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<PermissionLevel>('VIEW');
  const [expiry, setExpiry] = useState<string>('');
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const grant = useGrantAccess(file.id);
  const levelName = useId();

  useEffect(() => {
    if (!open) {
      setEmail('');
      setLevel('VIEW');
      setExpiry('');
      setLookup({ state: 'idle' });
      setError(null);
    }
  }, [open]);

  // Exact-match lookup, debounced. The server rate-limits it and never lists users.
  useEffect(() => {
    const value = email.trim().toLowerCase();
    if (!EMAIL.test(value)) {
      setLookup({ state: 'idle' });
      return;
    }
    setLookup({ state: 'loading' });
    const controller = new AbortController();
    const t = setTimeout(() => {
      lookupUser(value, controller.signal)
        .then((u) => setLookup(u.self ? { state: 'self' } : { state: 'found', email: u.email }))
        .catch((err: unknown) => {
          if ((err as Error).name === 'AbortError') return;
          setLookup({ state: 'missing' });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [email]);

  const expiresAt = useMemo(() => (expiry ? endOfDay(expiry) : null), [expiry]);
  const canSubmit = lookup.state === 'found' && !grant.isPending;
  const today = toInputDate(addDays(0));
  const maxDate = toInputDate(addDays(365));

  const submit = async () => {
    if (lookup.state !== 'found') return;
    setError(null);
    try {
      await grant.mutateAsync({
        email: lookup.email,
        level,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
      toast.success(`Shared ${file.originalName}`, {
        description: shareSummary(lookup.email, level, expiresAt),
      });
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? `${lookup.email} already has access. Change their permission in the file’s access list.`
          : err instanceof Error
            ? err.message
            : 'Sharing failed. Try again.',
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Share “{file.originalName}”</DialogTitle>
          <DialogDescription>
            Only the people you add can open it. You can change or revoke access at any time.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <Field
              label="Recipient email"
              error={
                lookup.state === 'missing'
                  ? 'No active account uses that email.'
                  : lookup.state === 'self'
                    ? 'You already own this file.'
                    : undefined
              }
            >
              {(control) => (
                <Input
                  {...control}
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  leadingIcon={<Mail />}
                  trailing={
                    lookup.state === 'loading' ? (
                      <Loader2
                        className="size-4 animate-spin text-muted-foreground"
                        aria-label="Checking"
                      />
                    ) : lookup.state === 'found' ? (
                      <UserCheck className="size-4 text-success-text" aria-label="Account found" />
                    ) : lookup.state === 'missing' ? (
                      <UserX className="size-4 text-danger-text" aria-hidden />
                    ) : undefined
                  }
                />
              )}
            </Field>
            {lookup.state === 'found' && (
              <div
                className="flex items-center gap-2.5 rounded-lg border border-border bg-subtle/60 px-3 py-2"
                data-testid="recipient-match"
              >
                <Avatar email={lookup.email} size="sm" decorative />
                <span className="truncate text-sm font-medium text-foreground">{lookup.email}</span>
                <span className="ml-auto text-xs text-success-text">Account found</span>
              </div>
            )}
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-foreground">Permission</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(
                [
                  { value: 'VIEW', icon: Eye, title: 'View only', body: 'Open and read it here' },
                  {
                    value: 'DOWNLOAD',
                    icon: Download,
                    title: 'Download',
                    body: 'Open and save a copy',
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-input border p-3 transition-colors duration-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                    level === opt.value
                      ? 'border-primary bg-primary-soft/60'
                      : 'border-border hover:border-border-strong',
                  )}
                >
                  <input
                    type="radio"
                    name={levelName}
                    value={opt.value}
                    checked={level === opt.value}
                    onChange={() => setLevel(opt.value)}
                    className="sr-only"
                  />
                  <opt.icon
                    className={cn(
                      'mt-0.5 size-4',
                      level === opt.value ? 'text-primary-emphasis' : 'text-muted-foreground',
                    )}
                    aria-hidden
                  />
                  <span className="text-sm font-medium text-foreground">
                    {opt.title}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {opt.body}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {level === 'VIEW' && file.mimeType && !canPreview(file.mimeType) && (
              <p className="rounded-input bg-warning-soft px-3 py-2 text-xs text-warning-text">
                This file type can’t be shown in the browser, so with View only they won’t be able
                to read it. Choose Download if they need the contents.
              </p>
            )}
          </fieldset>

          <div className="flex flex-col gap-2">
            <Field
              label="Access expires"
              hint="Optional. Access ends at the end of the chosen day."
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  min={today}
                  max={maxDate}
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                  leadingIcon={<CalendarClock />}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-1.5" aria-label="Expiry presets">
              {[
                { label: 'No expiry', value: '' },
                { label: '1 day', value: toInputDate(addDays(1)) },
                { label: '7 days', value: toInputDate(addDays(7)) },
                { label: '30 days', value: toInputDate(addDays(30)) },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setExpiry(p.value)}
                  aria-pressed={expiry === p.value}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    expiry === p.value
                      ? 'border-primary bg-primary-soft text-primary-emphasis'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {lookup.state === 'found' && (
            <p
              className="rounded-lg bg-subtle px-3 py-2 text-sm text-foreground"
              aria-live="polite"
              data-testid="share-summary"
            >
              {shareSummary(lookup.email, level, expiresAt)}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger-text">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit} loading={grant.isPending}>
              Share
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
