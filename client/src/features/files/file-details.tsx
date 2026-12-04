import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  CalendarDays,
  Download,
  Eye,
  FileType,
  HardDrive,
  History,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { useDeleteFile, useFile, useFileActivity } from '@/api/hooks';
import type { FileDetail } from '@/api/types';
import { RelativeTime } from '@/components/relative-time';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip } from '@/components/ui/tooltip';
import { ActivityTimeline } from '@/features/activity/activity-timeline';
import { cn } from '@/lib/cn';
import { KIND_META, canPreview, fileKind } from '@/lib/file-kind';
import { formatBytes, formatExactTime } from '@/lib/format';
import { AccessList } from './access-list';
import { EncryptionCard } from './encryption-card';
import { FileIcon } from './file-icon';
import { FileViewer } from './file-viewer';
import { RenameDialog } from './rename-dialog';
import { ShareDialog } from './share-dialog';
import { useDownload } from './use-download';

export function AccessBadge({ access }: { access: FileDetail['access'] }) {
  if (access === 'OWNER') return <Badge tone="primary">Owner</Badge>;
  return access === 'DOWNLOAD' ? (
    <Badge tone="success">Can download</Badge>
  ) : (
    <Badge tone="info">View only</Badge>
  );
}

export function DownloadButton({
  file,
  size = 'md',
  variant = 'primary',
}: {
  file: { id: string; originalName: string; access: FileDetail['access'] };
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary' | 'soft';
}) {
  const { download, pending } = useDownload();
  const viewOnly = file.access === 'VIEW';
  const button = (
    <Button
      size={size}
      variant={variant}
      disabled={viewOnly}
      loading={pending === file.id}
      onClick={() => void download(file.id, file.originalName)}
      aria-label={
        viewOnly
          ? `Download ${file.originalName} (not allowed: view only)`
          : `Download ${file.originalName}`
      }
    >
      <Download aria-hidden />
      Download
    </Button>
  );
  return viewOnly ? (
    <Tooltip content="You have view-only access. Ask the owner for download access.">
      {button}
    </Tooltip>
  ) : (
    button
  );
}

/**
 * Opens the file inside the app (PDF, image or text). This is what "View only" recipients use:
 * the server streams the decrypted file for display, never as a download.
 */
export function OpenButton({
  file,
  size = 'md',
  variant = 'soft',
  className,
  iconOnly = false,
}: {
  file: Pick<FileDetail, 'id' | 'originalName' | 'mimeType' | 'access'>;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary' | 'soft' | 'ghost';
  className?: string;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!canPreview(file.mimeType)) return null;
  return (
    <>
      <Button
        size={iconOnly ? 'icon' : size}
        variant={variant}
        className={className}
        onClick={() => setOpen(true)}
        aria-label={`Open ${file.originalName}`}
      >
        <Eye aria-hidden />
        {!iconOnly && 'Open'}
      </Button>
      <FileViewer file={file} open={open} onOpenChange={setOpen} />
    </>
  );
}

function Fact({ icon: Icon, children }: { icon: typeof CalendarDays; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {children}
    </span>
  );
}

