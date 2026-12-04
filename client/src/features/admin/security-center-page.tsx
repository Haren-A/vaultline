import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  FileWarning,
  LockKeyhole,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Target,
  UserX,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { rawFetch, toApiError } from '@/api/client';
import { qk, useSecurityOverview } from '@/api/hooks';
import type { ScanFailure, ScanLine as ScanMessage } from '@/api/types';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { DeniedChart } from '@/components/charts/denied-chart';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { ActivityTimeline } from '@/features/activity/activity-timeline';
import { cn } from '@/lib/cn';

function Tile({
  icon: Icon,
  label,
  value,
  alarm,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  alarm?: boolean;
  hint: string;
}) {
  return (
    <Card
      className={cn('p-4', alarm && value > 0 && 'border-danger/30 bg-danger-soft/40')}
      data-testid="security-tile"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        <span
          className={cn(
            'inline-flex size-8 items-center justify-center rounded-lg [&_svg]:size-4',
            alarm && value > 0
              ? 'bg-danger-soft text-danger-text'
              : 'bg-subtle text-muted-foreground',
          )}
        >
          <Icon aria-hidden />
        </span>
      </div>
      <p
        className={cn(
          'mt-1 text-2xl font-semibold tabular-nums',
          alarm && value > 0 ? 'text-danger-text' : 'text-foreground',
        )}
      >
        {value.toLocaleString()}
      </p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}

type ScanState =
  | { state: 'idle' }
  | { state: 'running'; done: number; total: number }
  | { state: 'done'; scanned: number; ok: number; failed: ScanFailure[]; durationMs: number }
  | { state: 'error'; message: string };

const REASONS: Record<ScanFailure['reason'], string> = {
  TAG_MISMATCH: 'Ciphertext was modified',
  MISSING: 'Stored file is missing',
  KEY_UNAVAILABLE: 'Key version unavailable',
};

function IntegrityScan() {
  const [scan, setScan] = useState<ScanState>({ state: 'idle' });
  const qc = useQueryClient();

  const run = async () => {
    setScan({ state: 'running', done: 0, total: 0 });
    try {
      const res = await rawFetch('/api/admin/integrity-scan', { method: 'POST' });
      if (!res.ok || !res.body) throw await toApiError(res);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let nl: number;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line) as ScanMessage;
          if (msg.type === 'progress')
            setScan({ state: 'running', done: msg.done, total: msg.total });
          else
            setScan({
              state: 'done',
              scanned: msg.scanned,
              ok: msg.ok,
              failed: msg.failed,
              durationMs: msg.durationMs,
            });
        }
      }
      void qc.invalidateQueries({ queryKey: qk.security });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The scan failed.';
      setScan({ state: 'error', message });
      toast.error('Integrity scan failed', { description: message });
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="flex flex-col gap-1">
          <CardTitle>Integrity scan</CardTitle>
          <CardDescription>
            Re-verifies the authentication tag of every chunk of every stored file. No file is
            decrypted to disk.
          </CardDescription>
        </div>
        <Button
          onClick={() => void run()}
          loading={scan.state === 'running'}
          data-testid="run-scan"
        >
          <ScanLine aria-hidden />
          Run integrity scan
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {scan.state === 'running' && (
          <div className="flex flex-col gap-2" aria-live="polite">
            <Progress
              value={scan.total ? (scan.done / scan.total) * 100 : null}
              size="md"
              label="Integrity scan progress"
            />
            <p className="text-sm tabular-nums text-muted-foreground">
              Verified {scan.done} of {scan.total || '…'} files
            </p>
          </div>
        )}
        {scan.state === 'idle' && (
          <p className="text-sm text-muted-foreground">Run a scan to verify every file now.</p>
        )}
        {scan.state === 'error' && (
          <p className="text-sm text-danger-text" role="alert">
            {scan.message}
          </p>
        )}
        {scan.state === 'done' && (
          <div className="flex flex-col gap-3" aria-live="polite" data-testid="scan-result">
            <div
              className={cn(
                'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium',
                scan.failed.length
                  ? 'bg-danger-soft text-danger-text'
                  : 'bg-success-soft text-success-text',
              )}
            >
              {scan.failed.length ? (
                <ShieldAlert className="size-4" aria-hidden />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden />
              )}
              {scan.failed.length
                ? `${scan.failed.length} of ${scan.scanned} files failed verification`
                : `All ${scan.scanned} files verified`}
              <span className="ml-auto text-xs font-normal tabular-nums">
                {(scan.durationMs / 1000).toFixed(1)} s
              </span>
            </div>
            {scan.failed.length > 0 && (
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-danger/30">
                {scan.failed.map((f) => (
                  <li
                    key={f.id}
                    className="flex flex-wrap items-center gap-3 px-3 py-2.5"
                    data-testid="scan-failure"
                  >
                    <FileWarning className="size-4 text-danger-text" aria-hidden />
                    <span className="font-medium text-danger-text">{f.name}</span>
                    <span className="text-sm text-muted-foreground">owner {f.ownerEmail}</span>
                    <Badge tone="danger" className="ml-auto">
                      {REASONS[f.reason]}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SecurityCenterPage() {
  const { data, isLoading, isError, error, refetch, isFetching } = useSecurityOverview();
  return (
    <>
      <PageHeader
        title="Security Center"
        description="Live view of blocked attempts, sign-in failures and file integrity. Refreshes every 15 seconds."
      />
      {isError && !data ? (
        <ErrorState
          title="Couldn’t load the security overview"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : isLoading || !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile
              icon={ShieldAlert}
              label="Blocked attempts today"
              value={data.tiles.blockedToday}
              alarm
              hint="Access denied to files or admin areas"
            />
            <Tile
              icon={UserX}
              label="Failed sign-ins today"
              value={data.tiles.failedLoginsToday}
              alarm
              hint="Wrong passwords and unknown accounts"
            />
            <Tile
              icon={LockKeyhole}
              label="Locked accounts"
              value={data.tiles.lockedAccounts}
              alarm
              hint="Paused after 5 failed sign-ins"
            />
            <Tile
              icon={FileWarning}
              label="Integrity failures"
              value={data.tiles.failedIntegrity}
              alarm
              hint={`of ${data.tiles.totalFiles} stored files`}
            />
          </div>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader>
                <CardTitle>Denied events, last 14 days</CardTitle>
                <CardDescription>Blocked access and failed sign-ins per day</CardDescription>
              </CardHeader>
              <CardContent>
                <DeniedChart data={data.deniedSeries} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Target className="size-4 text-muted-foreground" aria-hidden />
                  Most-targeted files
                </CardTitle>
                <CardDescription>Files with the most denied or failed attempts</CardDescription>
              </CardHeader>
              <CardContent>
                {data.mostTargeted.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <ShieldCheck className="size-4 text-success-text" aria-hidden />
                    No file has been targeted.
                  </p>
                ) : (
                  <ol className="flex flex-col gap-3">
                    {data.mostTargeted.map((t, i) => (
                      <li key={t.fileId} className="flex items-center gap-3">
                        <span className="w-4 text-sm tabular-nums text-muted-foreground">
                          {i + 1}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium text-foreground">
                            {t.fileName}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {t.ownerEmail ?? 'deleted owner'} · last{' '}
                            <RelativeTime date={t.lastAttemptAt} />
                          </span>
                        </div>
                        <Badge tone="danger">{t.count}</Badge>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>
          <IntegrityScan />
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div className="flex flex-col gap-1">
                <CardTitle>Recent denied events</CardTitle>
                <CardDescription>The latest blocked actions across all accounts</CardDescription>
              </div>
              <Button asChild variant="secondary" size="sm">
                <Link to="/activity?scope=all&result=DENIED">Open audit log</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {data.recentDenied.length ? (
                <ActivityTimeline items={data.recentDenied} />
              ) : (
                <p className="text-sm text-muted-foreground">Nothing has been blocked yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
