import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Binary, ChevronLeft, ChevronRight, ListFilter, ShieldCheck, X } from 'lucide-react';
import { useTraces } from '@/api/hooks';
import type { TraceParams } from '@/api/hooks';
import type { TraceKind } from '@/api/types';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { TRACE_KINDS } from './trace-kinds';
import { TraceCard } from './trace-card';

const LIMIT = 20;

/** Admin only (the route is wrapped in RequireAdmin and the API refuses everyone else). */
export function CryptoLogPage() {
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') ?? 'all';
  const file = params.get('file') ?? '';
  const userFilter = params.get('user') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [userInput, setUserInput] = useState(userFilter);
  // Ids the reader toggled; the newest entry starts open, everything else closed.
  const [toggled, setToggled] = useState<Set<string>>(new Set());

  const query: TraceParams = {
    kind: kind === 'all' ? undefined : kind,
    file: file || undefined,
    user: userFilter || undefined,
    page,
    limit: LIMIT,
  };
  const traces = useTraces(query);
  const items = traces.data?.items ?? [];
  const total = traces.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / LIMIT));
  const fileName = file ? items.find((t) => t.file === file)?.fileName : undefined;

  const update = (changes: Record<string, string | null>, resetPage = true) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === '' || v === 'all') next.delete(k);
          else next.set(k, v);
        }
        if (resetPage && !('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true },
    );

  const isOpen = (id: string, index: number) =>
    toggled.has(id) ? index !== 0 || page !== 1 : index === 0 && page === 1;
  const toggle = (id: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const filtered = kind !== 'all' || file || userFilter;

  return (
    <>
      <PageHeader
        title="Crypto log"
        description="Step by step, what the cryptography and access checks did for every account, including attempts by callers who could not prove who they are."
      />

      <p className="mb-4 flex items-start gap-2 rounded-card border border-border bg-subtle/50 px-3.5 py-2.5 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <span>
          Only public values are shown: algorithms, parameters, IVs, salts, authentication tags,
          wrapped keys and key fingerprints. Keys, passwords and tokens are never written here.
        </span>
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-card border border-border bg-surface p-3 shadow-xs">
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ListFilter className="size-4" aria-hidden />
          Filters
        </span>
        <Select value={kind} onValueChange={(v) => update({ kind: v })}>
          <SelectTrigger className="w-[190px]" aria-label="Filter by event">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {(Object.keys(TRACE_KINDS) as TraceKind[]).map((k) => (
              <SelectItem key={k} value={k}>
                {TRACE_KINDS[k].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
        {file && (
          <span className="flex items-center gap-1 rounded-full border border-border bg-subtle py-0.5 pl-2.5 pr-1 text-sm text-foreground">
            File:{' '}
            <span className="max-w-[180px] truncate font-medium">{fileName ?? 'selected'}</span>
            <button
              type="button"
              onClick={() => update({ file: null })}
              aria-label="Show every file"
              className="rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setUserInput('');
              update({ kind: null, file: null, user: null });
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {traces.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : traces.isError ? (
        <ErrorState
          title="Couldn’t load the crypto log"
          error={traces.error}
          onRetry={() => void traces.refetch()}
          retrying={traces.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Binary />}
          title={filtered ? 'No matching entries' : 'Nothing logged yet'}
          description={
            filtered
              ? 'Try widening the filters.'
              : 'Sign in, upload, open or share a file, and each step of the cryptography appears here.'
          }
        />
      ) : (
        <div className="flex flex-col gap-3" data-testid="trace-list">
          {items.map((t, i) => (
            <TraceCard
              key={t.id}
              trace={t}
              expanded={isOpen(t.id, i)}
              onToggle={() => toggle(t.id)}
              showIp
            />
          ))}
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
