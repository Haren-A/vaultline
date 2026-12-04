import { useState } from 'react';
import { Lock, Search, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminUsers, useSetUserStatus } from '@/api/hooks';
import type { AdminUser } from '@/api/types';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/features/auth/auth-context';
import { formatBytes } from '@/lib/format';

function StatusBadge({ u }: { u: AdminUser }) {
  if (u.status === 'disabled')
    return (
      <Badge tone="danger" dot>
        Disabled
      </Badge>
    );
  if (u.locked)
    return (
      <Badge tone="warning">
        <Lock className="size-3" aria-hidden />
        Locked
      </Badge>
    );
  return (
    <Badge tone="success" dot>
      Active
    </Badge>
  );
}

export function AdminUsersPage() {
  const me = useUser();
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<AdminUser | null>(null);
  const users = useAdminUsers({ q: q.trim() || undefined });
  const setStatus = useSetUserStatus();
  const items = users.data?.items ?? [];

  const apply = (u: AdminUser, status: 'active' | 'disabled') =>
    setStatus.mutate(
      { id: u.id, status, email: u.email },
      {
        onSuccess: () => {
          toast.success(status === 'disabled' ? `${u.email} disabled` : `${u.email} enabled`, {
            description:
              status === 'disabled'
                ? 'Their sessions were ended immediately.'
                : 'They can sign in again.',
          });
          setTarget(null);
        },
        onError: (err) => toast.error('Couldn’t update the account', { description: err.message }),
      },
    );

  return (
    <>
      <PageHeader
        title="Users"
        description="Manage who can sign in. Administrators audit accounts; they can’t open anyone’s files."
        actions={
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by email"
            aria-label="Search users by email"
            leadingIcon={<Search />}
            className="w-64"
          />
        }
      />
      {users.isLoading ? (
        <Skeleton className="h-64" />
      ) : users.isError ? (
        <ErrorState
          title="Couldn’t load users"
          error={users.error}
          onRetry={() => void users.refetch()}
          retrying={users.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState icon={<Users />} title="No users found" description="Try a different email." />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface shadow-xs">
          <table className="w-full min-w-[720px] text-left text-sm" aria-label="Users">
            <thead className="border-b border-border bg-subtle/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  User
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Role
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Files
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Last sign-in
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((u) => (
                <tr key={u.id} data-testid="user-row">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Avatar email={u.email} size="sm" decorative />
                      <span className="truncate font-medium text-foreground">{u.email}</span>
                      {u.id === me.id && (
                        <span className="text-xs text-muted-foreground">(you)</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    {u.role === 'admin' ? (
                      <Badge tone="primary">
                        <ShieldCheck className="size-3" aria-hidden />
                        Admin
                      </Badge>
                    ) : (
                      <Badge>User</Badge>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge u={u} />
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                    {u.fileCount} <span className="text-xs">({formatBytes(u.storageUsed)})</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                    {u.lastLoginAt ? <RelativeTime date={u.lastLoginAt} /> : 'Never'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {u.id !== me.id &&
                      (u.status === 'active' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="text-danger-text"
                          onClick={() => setTarget(u)}
                        >
                          Disable
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={setStatus.isPending && setStatus.variables?.id === u.id}
                          onClick={() => apply(u, 'active')}
                        >
                          Enable
                        </Button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
        title={`Disable ${target?.email ?? ''}?`}
        description="They’ll be signed out everywhere immediately and won’t be able to sign in until you enable the account again. Their files are kept."
        confirmLabel="Disable account"
        tone="danger"
        loading={setStatus.isPending}
        onConfirm={() => target && apply(target, 'disabled')}
      />
    </>
  );
}
