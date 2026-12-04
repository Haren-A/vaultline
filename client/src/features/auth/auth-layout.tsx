import type { ReactNode } from 'react';
import { FileLock2, History, KeyRound, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { BRAND } from '@/lib/brand';
import { Logo } from '@/components/logo';

const BENEFITS = [
  {
    icon: FileLock2,
    title: 'Encrypted before it’s stored',
    body: 'Every file is sealed with AES-256-GCM and its own key. Tampering is detected on every download.',
  },
  {
    icon: KeyRound,
    title: 'You decide who gets in',
    body: 'Share with specific people as view-only or download, with an optional expiry. Revoke in one click.',
  },
  {
    icon: History,
    title: 'Every access is on the record',
    body: 'Downloads, shares and blocked attempts are written to an append-only audit log.',
  },
];

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden border-r border-border bg-[#0f1226] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_10%,rgba(99,102,241,0.45),transparent_70%),radial-gradient(50%_40%_at_90%_90%,rgba(14,165,233,0.25),transparent_70%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,255,255,0.5)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:radial-gradient(70%_60%_at_50%_40%,black,transparent)]"
        />
        <div className="relative flex items-center gap-2.5">
          <Logo className="size-8" />
          <span className="text-md font-semibold tracking-tight">{BRAND.name}</span>
        </div>
        <div className="relative flex max-w-md flex-col gap-8">
          <div className="flex flex-col gap-3">
            <h2 className="text-2xl font-semibold tracking-tight">
              Share sensitive files without losing control of them.
            </h2>
            <p className="text-md text-white/70">
              End-to-end access control for exam results, research drafts and budgets.
            </p>
          </div>
          <ul className="flex flex-col gap-5">
            {BENEFITS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3.5">
                <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-white/65">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-sm text-white/55">
          <ShieldCheck className="size-4" aria-hidden />
          Argon2id passwords · AES-256-GCM at rest · Append-only audit log
        </p>
      </aside>
      <main className="relative flex flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 lg:invisible">
            <Logo className="size-7" />
            <span className="font-semibold tracking-tight text-foreground">{BRAND.name}</span>
          </div>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>
      </main>
    </div>
  );
}
