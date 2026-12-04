import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { useAuth } from './auth-context';
import { safeReturnPath } from '@/lib/return-path';
import { AuthLayout } from './auth-layout';
import { StrengthMeter } from './strength-meter';

const schema = z
  .object({
    email: z
      .string()
      .trim()
      .min(1, 'Enter your email')
      .pipe(z.email('Enter a valid email address')),
    password: z
      .string()
      .min(12, 'Use at least 12 characters')
      .max(128, 'Use at most 128 characters'),
    confirm: z.string().min(1, 'Repeat your password'),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });
type Values = z.infer<typeof schema>;

export function SignUpPage() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: { email: '', password: '', confirm: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const { setFocus } = form;
  useEffect(() => setFocus('email'), [setFocus]);
  const password = form.watch('password');
  const email = form.watch('email');

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signUp(values.email, values.password);
      toast.success('Welcome to Vaultline', {
        description: 'Your account is ready. Upload your first file.',
      });
      void navigate(safeReturnPath(params.get('next')), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = err.fieldErrors;
        if (fields.email) form.setError('email', { message: fields.email });
        if (fields.password) form.setError('password', { message: fields.password });
        if (err.code === 'INVALID_CREDENTIALS') {
          setFormError('That email may already have an account. Try signing in instead.');
        } else if (!fields.email && !fields.password) setFormError(err.message);
      } else setFormError('Sign-up failed. Try again.');
    }
  });

  return (
    <AuthLayout>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Create your account
          </h1>
          <p className="text-muted-foreground">
            Encrypted storage and controlled sharing in under a minute.
          </p>
        </div>
        <form className="flex flex-col gap-5" onSubmit={onSubmit} noValidate>
          {formError ? (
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
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                leadingIcon={<Mail />}
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <Field
              label="Password"
              error={errors.password?.message}
              hint="At least 12 characters. A short sentence works well."
              required
            >
              {(control) => (
                <PasswordInput
                  {...control}
                  {...form.register('password')}
                  autoComplete="new-password"
                />
              )}
            </Field>
            <StrengthMeter password={password} email={email} />
          </div>
          <Field label="Confirm password" error={errors.confirm?.message} required>
            {(control) => (
              <PasswordInput
                {...control}
                {...form.register('confirm')}
                autoComplete="new-password"
              />
            )}
          </Field>
          <Button type="submit" size="lg" loading={isSubmitting}>
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </Button>
        </form>
        <p className="text-center text-muted-foreground">
          Already have an account?{' '}
          <Link
            className="font-medium text-primary-emphasis underline-offset-4 hover:underline"
            to="/sign-in"
          >
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
