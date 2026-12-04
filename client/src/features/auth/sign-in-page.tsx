import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Mail } from 'lucide-react';
import { ApiError } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { useAuth } from './auth-context';
import { safeReturnPath } from '@/lib/return-path';
import { AuthLayout } from './auth-layout';
import { LockoutNotice } from './lockout-notice';

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email').pipe(z.email('Enter a valid email address')),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

export function SignInPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const { setFocus } = form;
  useEffect(() => setFocus('email'), [setFocus]);
  const clearLock = useCallback(() => setLockedUntil(null), []);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signIn(values.email, values.password);
      void navigate(safeReturnPath(params.get('next')), { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setLockedUntil(Date.now() + (err.retryAfterSeconds ?? 15 * 60) * 1000);
        form.resetField('password');
      } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        setFormError('Check your email and password and try again.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Sign-in failed. Try again.');
        form.resetField('password');
        form.setFocus('password');
      }
    }
  });

  return (
    <AuthLayout>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Sign in</h1>
          <p className="text-muted-foreground">Welcome back. Your files are where you left them.</p>
        </div>
        <form className="flex flex-col gap-5" onSubmit={onSubmit} noValidate>
          {lockedUntil ? <LockoutNotice until={lockedUntil} onDone={clearLock} /> : null}
          {formError && !lockedUntil ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-input border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-text"
            >
              <AlertCircle className="size-4 shrink-0" aria-hidden />
              {formError}
            </div>
          ) : null}
          <Field label="Email" error={errors.email?.message} required>
            {(control) => (
              <Input
                {...control}
                {...form.register('email')}
                type="email"
                autoComplete="username"
                inputMode="email"
                placeholder="you@example.com"
                leadingIcon={<Mail />}
              />
            )}
          </Field>
          <Field label="Password" error={errors.password?.message} required>
            {(control) => (
              <PasswordInput
                {...control}
                {...form.register('password')}
                autoComplete="current-password"
              />
            )}
          </Field>
          <Button type="submit" size="lg" loading={isSubmitting} disabled={Boolean(lockedUntil)}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
        <p className="text-center text-muted-foreground">
          New to Vaultline?{' '}
          <Link
            className="font-medium text-primary-emphasis underline-offset-4 hover:underline"
            to={`/sign-up${params.get('next') ? `?next=${encodeURIComponent(params.get('next') ?? '')}` : ''}`}
          >
            Create an account
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
