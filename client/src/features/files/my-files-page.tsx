import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  FolderLock,
  LayoutGrid,
  List,
  Lock,
  Search,
  SearchX,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useDeleteFile, useFiles } from '@/api/hooks';
import type { FileItem } from '@/api/types';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { AvatarStack } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
import { Tooltip } from '@/components/ui/tooltip';
import { UPLOAD_HELP } from '@/lib/file-kind';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/cn';
import { FileDetailsDrawer, OpenButton } from './file-details';
import { FileIcon } from './file-icon';
import { FileRowMenu } from './file-row-menu';
import type { RowAction } from './file-row-menu';
import { RenameDialog } from './rename-dialog';
import { ShareDialog } from './share-dialog';
import { useDownload } from './use-download';
import { useUploads } from './upload-context';

const PAGE_SIZE = 20;
const VIEW_KEY = 'vaultline-files-view';

function EncryptedBadge() {
  return (
    <Tooltip content="Encrypted at rest with AES-256-GCM">
      <span>
        <Badge tone="success" mono className="gap-1">
          <Lock className="size-3" aria-hidden />
          AES-256-GCM
        </Badge>
      </span>
    </Tooltip>
  );
}

/** Always-visible share action for a row (the main thing people come to do). */
function ShareButton({
  file,
  onShare,
  className,
}: {
  file: FileItem;
  onShare: () => void;
  className?: string;
}) {
  return (
    <Button
      size="sm"
      variant="soft"
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        onShare();
      }}
      aria-label={`Share ${file.originalName}`}
    >
      <Share2 aria-hidden />
      Share
    </Button>
  );
}

function SharedCell({ file }: { file: FileItem }) {
  if (!file.sharedWith.length)
    return <span className="text-sm text-muted-foreground">Only you</span>;
  return <AvatarStack emails={file.sharedWith.map((s) => s.email)} max={3} size="sm" />;
}

