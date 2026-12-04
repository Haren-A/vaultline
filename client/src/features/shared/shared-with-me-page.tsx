import { useSearchParams } from 'react-router';
import { Clock, Eye, Inbox } from 'lucide-react';
import { useSharedFiles } from '@/api/hooks';
import type { SharedFile } from '@/api/types';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip } from '@/components/ui/tooltip';
import { DownloadButton, FileDetailsDrawer, OpenButton } from '@/features/files/file-details';
import { FileIcon } from '@/features/files/file-icon';
import { formatBytes, formatExactTime, formatRelativeTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { canPreview } from '@/lib/file-kind';

function Expiry({ expiresAt }: { expiresAt: string | null }) {
  if (!expiresAt) return <span className="text-sm text-muted-foreground">No expiry</span>;
  const soon = new Date(expiresAt).getTime() - Date.now() < 24 * 3600 * 1000;
  return (
    <span
      className={cn(
        'flex items-center gap-1 text-sm',
        soon ? 'font-medium text-warning-text' : 'text-muted-foreground',
      )}
      title={formatExactTime(expiresAt)}
    >
      <Clock className="size-3.5" aria-hidden />
      Expires {formatRelativeTime(expiresAt)}
    </span>
  );
}

function LevelBadge({ level }: { level: SharedFile['permission']['level'] }) {
  return level === 'DOWNLOAD' ? (
    <Badge tone="success">Can download</Badge>
  ) : (
    <Badge tone="info">View only</Badge>
  );
}

/** Open (read it here) and Download, side by side. View-only recipients use Open. */
function RowActions({ file }: { file: SharedFile }) {
  const target = {
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    access: file.permission.level,
  };
  const noPreview = !canPreview(file.mimeType);
  return (
    <div className="flex items-center justify-end gap-1.5">
      {noPreview && file.permission.level === 'VIEW' && (
        <Tooltip content="This file type can’t be shown in the browser. Ask the owner for download access.">
          <span className="inline-flex">
            <Button
              size="sm"
              variant="soft"
              disabled
              aria-label={`Open ${file.originalName} (not available for this file type)`}
            >
              <Eye aria-hidden />
              Open
            </Button>
          </span>
        </Tooltip>
      )}
      <OpenButton
        file={target}
        size="sm"
        variant={file.permission.level === 'VIEW' ? 'primary' : 'soft'}
      />
      <DownloadButton file={target} size="sm" variant="secondary" />
    </div>
  );
}

export function SharedWithMePage() {
  const { data, isLoading, isError, error, refetch, isFetching } = useSharedFiles();
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  const setOpen = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('open', id);
        else next.delete('open');
        return next;
      },
      { replace: true },
    );
  const items = data ?? [];

  return (
    <>
      <PageHeader
        title="Shared with me"
        description="Files other people have shared with you. Access can change at any time."
      />
      {isLoading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : isError ? (
        <ErrorState
          title="Couldn’t load shared files"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title="Nothing shared with you yet"
          description="When someone shares a file with you, it appears here and you get a notification."
        />
      ) : (
        <div className="overflow-hidden rounded-card border border-border bg-surface shadow-xs">
          <table className="hidden w-full text-left md:table" aria-label="Files shared with me">
            <thead className="border-b border-border bg-subtle/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-full px-4 py-2.5 font-medium">
                  Name
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Owner
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Permission
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                  Expiry
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((f) => (
                <tr
                  key={f.id}
                  className="transition-colors duration-fast hover:bg-primary-soft/40"
                  data-testid="shared-row"
                >
                  <td className="max-w-0 px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <FileIcon mimeType={f.mimeType} />
                      <div className="flex min-w-0 flex-col">
                        <button
                          type="button"
                          onClick={() => setOpen(f.id)}
                          className="truncate rounded text-left font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title={f.originalName}
                        >
                          {f.originalName}
                        </button>
                        <span className="truncate text-xs text-muted-foreground">
                          {formatBytes(f.size)} · shared{' '}
                          <RelativeTime date={f.permission.sharedAt} />
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className="flex items-center gap-2 text-sm text-foreground">
                      <Avatar email={f.owner.email} size="sm" decorative />
                      <span className="truncate">{f.owner.email}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <LevelBadge level={f.permission.level} />
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-2.5 lg:table-cell">
                    <Expiry expiresAt={f.permission.expiresAt} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <RowActions file={f} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-border md:hidden" aria-label="Files shared with me">
            {items.map((f) => (
              <li key={f.id} className="flex flex-col gap-2.5 p-3">
                <div className="flex items-center gap-3">
                  <FileIcon mimeType={f.mimeType} />
                  <button
                    type="button"
                    onClick={() => setOpen(f.id)}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="truncate font-medium text-foreground">{f.originalName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      from {f.owner.email}
                    </span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <LevelBadge level={f.permission.level} />
                    <Expiry expiresAt={f.permission.expiresAt} />
                  </div>
                  <RowActions file={f} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <FileDetailsDrawer fileId={openId} onClose={() => setOpen(null)} />
    </>
  );
}