/** The body of the details view, shared by the drawer and the full page. */
export function FileDetailsBody({ file, onDeleted }: { file: FileDetail; onDeleted?: () => void }) {
  const owner = file.access === 'OWNER';
  const activity = useFileActivity(file.id, owner);
  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const del = useDeleteFile();
  const kind = KIND_META[fileKind(file.mimeType)];
  const previewable = canPreview(file.mimeType);
  const expires = file.permission?.expiresAt;

  return (
    <div className="flex flex-col gap-6">
      {/* Summary card: what it is, whose it is, what you can do with it. */}
      <section
        aria-label="Summary"
        className="overflow-hidden rounded-card border border-primary/15 bg-gradient-to-br from-primary-soft via-surface to-accent-soft/70"
      >
        <div className="flex flex-col gap-3 px-4 pb-4 pt-3.5">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-foreground">
            <Fact icon={FileType}>{kind.label}</Fact>
            <Fact icon={HardDrive}>
              <span className="tabular-nums">{formatBytes(file.size)}</span>
            </Fact>
            <Fact icon={CalendarDays}>
              <span>
                Uploaded <RelativeTime date={file.createdAt} />
              </span>
            </Fact>
          </p>
          <div className="flex items-center gap-2.5 rounded-xl bg-surface/80 px-3 py-2 shadow-sm ring-1 ring-border/70">
            <Avatar email={file.owner.email} size="md" decorative />
            <div className="flex min-w-0 flex-col">
              <span className="text-xs text-muted-foreground">
                {owner ? 'Owner' : 'Shared with you by'}
              </span>
              <span className="truncate text-sm font-medium text-foreground">
                {owner ? 'You' : file.owner.email}
              </span>
            </div>
          </div>

          {!owner && (
            <div
              className={cn(
                'flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm',
                file.access === 'VIEW'
                  ? 'bg-info-soft text-info-text'
                  : 'bg-success-soft text-success-text',
              )}
            >
              {file.access === 'VIEW' ? (
                <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
              ) : (
                <Download className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              <p>
                <span className="font-semibold">
                  {file.access === 'VIEW'
                    ? previewable
                      ? 'You can open and read this file here.'
                      : 'View only, and this file type can’t be shown in the browser.'
                    : 'You can open and download this file.'}
                </span>{' '}
                {file.access === 'VIEW' &&
                  (previewable
                    ? 'Downloading is turned off by the owner.'
                    : 'Ask the owner for download access.')}{' '}
                <span className="whitespace-nowrap">
                  {expires ? `Access ends ${formatExactTime(expires)}.` : 'No expiry.'}
                </span>
              </p>
            </div>
          )}

          {/* Main actions: big, labelled, always visible. */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {owner ? (
              <>
                <Button className="col-span-2 sm:col-auto" onClick={() => setShareOpen(true)}>
                  <Share2 aria-hidden />
                  Share
                </Button>
                <OpenButton file={file} />
                <DownloadButton file={file} variant="secondary" />
              </>
            ) : (
              <>
                {previewable && <OpenButton file={file} variant="primary" />}
                <DownloadButton file={file} variant={previewable ? 'secondary' : 'primary'} />
              </>
            )}
          </div>
          {owner && (
            <div className="flex flex-wrap gap-1 border-t border-primary/10 pt-2">
              <Button size="sm" variant="ghost" onClick={() => setRenameOpen(true)}>
                <Pencil aria-hidden />
                Rename
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-danger-text hover:bg-danger-soft"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 aria-hidden />
                Delete
              </Button>
            </div>
          )}
        </div>
      </section>

      {owner && (
        <AccessList
          fileId={file.id}
          fileName={file.originalName}
          onShare={() => setShareOpen(true)}
        />
      )}

      <EncryptionCard file={file} />

      {owner && (
        <section aria-label="File activity" className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 font-semibold text-foreground">
            <History className="size-4 text-muted-foreground" aria-hidden />
            Activity
          </h3>
          {activity.isLoading ? (
            <Skeleton className="h-24" />
          ) : activity.data?.length ? (
            <ActivityTimeline items={activity.data.slice(0, 20)} dense />
          ) : (
            <p className="text-sm text-muted-foreground">No activity yet.</p>
          )}
        </section>
      )}

      {owner && (
        <>
          <ShareDialog open={shareOpen} onOpenChange={setShareOpen} file={file} />
          <RenameDialog open={renameOpen} onOpenChange={setRenameOpen} file={file} />
          <ConfirmDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            title={`Delete ${file.originalName}?`}
            description="The encrypted file is erased and everyone you shared it with loses access. The audit trail is kept. This can’t be undone."
            confirmLabel="Delete file"
            tone="danger"
            loading={del.isPending}
            onConfirm={() =>
              del.mutate(
                { id: file.id, name: file.originalName },
                {
                  onSuccess: () => {
                    toast.success('File deleted', { description: file.originalName });
                    setDeleteOpen(false);
                    onDeleted?.();
                  },
                  onError: (err) =>
                    toast.error('Couldn’t delete the file', { description: err.message }),
                },
              )
            }
          />
        </>
      )}
    </div>
  );
}

/** Right-hand drawer opened from My Files / Shared with me (state kept in ?open=<id>). */
export function FileDetailsDrawer({
  fileId,
  onClose,
}: {
  fileId: string | null;
  onClose: () => void;
}) {
  const { data: file, error, isLoading } = useFile(fileId);
  const navigate = useNavigate();
  const missing = error instanceof ApiError && error.status === 404;

  return (
    <Drawer open={Boolean(fileId)} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent aria-describedby={undefined} data-testid="file-drawer">
        <DrawerHeader>
          {file ? (
            <div className="flex items-center gap-3">
              <FileIcon mimeType={file.mimeType} size="lg" />
              <div className="flex min-w-0 flex-col gap-1">
                <DrawerTitle className="break-words text-md font-semibold text-foreground">
                  {file.originalName}
                </DrawerTitle>
                <div className="flex items-center gap-2">
                  <AccessBadge access={file.access} />
                  <Badge tone="success" mono>
                    AES-256-GCM
                  </Badge>
                </div>
              </div>
            </div>
          ) : (
            <DrawerTitle className="text-md font-semibold text-foreground">
              {missing ? 'File unavailable' : 'Loading file…'}
            </DrawerTitle>
          )}
          <DrawerDescription className="sr-only">
            File details, encryption and access
          </DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          {isLoading && (
            <div className="flex flex-col gap-4">
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-24" />
              <Skeleton className="h-40" />
            </div>
          )}
          {missing && (
            <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
              <p>This file doesn’t exist or you don’t have access to it any more.</p>
              <Button size="sm" variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          )}
          {file && (
            <FileDetailsBody
              file={file}
              onDeleted={() => {
                onClose();
                void navigate('/files', { replace: true });
              }}
            />
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