export function MyFilesPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const sort = params.get('sort') ?? '-createdAt';
  const type = params.get('type') ?? 'all';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const openId = params.get('open');
  const [search, setSearch] = useState(q);
  const [view, setView] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [shareFile, setShareFile] = useState<FileItem | null>(null);
  const [renameFile, setRenameFile] = useState<FileItem | null>(null);
  const [deleteFile, setDeleteFile] = useState<FileItem | null>(null);
  const { openPicker } = useUploads();
  const { download } = useDownload();
  const del = useDeleteFile();

  const files = useFiles({
    q: q || undefined,
    sort,
    type: type === 'all' ? undefined : type,
    page,
    limit: PAGE_SIZE,
  });
  const items = files.data?.items ?? [];
  const total = files.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => setSearch(q), [q]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== q) update({ q: search.trim() || null, page: null });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(changes: Record<string, string | null>) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  }

  const setViewMode = (v: 'list' | 'grid') => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* preference only */
    }
  };

  const act = (file: FileItem, action: RowAction) => {
    if (action === 'details') update({ open: file.id });
    if (action === 'download') void download(file.id, file.originalName);
    if (action === 'share') setShareFile(file);
    if (action === 'rename') setRenameFile(file);
    if (action === 'delete') setDeleteFile(file);
  };

  const filtered = Boolean(q) || type !== 'all';

  return (
    <>
      <PageHeader
        title="My Files"
        description="Everything here is encrypted with its own key before it touches the disk."
        actions={
          <Button onClick={openPicker} data-testid="upload-button">
            <CloudUpload aria-hidden />
            Upload files
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
        <div className="flex-1">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name"
            aria-label="Filter files by name"
            leadingIcon={<Search />}
            className="md:max-w-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={type}
            onValueChange={(v) => update({ type: v === 'all' ? null : v, page: null })}
          >
            <SelectTrigger className="w-[150px]" aria-label="Filter by type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="pdf">PDF</SelectItem>
              <SelectItem value="office">Office</SelectItem>
              <SelectItem value="image">Images</SelectItem>
              <SelectItem value="text">Text</SelectItem>
              <SelectItem value="zip">ZIP</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(v) => update({ sort: v === '-createdAt' ? null : v, page: null })}
          >
            <SelectTrigger className="w-[160px]" aria-label="Sort files">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="-createdAt">Newest first</SelectItem>
              <SelectItem value="createdAt">Oldest first</SelectItem>
              <SelectItem value="name">Name A–Z</SelectItem>
              <SelectItem value="-name">Name Z–A</SelectItem>
              <SelectItem value="-size">Largest first</SelectItem>
              <SelectItem value="size">Smallest first</SelectItem>
            </SelectContent>
          </Select>
          <div
            className="flex rounded-input border border-border bg-surface p-0.5"
            role="group"
            aria-label="View"
          >
            {(
              [
                { v: 'list', icon: List, label: 'List view' },
                { v: 'grid', icon: LayoutGrid, label: 'Grid view' },
              ] as const
            ).map(({ v, icon: Icon, label }) => (
              <button
                key={v}
                type="button"
                onClick={() => setViewMode(v)}
                aria-pressed={view === v}
                aria-label={label}
                className={cn(
                  'inline-flex size-8 items-center justify-center rounded-md transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  view === v
                    ? 'bg-subtle text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden />
              </button>
            ))}
          </div>
        </div>
      </div>

      {files.isLoading ? (
        <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-1 py-1.5">
              <Skeleton className="size-9 rounded-lg" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="hidden h-4 w-24 md:block" />
            </div>
          ))}
        </div>
      ) : files.isError ? (
        <ErrorState
          title="Couldn’t load your files"
          error={files.error}
          onRetry={() => void files.refetch()}
          retrying={files.isFetching}
        />
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<SearchX />}
            title="No files match"
            description="Try a different name or clear the filters."
            action={
              <Button
                variant="secondary"
                onClick={() => update({ q: null, type: null, page: null })}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<FolderLock />}
            title="Your vault is empty"
            description={`Drop files anywhere on this page, or choose them from your computer. ${UPLOAD_HELP}`}
            action={
              <Button onClick={openPicker}>
                <CloudUpload aria-hidden />
                Upload files
              </Button>
            }
          />
        )
      ) : view === 'grid' ? (
        <ul
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          aria-label="Files"
        >
          {items.map((f) => (
            <li key={f.id}>
              <div className="group relative flex h-full flex-col gap-3 rounded-card border border-border bg-surface p-4 shadow-xs transition-all duration-fast hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                <div className="flex items-start justify-between">
                  <FileIcon mimeType={f.mimeType} size="lg" />
                  <div className="relative z-10">
                    <FileRowMenu name={f.originalName} onAction={(a) => act(f, a)} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => update({ open: f.id })}
                  className="text-left after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  <span className="line-clamp-2 break-all font-semibold text-foreground">
                    {f.originalName}
                  </span>
                </button>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">{formatBytes(f.size)}</span>
                  <RelativeTime date={f.createdAt} />
                </div>
                <div className="flex items-center justify-between">
                  <EncryptedBadge />
                  <SharedCell file={f} />
                </div>
                <div className="relative z-10 mt-auto flex gap-2 border-t border-border pt-3">
                  <OpenButton
                    file={{ ...f, access: 'OWNER' }}
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                  />
                  <ShareButton file={f} onShare={() => setShareFile(f)} className="flex-1" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-card border border-border bg-surface shadow-xs">
          <table className="hidden w-full text-left md:table" aria-label="Files">
            <thead className="border-b border-border bg-subtle/50 text-xs font-medium text-muted-foreground">
              <tr>
                <th scope="col" className="w-full px-4 py-2.5 font-medium">
                  Name
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">
                  Shared with
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                  Protection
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
                  className="group cursor-pointer transition-colors duration-fast hover:bg-primary-soft/40"
                  onClick={() => update({ open: f.id })}
                  data-testid="file-row"
                >
                  <td className="max-w-0 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileIcon mimeType={f.mimeType} />
                      <div className="flex min-w-0 flex-col">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              update({ open: f.id });
                            }}
                            className="min-w-0 truncate rounded text-left font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            title={f.originalName}
                          >
                            {f.originalName}
                          </button>
                          {f.integrityStatus === 'FAILED' && (
                            <Badge tone="danger" className="shrink-0">
                              Integrity failed
                            </Badge>
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          <span className="tabular-nums">{formatBytes(f.size)}</span> · updated{' '}
                          <RelativeTime date={f.updatedAt} />
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <SharedCell file={f} />
                  </td>
                  <td className="hidden px-4 py-3 lg:table-cell">
                    <EncryptedBadge />
                  </td>
                  <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      <OpenButton file={{ ...f, access: 'OWNER' }} size="sm" variant="secondary" />
                      <ShareButton file={f} onShare={() => setShareFile(f)} />
                      <FileRowMenu name={f.originalName} onAction={(a) => act(f, a)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* Below 768px the table becomes a card list. */}
          <ul className="divide-y divide-border md:hidden" aria-label="Files">
            {items.map((f) => (
              <li key={f.id} className="flex flex-col gap-2.5 px-3 py-3">
                <div className="flex items-center gap-3">
                  <FileIcon mimeType={f.mimeType} />
                  <button
                    type="button"
                    onClick={() => update({ open: f.id })}
                    className="flex min-w-0 flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate font-semibold text-foreground">{f.originalName}</span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Lock className="size-3 text-success-text" aria-label="Encrypted" />
                      {formatBytes(f.size)} · <RelativeTime date={f.updatedAt} />
                    </span>
                  </button>
                  <FileRowMenu name={f.originalName} onAction={(a) => act(f, a)} />
                </div>
                <div className="flex gap-2 pl-12">
                  <OpenButton
                    file={{ ...f, access: 'OWNER' }}
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                  />
                  <ShareButton file={f} onShare={() => setShareFile(f)} className="flex-1" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {total > PAGE_SIZE && (
        <nav
          className="mt-4 flex items-center justify-between text-sm text-muted-foreground"
          aria-label="Pagination"
        >
          <span className="tabular-nums">
            {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => update({ page: String(page - 1) })}
            >
              <ChevronLeft aria-hidden />
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= pages}
              onClick={() => update({ page: String(page + 1) })}
            >
              Next
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </nav>
      )}

      <FileDetailsDrawer fileId={openId} onClose={() => update({ open: null })} />
      {shareFile && (
        <ShareDialog open onOpenChange={(o) => !o && setShareFile(null)} file={shareFile} />
      )}
      {renameFile && (
        <RenameDialog open onOpenChange={(o) => !o && setRenameFile(null)} file={renameFile} />
      )}
      <ConfirmDialog
        open={Boolean(deleteFile)}
        onOpenChange={(o) => !o && setDeleteFile(null)}
        title={`Delete ${deleteFile?.originalName ?? ''}?`}
        description={
          deleteFile?.sharedWith.length
            ? `The encrypted file is erased and ${deleteFile.sharedWith.map((s) => s.email).join(', ')} will lose access. The audit trail is kept. This can’t be undone.`
            : 'The encrypted file is erased. The audit trail is kept. This can’t be undone.'
        }
        confirmLabel="Delete file"
        tone="danger"
        loading={del.isPending}
        onConfirm={() => {
          if (!deleteFile) return;
          del.mutate(
            { id: deleteFile.id, name: deleteFile.originalName },
            {
              onSuccess: () => {
                toast.success('File deleted', { description: deleteFile.originalName });
                setDeleteFile(null);
              },
              onError: (err) =>
                toast.error('Couldn’t delete the file', { description: err.message }),
            },
          );
        }}
      />
    </>
  );
}
