import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Laptop, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, tokenStore } from '@/api/client';
import { useChangePassword, useRevokeSession, useSessions } from '@/api/hooks';
import { PageHeader } from '@/components/page-header';
import { RelativeTime } from '@/components/relative-time';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/features/auth/auth-context';
import { StrengthMeter } from '@/features/auth/strength-meter';
import { formatBytes, formatExactTime } from '@/lib/format';
import { describeAgent } from '@/lib/user-agent';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(12, 'Use at least 12 characters')
      .max(128, 'Use at most 128 characters'),
    confirm: z.string().min(1, 'Repeat the new password'),
  })
  .refine((v) => v.newPassword === v.confirm, {
    path: ['confirm'],
    message: 'Passwords don’t match',
  });
type Values = z.infer<typeof schema>;

function PasswordCard() {
  const change = useChangePassword();
  const user = useUser();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    try {
      const res = await change.mutateAsync({
        currentPassword: v.currentPassword,
        newPassword: v.newPassword,
      });
      if (res.accessToken) tokenStore.set(res.accessToken);
      form.reset();
      toast.success('Password changed', { description: 'Your other sessions were signed out.' });
    } catch (err) {
      if (err instanceof ApiError) {
        const f = err.fieldErrors;
        if (f.currentPassword) form.setError('currentPassword', { message: f.currentPassword });
        else if (f.newPassword) form.setError('newPassword', { message: f.newPassword });
        else toast.error('Couldn’t change your password', { description: err.message });
      }
    }
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>Changing your password signs out every other session.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-4" noValidate>
          <input type="text" autoComplete="username" value={user.email} readOnly hidden />
          <Field label="Current password" error={errors.currentPassword?.message} required>
            {(c) => (
              <PasswordInput
                {...c}
                {...form.register('currentPassword')}
                autoComplete="current-password"
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <Field label="New password" error={errors.newPassword?.message} required>
              {(c) => (
                <PasswordInput
                  {...c}
                  {...form.register('newPassword')}
                  autoComplete="new-password"
                />
              )}
            </Field>
            <StrengthMeter password={form.watch('newPassword')} email={user.email} />
          </div>
          <Field label="Confirm new password" error={errors.confirm?.message} required>
            {(c) => (
              <PasswordInput {...c} {...form.register('confirm')} autoComplete="new-password" />
            )}
          </Field>
          <div>
            <Button type="submit" loading={isSubmitting}>
              Update password
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function SessionsCard() {
  const { data, isLoading, isError, error, refetch, isFetching } = useSessions();
  const revoke = useRevokeSession();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Active sessions</CardTitle>
        <CardDescription>
          Devices signed in to your account. Sign out any you don’t recognise.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-5">
            <Skeleton className="h-12" />
          </div>
        ) : isError ? (
          <ErrorState
            className="m-5"
            title="Couldn’t load your sessions"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : (
          <ul className="divide-y divide-border">
            {(data ?? []).map((s) => {
              const agent = describeAgent(s.userAgent);
              const Icon = agent.mobile ? Smartphone : Laptop;
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center gap-3 px-5 py-3"
                  data-testid="session-row"
                >
                  <span className="inline-flex size-9 items-center justify-center rounded-lg bg-subtle text-muted-foreground">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                      {agent.label}
                      {s.current && (
                        <Badge tone="success" dot>
                          This device
                        </Badge>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {s.ip ?? 'Unknown IP'} · active <RelativeTime date={s.lastUsedAt} /> · signed
                      in {formatExactTime(s.createdAt)}
                    </span>
                  </div>
                  {!s.current && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={revoke.isPending && revoke.variables === s.id}
                      onClick={() =>
                        revoke.mutate(s.id, {
                          onSuccess: () =>
                            toast.success('Session signed out', { description: agent.label }),
                          onError: (err) =>
                            toast.error('Couldn’t sign out that session', {
                              description: err.message,
                            }),
                        })
                      }
                    >
                      <LogOut aria-hidden />
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  const user = useUser();
  return (
    <>
      <PageHeader title="Settings" description="Your profile, password and signed-in devices." />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-4">
            <Avatar email={user.email} size="lg" decorative />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate font-medium text-foreground">{user.email}</span>
              <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {user.role === 'admin' ? (
                  <Badge tone="primary">
                    <ShieldCheck className="size-3" aria-hidden />
                    Administrator
                  </Badge>
                ) : (
                  <Badge>Member</Badge>
                )}
                Member since {formatExactTime(user.createdAt)}
              </span>
            </div>
            <div className="text-sm text-muted-foreground">
              Storage:{' '}
              <span className="font-medium tabular-nums text-foreground">
                {formatBytes(user.storageUsed)}
              </span>
              {user.quota ? <> of {formatBytes(user.quota)}</> : null}
            </div>
          </CardContent>
        </Card>
        <PasswordCard />
        <SessionsCard />
      </div>
    </>
  );
}
