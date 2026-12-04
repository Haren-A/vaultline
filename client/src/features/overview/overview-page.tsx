import { Link } from 'react-router';
import {
  ArrowRight,
  CloudUpload,
  Eye,
  FolderLock,
  History,
  MousePointerClick,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserX,
  UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useStats } from '@/api/hooks';
import type { Trend } from '@/api/types';
import { SparkBars } from '@/components/charts/spark-bars';
import { RelativeTime } from '@/components/relative-time';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/features/auth/auth-context';
import { ActivityTimeline } from '@/features/activity/activity-timeline';
import { FileIcon } from '@/features/files/file-icon';
import { useUploads } from '@/features/files/upload-context';
import { describeAudit } from '@/lib/describe-audit';
import { firstNameFromEmail, formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';

const TONES = {
  violet: {
    card: 'from-primary-soft border-primary/15',
    icon: 'bg-primary text-primary-foreground',
  },
  coral: { card: 'from-accent-soft border-accent/20', icon: 'bg-accent-soft text-accent-text' },
  teal: { card: 'from-info-soft border-info/20', icon: 'bg-info-soft text-info-text' },
  green: { card: 'from-success-soft border-success/20', icon: 'bg-success-soft text-success-text' },
  danger: { card: 'from-danger-soft border-danger/30', icon: 'bg-danger-soft text-danger-text' },
} as const;

const STEPS: { title: string; body: string; to: string; cta: string; icon: LucideIcon }[] = [
  {
    title: 'Upload a file',
    body: 'Press Upload files, or drop files on My Files. Each one is encrypted with its own key.',
    to: '/files',
    cta: 'My Files',
    icon: CloudUpload,
  },
  {
    title: 'Press Share',
    body: 'Every file in My Files has a Share button. Type the person’s email.',
    to: '/files',
    cta: 'My Files',
    icon: Share2,
  },
  {
    title: 'Pick View only or Download',
    body: 'View only: they can open and read it here, but not save it. Download: they can also save a copy.',
    to: '/files',
    cta: 'My Files',
    icon: Eye,
  },
  {
    title: 'They press Open',
    body: 'The other person signs in, goes to Shared with me and presses Open to read the file.',
    to: '/shared',
    cta: 'Shared with me',
    icon: MousePointerClick,
  },
  {
    title: 'Change or stop sharing',
    body: 'Click a file’s name to see who has access. Switch View/Download or press Revoke any time.',
    to: '/files',
    cta: 'My Files',
    icon: UserX,
  },
  {
    title: 'See who did what',
    body: 'Activity lists every open, download and blocked attempt on your files.',
    to: '/activity',
    cta: 'Activity',
    icon: History,
  },
];

const STEP_COLORS = [
  'bg-primary text-primary-foreground',
  'bg-accent-soft text-accent-text',
  'bg-info-soft text-info-text',
  'bg-success-soft text-success-text',
  'bg-warning-soft text-warning-text',
  'bg-primary-soft text-primary-emphasis',
];

/** A short how-to, right on the Overview. */
function HowToCard() {
  return (
    <Card className="overflow-hidden" data-testid="how-to">
      <CardHeader className="border-b border-border bg-gradient-to-r from-primary-soft to-accent-soft/60">
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary-emphasis" aria-hidden />
          How to use Vaultline
        </CardTitle>
        <p className="text-sm text-muted-foreground">Share a file safely in a few steps.</p>
      </CardHeader>
      <CardContent className="pt-4">
        <ol className="flex flex-col">
          {STEPS.map((step, i) => (
            <li key={step.title} className="relative flex gap-3 pb-3.5 last:pb-0">
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden
                  className="absolute left-[15px] top-9 h-[calc(100%-2.5rem)] w-px bg-border"
                />
              )}
              <span
                className={cn(
                  'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                  STEP_COLORS[i % STEP_COLORS.length],
                )}
                aria-hidden
              >
                {i + 1}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5 pt-1">
                <span className="flex items-center gap-1.5 font-semibold text-foreground">
                  <span className="sr-only">Step {i + 1}: </span>
                  {step.title}
                  <step.icon className="size-3.5 text-muted-foreground" aria-hidden />
                </span>
                <span className="text-sm text-muted-foreground">
                  {step.body}{' '}
                  <Link
                    to={step.to}
                    className="whitespace-nowrap rounded font-medium text-primary-emphasis hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {step.cta} →<span className="sr-only"> ({step.title})</span>
                  </Link>
                </span>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function StatCard({
  icon: Icon,
  label,
  trend,
  to,
  alarm,
  sub,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  trend: Trend;
  to: string;
  alarm?: boolean;
  sub: string;
  tone: keyof typeof TONES;
}) {
  const week = trend.trend.reduce((a, b) => a + b, 0);
  const t = TONES[alarm && trend.count > 0 ? 'danger' : tone];
  return (
    <Link
      to={to}
      className="group rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="stat-card"
    >
      <Card
        className={cn(
          'flex h-full flex-col gap-3 bg-gradient-to-br to-surface to-60% p-4 transition-all duration-fast group-hover:-translate-y-0.5 group-hover:shadow-md',
          t.card,
        )}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={cn(
                'inline-flex size-8 items-center justify-center rounded-xl [&_svg]:size-4',
                t.icon,
              )}
            >
              <Icon aria-hidden />
            </span>
            {label}
          </span>
          <ArrowRight
            className="size-4 text-muted-foreground opacity-0 transition-opacity duration-fast group-hover:opacity-100"
            aria-hidden
          />
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-col">
            <span
              className={cn(
                'text-2xl font-semibold tabular-nums',
                alarm && trend.count > 0 ? 'text-danger-text' : 'text-foreground',
              )}
            >
              {trend.count.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground">
              {week > 0 ? `+${week} this week` : 'none this week'} · {sub}
            </span>
          </div>
          <SparkBars values={trend.trend} label={label} />
        </div>
      </Card>
    </Link>
  );
}

export function OverviewPage() {
  const user = useUser();
  const { data, isLoading, isError, error, refetch, isFetching } = useStats();
  const { openPicker } = useUploads();
  const name = firstNameFromEmail(user.email);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  if (isError && !data) {
    return (
      <ErrorState
        title="Couldn’t load your overview"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  }
  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-2/3" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  const threats = data.securityEvents7d.count;
  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-card bg-gradient-to-br from-primary to-primary-hover p-5 text-white shadow-md shadow-primary/20 md:p-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-accent/40 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight text-white">
              {greeting}, {name}
            </h1>
            <p className="flex items-center gap-2 text-white">
              {threats > 0 ? (
                <>
                  <ShieldAlert className="size-4 shrink-0" aria-hidden />
                  {threats} security event{threats === 1 ? '' : 's'} involving you this week. All
                  were blocked.
                </>
              ) : (
                <>
                  <ShieldCheck className="size-4 shrink-0" aria-hidden />
                  No security events this week. {data.files.count} file
                  {data.files.count === 1 ? '' : 's'} encrypted, {formatBytes(data.storage.used)}{' '}
                  stored.
                </>
              )}
            </p>
          </div>
          <Button
            onClick={openPicker}
            size="lg"
            className="bg-white text-[#5b21b6] shadow-sm hover:bg-white/90"
          >
            <CloudUpload aria-hidden />
            Upload files
          </Button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={FolderLock}
          label="Encrypted files"
          trend={data.files}
          to="/files"
          tone="violet"
          sub={formatBytes(data.storage.used)}
        />
        <StatCard
          icon={Share2}
          label="Active shares"
          trend={data.outgoingShares}
          to="/files"
          tone="coral"
          sub="people you’ve shared with"
        />
        <StatCard
          icon={UsersRound}
          label="Shared with me"
          trend={data.sharedWithMe}
          to="/shared"
          tone="teal"
          sub="files you can open"
        />
        <StatCard
          icon={ShieldAlert}
          label="Security events"
          trend={data.securityEvents7d}
          to="/activity?result=DENIED"
          alarm
          tone="green"
          sub="last 7 days"
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent activity</CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link to="/activity">
                View all
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.recentActivity.length ? (
              <ActivityTimeline items={data.recentActivity} dense />
            ) : (
              <p className="text-sm text-muted-foreground">
                Your uploads, shares and downloads will show up here.
              </p>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card className={cn(data.deniedAttempts.length > 0 && 'border-danger/30')}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldAlert
                  className={cn(
                    'size-4',
                    data.deniedAttempts.length ? 'text-danger-text' : 'text-muted-foreground',
                  )}
                  aria-hidden
                />
                Blocked attempts on your files
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.deniedAttempts.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ShieldCheck className="size-4 text-success-text" aria-hidden />
                  Nobody has tried to open your files without permission.
                </p>
              ) : (
                <ul className="flex flex-col gap-2.5" data-testid="denied-attempts">
                  {data.deniedAttempts.map((e) => (
                    <li key={e.id} className="flex flex-col rounded-lg bg-danger-soft/50 px-3 py-2">
                      <span className="text-sm font-medium text-danger-text">
                        {describeAudit(e, user)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {e.fileName} · {e.ip ?? 'unknown IP'} · <RelativeTime date={e.createdAt} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Recently shared with you</CardTitle>
              <Button asChild variant="ghost" size="sm">
                <Link to="/shared">
                  All
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {data.recentlyShared.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Files people share with you appear here.
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {data.recentlyShared.map((s) => (
                    <li key={s.fileId}>
                      <Link
                        to={`/shared?open=${s.fileId}`}
                        className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors duration-fast hover:bg-primary-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <FileIcon mimeType={s.mimeType} size="sm" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium text-foreground">
                            {s.fileName}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            from {s.ownerEmail}
                          </span>
                        </span>
                        {s.level === 'DOWNLOAD' ? (
                          <Badge tone="success">Download</Badge>
                        ) : (
                          <Badge tone="info">View</Badge>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <HowToCard />
        </div>
      </div>
    </div>
  );
}
