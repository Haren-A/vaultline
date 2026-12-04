import { ChevronDown, Clock, FileText, Globe, Hash, UserRound } from 'lucide-react';
import type { CryptoTrace } from '@/api/types';
import { RelativeTime } from '@/components/relative-time';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import { traceKind } from './trace-kinds';

const iconTone = {
  neutral: 'bg-subtle text-muted-foreground',
  primary: 'bg-primary-soft text-primary-emphasis',
  success: 'bg-success-soft text-success-text',
  warning: 'bg-warning-soft text-warning-text',
  danger: 'bg-danger-soft text-danger-text',
  info: 'bg-info-soft text-info-text',
} as const;

function formatMs(ms: number) {
  return ms < 1 ? '<1 ms' : ms < 100 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`;
}

/** One trace: a header that toggles the numbered flow of steps underneath. */
export function TraceCard({
  trace,
  expanded,
  onToggle,
  showIp,
}: {
  trace: CryptoTrace;
  expanded: boolean;
  onToggle: () => void;
  showIp: boolean;
}) {
  const meta = traceKind(trace.kind);
  const Icon = meta.icon;
  const stepsId = `trace-steps-${trace.id}`;
  return (
    <article
      className={cn(
        'overflow-hidden rounded-card border bg-surface shadow-xs',
        meta.tone === 'danger' ? 'border-danger/30' : 'border-border',
      )}
      data-testid="trace"
      data-kind={trace.kind}
    >
      <h2 className="text-base">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={stepsId}
          className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-fast hover:bg-subtle/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span
            className={cn(
              'mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg',
              iconTone[meta.tone],
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{trace.title}</span>
              <Badge tone={meta.tone}>{meta.label}</Badge>
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-normal text-muted-foreground">
              <span className="flex items-center gap-1">
                <UserRound className="size-3.5" aria-hidden />
                {trace.actorEmail ?? 'Unverified caller'}
              </span>
              {trace.fileName && (
                <span className="flex min-w-0 items-center gap-1">
                  <FileText className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{trace.fileName}</span>
                </span>
              )}
              {trace.durationMs !== null && (
                <span className="flex items-center gap-1 tabular-nums">
                  <Clock className="size-3.5" aria-hidden />
                  {formatMs(trace.durationMs)}
                </span>
              )}
              {showIp && trace.ip && (
                <span className="flex items-center gap-1 font-mono">
                  <Globe className="size-3.5" aria-hidden />
                  {trace.ip}
                </span>
              )}
              <RelativeTime date={trace.createdAt} />
            </span>
          </span>
          <ChevronDown
            className={cn(
              'mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform duration-fast',
              expanded && 'rotate-180',
            )}
            aria-hidden
          />
        </button>
      </h2>
      {expanded && (
        <div id={stepsId} className="border-t border-border px-4 pb-4 pt-3">
          <ol className="relative flex flex-col" aria-label="Steps">
            {trace.steps.map((step, i) => (
              <li key={i} className="relative flex gap-3 pb-3 last:pb-0" data-testid="trace-step">
                {i < trace.steps.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute left-[11px] top-6 h-[calc(100%-16px)] w-px bg-border"
                  />
                )}
                <span
                  aria-hidden
                  className={cn(
                    'relative z-10 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums',
                    meta.tone === 'danger' && i === trace.steps.length - 1
                      ? 'border-danger/30 bg-danger-soft text-danger-text'
                      : 'border-border bg-surface text-muted-foreground',
                  )}
                >
                  {i + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-sm font-medium text-foreground">
                    {step.label.replace(/^\s*\d+\.\s*/, '').trim()}
                  </p>
                  <p className="break-words rounded-md bg-subtle px-2.5 py-1.5 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                    {step.value}
                  </p>
                  {step.note && <p className="text-xs text-muted-foreground">{step.note}</p>}
                </div>
              </li>
            ))}
          </ol>
          {trace.requestId && (
            <p className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5 text-xs text-muted-foreground">
              <Hash className="size-3.5" aria-hidden />
              Request <span className="font-mono">{trace.requestId}</span>
              <span className="hidden sm:inline">
                · the same id is on the matching audit-log entry
              </span>
            </p>
          )}
        </div>
      )}
    </article>
  );
}
