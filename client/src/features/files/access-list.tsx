import { useState } from 'react';
import { Clock, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions, useRevokeAccess, useUpdatePermission } from '@/api/hooks';
import type { Permission, PermissionLevel } from '@/api/types';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { formatExactTime, formatRelativeTime } from '@/lib/format';

export function AccessList({
  fileId,
  fileName,
  onShare,
}: {
  fileId: string;
  fileName: string;
  onShare: () => void;
}) {
  const { data, isLoading } = usePermissions(fileId);
  const update = useUpdatePermission(fileId);
  const revoke = useRevokeAccess(fileId);
  const [revoking, setRevoking] = useState<Permission | null>(null);

  const changeLevel = (p: Permission, level: PermissionLevel) => {
    if (level === p.level) return;
    update.mutate(
      { pid: p.id, level },
      {
        onSuccess: () =>
          toast.success('Access updated', {
            description: `${p.grantee.email} can now ${level === 'DOWNLOAD' ? 'download' : 'only view'} ${fileName}.`,
          }),
        onError: (err) => toast.error('Couldn’t change access', { description: err.message }),
      },
    );
  };

  return (
    <section aria-label="People with access" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-foreground">
          <Users className="size-4 text-muted-foreground" aria-hidden />
          People with access
        </h3>
        <Button size="sm" variant="secondary" onClick={onShare}>
          <UserPlus aria-hidden />
          Share
        </Button>
      </div>
      {isLoading ? (
        <Skeleton className="h-14" />
      ) : !data?.length ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
          Only you can access this file.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface">
          {data.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center gap-3 px-3 py-2.5"
              data-testid="access-row"
            >
              <Avatar email={p.grantee.email} size="md" decorative />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium text-foreground">
                  {p.grantee.email}
                </span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {p.expired ? (
                    <Badge tone="danger">Expired</Badge>
                  ) : p.expiresAt ? (
                    <span title={formatExactTime(p.expiresAt)} className="flex items-center gap-1">
                      <Clock className="size-3" aria-hidden />
                      Expires {formatRelativeTime(p.expiresAt)}
                    </span>
                  ) : (
                    'No expiry'
                  )}
                </span>
              </div>
              <Select value={p.level} onValueChange={(v) => changeLevel(p, v as PermissionLevel)}>
                <SelectTrigger
                  className="h-8 w-[124px] text-sm"
                  aria-label={`Permission for ${p.grantee.email}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VIEW">Can view</SelectItem>
                  <SelectItem value="DOWNLOAD">Can download</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="ghost"
                className="text-danger-text hover:bg-danger-soft"
                onClick={() => setRevoking(p)}
                aria-label={`Revoke access for ${p.grantee.email}`}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={Boolean(revoking)}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Revoke ${revoking?.grantee.email ?? ''}’s access?`}
        description={
          <>
            {revoking?.grantee.email} will lose access to{' '}
            <strong className="font-medium text-foreground">{fileName}</strong> immediately,
            including any download in progress. They’ll be notified.
          </>
        }
        confirmLabel="Revoke access"
        tone="danger"
        loading={revoke.isPending}
        onConfirm={() => {
          if (!revoking) return;
          revoke.mutate(
            { pid: revoking.id, email: revoking.grantee.email },
            {
              onSuccess: () => {
                toast.success('Access revoked', {
                  description: `${revoking.grantee.email} can no longer open ${fileName}.`,
                });
                setRevoking(null);
              },
              onError: (err) => toast.error('Couldn’t revoke access', { description: err.message }),
            },
          );
        }}
      />
    </section>
  );
}
