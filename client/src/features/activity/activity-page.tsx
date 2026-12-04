import { useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  History,
  ListFilter,
  Rows3,
  Waypoints,
} from 'lucide-react';
import { toast } from 'sonner';
import { saveFrom } from '@/api/client';
import { useAudit } from '@/api/hooks';
import type { AuditParams } from '@/api/hooks';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/features/auth/auth-context';
import { ACTION_LABELS, describeAudit, isAlarming } from '@/lib/describe-audit';
import { cn } from '@/lib/cn';
import { ActionIcon } from './action-icon';
import { ActivityTimeline } from './activity-timeline';

const LIMIT = 25;

/** Start/end of a local yyyy-mm-dd day as ISO, for the from/to filters. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

export function ActivityPage() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const [params, setParams] = useSearchParams();
  const scope = isAdmin && params.get('scope') === 'all' ? 'admin' : 'mine';
  const action = params.get('action') ?? 'all';
  const result = params.get('result') ?? 'all';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const userFilter = params.get('user') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const view = params.get('view') === 'table' ? 'table' : 'timeline';
  const [userInput, setUserInput] = useState(userFilter);
  const [exporting, setExporting] = useState(false);

  const query: AuditParams = {
    action: action === 'all' ? undefined : action,
    result: result === 'all' ? undefined : result,
    from: dayStart(from),
    to: dayEnd(to),
    user: scope === 'admin' && userFilter ? userFilter : undefined,
    page,
    limit: LIMIT,
  };
  const audit = useAudit(scope, query);
  const items = audit.data?.items ?? [];
  const total = audit.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / LIMIT));

  const update = (changes: Record<string, string | null>, resetPage = true) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          // "all" clears a filter, but for scope it is the value itself.
          if (v === null || v === '' || (v === 'all' && k !== 'scope')) next.delete(k);
          else next.set(k, v);
        }
        if (resetPage && !('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true },
    );

  const exportCsv = async () => {
    setExporting(true);
    try {
      await saveFrom('/api/admin/audit', 'audit-log.csv', {
        action: query.action,
        result: query.result,
        from: query.from,
        to: query.to,
        user: query.user,
        format: 'csv',
      });
      toast.success('Audit log exported', {
        description: 'CSV with up to 10,000 entries matching your filters.',
      });
    } catch (err) {
      toast.error('Export failed', { description: err instanceof Error ? err.message : undefined });
    } finally {
      setExporting(false);
    }
  };

  const filtered = action !== 'all' || result !== 'all' || from || to || userFilter;

  return (
    <>
      <PageHeader
        title="Activity"
        description={
          scope === 'admin'
            ? 'The global, append-only audit log for every account.'
            : 'Your actions, and everything that happens to your files. Entries can’t be edited or deleted.'
        }
        actions={
          scope === 'admin' ? (
            <Button
              variant="secondary"
              onClick={() => void exportCsv()}
              loading={exporting}
              data-testid="export-csv"
            >
              <FileDown aria-hidden />
              Export CSV
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-col gap-3 rounded-card border border-border bg-surface p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <div
              className="flex rounded-input border border-border p-0.5"
              role="group"
              aria-label="Scope"
            >
              {(
                [
                  ['mine', 'My activity'],
                  ['all', 'All users'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={(scope === 'admin' ? 'all' : 'mine') === v}
                  onClick={() => update({ scope: v === 'all' ? 'all' : null, user: null })}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    (scope === 'admin' ? 'all' : 'mine') === v
                      ? 'bg-subtle text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <ListFilter className="size-4" aria-hidden />
            Filters
          </span>
          <Select value={action} onValueChange={(v) => update({ action: v })}>
            <SelectTrigger className="w-[170px]" aria-label="Filter by action">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All actions</SelectItem>
              {Object.entries(ACTION_LABELS).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={result} onValueChange={(v) => update({ result: v })}>
            <SelectTrigger className="w-[130px]" aria-label="Filter by result">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any result</SelectItem>
              <SelectItem value="ALLOWED">Allowed</SelectItem>
              <SelectItem value="DENIED">Denied</SelectItem>
            </SelectContent>
          </Select>
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <label htmlFor="activity-from">From</label>
            <Input
              id="activity-from"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => update({ from: e.target.value })}
              className="h-9 w-[150px]"
            />
          </span>
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <label htmlFor="activity-to">To</label>
            <Input
              id="activity-to"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => update({ to: e.target.value })}
              className="h-9 w-[150px]"
            />
          </span>
          {scope === 'admin' && (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                update({ user: userInput.trim() || null });
              }}
            >
              <Input
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder="User email"
                aria-label="Filter by user email"
                className="h-9 w-[200px]"
              />
              <Button type="submit" variant="secondary" size="sm">
                Apply
              </Button>
            </form>
          )}
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setUserInput('');
                update({ action: null, result: null, from: null, to: null, user: null });
              }}
            >
              Clear
            </Button>
          )}
          <div
            className="ml-auto flex rounded-input border border-border p-0.5"
            role="group"
            aria-label="Layout"
          >
            {(
              [
                ['timeline', Waypoints, 'Timeline'],
                ['table', Rows3, 'Table'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => update({ view: v === 'table' ? 'table' : null }, false)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  view === v
                    ? 'bg-subtle text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {audit.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : audit.isError ? (
        <ErrorState
          title="Couldn’t load activity"
          error={audit.error}
          onRetry={() => void audit.refetch()}
          retrying={audit.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={filtered ? 'No matching activity' : 'No activity yet'}
          description={
            filtered
              ? 'Try widening the filters.'
              : 'Uploads, shares, downloads and sign-ins will appear here.'
          }
        />
      ) : view === 'timeline' ? (
        <div className="rounded-card border border-border bg-surface p-5 shadow-xs">
          <ActivityTimeline items={items} />
        </div>
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface shadow-xs">
          <table className="w-full min-w-[760px] text-left text-sm" aria-label="Audit log">
            <thead className="border-b border-border bg-subtle/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Time
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Event
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Result
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  User
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  IP
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((e) => {
                const alarm = isAlarming(e);
                return (
                  <tr
                    key={e.id}
                    className={cn(alarm && 'bg-danger-soft/40')}
                    data-testid="audit-row"
                    data-result={e.result}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                      <RelativeTime date={e.createdAt} />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <ActionIcon action={e.action} result={e.result} />
                        <span
                          className={cn(alarm ? 'font-medium text-danger-text' : 'text-foreground')}
                        >
                          {describeAudit(e, user)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {e.result === 'DENIED' ? (
                        <Badge tone="danger" dot>
                          Denied
                        </Badge>
                      ) : (
                        <Badge tone="success" dot>
                          Allowed
                        </Badge>
                      )}
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-2.5 text-foreground">
                      {e.actorEmail ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted-foreground">
                      {e.ip ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > LIMIT && (
        <nav
          className="mt-4 flex items-center justify-between text-sm text-muted-foreground"
          aria-label="Pagination"
        >
          <span className="tabular-nums">
            {(page - 1) * LIMIT + 1}–{Math.min(page * LIMIT, total)} of {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => update({ page: String(page - 1) }, false)}
            >
              <ChevronLeft aria-hidden />
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= pages}
              onClick={() => update({ page: String(page + 1) }, false)}
            >
              Next
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </>
  );
}
