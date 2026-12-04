import type { ReactNode } from 'react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { FileQuestion, RefreshCw, ServerCrash, ShieldOff, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

interface SystemStateProps {
  code: string;
  icon: ReactNode;
  title: string;
  body: ReactNode;
  action?: ReactNode;
  tone?: 'primary' | 'danger' | 'warning';
  /** Rendered inside the app shell instead of as a full page. */
  embedded?: boolean;
}

const toneClasses = {
  primary: { glow: 'bg-primary/10', icon: 'text-primary-emphasis', code: 'text-primary-emphasis' },
  danger: { glow: 'bg-danger/10', icon: 'text-danger-text', code: 'text-danger-text' },
  warning: { glow: 'bg-warning/15', icon: 'text-warning-text', code: 'text-warning-text' },
};

export function SystemState({
  code,
  icon,
  title,
  body,
  action,
  tone = 'primary',
  embedded,
}: SystemStateProps) {
  const t = toneClasses[tone];
  const Wrapper = embedded ? 'section' : 'main';
  return (
    <Wrapper
      className={cn(
        'flex flex-col items-center justify-center gap-6 bg-background px-4 text-center',
        embedded ? 'min-h-[60vh] py-16' : 'min-h-screen',
      )}
    >
      <div className="relative">
        <div
          aria-hidden
          className={cn('absolute inset-0 -z-10 scale-150 rounded-full blur-2xl', t.glow)}
        />
        <span
          className={cn(
            'inline-flex size-16 items-center justify-center rounded-2xl border border-border bg-surface shadow-md [&_svg]:size-7',
            t.icon,
          )}
        >
          {icon}
        </span>
      </div>
      <div className="flex max-w-md flex-col gap-2">
        <p className={cn('font-mono text-sm font-medium', t.code)}>{code}</p>
        <h1 className="text-xl font-semibold text-foreground">{title}</h1>
        <p className="text-base text-muted-foreground">{body}</p>
      </div>
      {action}
    </Wrapper>
  );
}

/**
 * Also shown when a user opens a file they have no access to: the API answers 404 for both, so the
 * page never reveals whether a file exists.
 */
export function NotFoundPage({ embedded }: { embedded?: boolean }) {
  return (
    <SystemState
      embedded={embedded}
      code="404"
      icon={<FileQuestion aria-hidden />}
      title="This page isn’t available"
      body="The link may be wrong, the file may have been deleted, or you may not have access to it. If someone shared it with you, ask them to share it again."
      action={
        <Button asChild>
          <Link to="/">Go to home</Link>
        </Button>
      }
    />
  );
}

export function ForbiddenPage({ embedded }: { embedded?: boolean }) {
  return (
    <SystemState
      embedded={embedded}
      code="403"
      tone="warning"
      icon={<ShieldOff aria-hidden />}
      title="You don’t have permission to view this"
      body="This area is for administrators. If you need access, ask an administrator of your Vaultline workspace."
      action={
        <Button asChild variant="secondary">
          <Link to="/">Back to overview</Link>
        </Button>
      }
    />
  );
}

export function ServerErrorPage({
  embedded,
  requestId,
}: {
  embedded?: boolean;
  requestId?: string | null;
}) {
  return (
    <SystemState
      embedded={embedded}
      code="500"
      tone="danger"
      icon={<ServerCrash aria-hidden />}
      title="Something went wrong on our side"
      body={
        <>
          Your files are safe. Reload the page to try again.
          {requestId ? (
            <span className="mt-2 block font-mono text-xs">Reference: {requestId}</span>
          ) : null}
        </>
      }
      action={
        <Button onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden />
          Reload
        </Button>
      }
    />
  );
}

export function OfflinePage({ embedded }: { embedded?: boolean }) {
  return (
    <SystemState
      embedded={embedded}
      code="Offline"
      tone="warning"
      icon={<WifiOff aria-hidden />}
      title="You’re offline"
      body="Vaultline needs a connection to verify and decrypt your files. This page will come back as soon as you reconnect."
      action={
        <Button variant="secondary" onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden />
          Try again
        </Button>
      }
    />
  );
}

/** Router error boundary: 404 for unknown routes, the designed 500 page for crashes. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return <ServerErrorPage />;
}
