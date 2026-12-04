import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { admin, alice, http, HttpResponse, renderApp, server, sessionHandlers } from './msw';
import { api, tokenStore } from '@/api/client';

describe('route guards', () => {
  it('sends signed-out users to sign-in and keeps the return path', async () => {
    const { router } = renderApp('/files?q=exam');
    await screen.findByRole('heading', { name: /sign in/i });
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent('/files?q=exam')}`);
  });

  it('never shows admin pages or admin navigation to a regular user', async () => {
    server.use(...sessionHandlers(alice));
    renderApp('/admin/users');
    expect(
      await screen.findByRole('heading', { name: 'You don’t have permission to view this' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Security Center' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('shows the admin navigation to admins', async () => {
    server.use(...sessionHandlers(admin));
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Security Center' })).toBeInTheDocument();
  });

  it('redirects a signed-in user away from sign-in', async () => {
    server.use(...sessionHandlers(alice));
    const { router } = renderApp('/sign-in');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('sign in', () => {
  it('validates before calling the API', async () => {
    const login = vi.fn();
    server.use(http.post('/api/auth/login', () => (login(), HttpResponse.json({}))));
    renderApp('/sign-in');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByText(/enter|required|valid email/i)).not.toHaveLength(0);
    expect(login).not.toHaveBeenCalled();
  });

  it('shows one generic message for wrong credentials', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        HttpResponse.json(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
          { status: 401 },
        ),
      ),
    );
    renderApp('/sign-in');
    await userEvent.type(await screen.findByLabelText(/^Email/), 'alice@demo.test');
    await userEvent.type(screen.getByLabelText(/^Password/), 'not-the-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email or password is incorrect.')).toBeInTheDocument();
  });

  it('shows the lockout message with a live countdown on 429', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        HttpResponse.json(
          {
            error: {
              code: 'TOO_MANY_REQUESTS',
              message: 'Too many attempts',
              retryAfterSeconds: 90,
            },
          },
          { status: 429, headers: { 'Retry-After': '90' } },
        ),
      ),
    );
    renderApp('/sign-in');
    await userEvent.type(await screen.findByLabelText(/^Email/), 'charlie@demo.test');
    await userEvent.type(screen.getByLabelText(/^Password/), 'wrong-password-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Too many sign-in attempts')).toBeInTheDocument();
    expect(screen.getByText(/^1:(30|29)$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('signs in and lands on the requested page', async () => {
    let signedIn = false;
    server.use(
      http.post('/api/auth/login', () => {
        signedIn = true;
        return HttpResponse.json({ accessToken: 'token-1', expiresIn: 900, user: alice });
      }),
      http.get('/api/auth/me', () =>
        signedIn ? HttpResponse.json({ user: alice }) : HttpResponse.json({}, { status: 401 }),
      ),
    );
    const { router } = renderApp('/sign-in?next=%2Fshared');
    await userEvent.type(await screen.findByLabelText(/^Email/), alice.email);
    await userEvent.type(screen.getByLabelText(/^Password/), 'Alice-Demo-Pass-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/shared'));
  });

  it('ignores an off-site return path', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        HttpResponse.json({ accessToken: 'token-1', expiresIn: 900, user: alice }),
      ),
      http.get('/api/auth/me', () => HttpResponse.json({ user: alice })),
    );
    const { router } = renderApp('/sign-in?next=%2F%2Fevil.example%2Fphish');
    await userEvent.type(await screen.findByLabelText(/^Email/), alice.email);
    await userEvent.type(screen.getByLabelText(/^Password/), 'Alice-Demo-Pass-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('sign up', () => {
  it('shows the strength meter and rejects mismatched passwords', async () => {
    const register = vi.fn();
    server.use(
      http.post('/api/auth/register', () => (register(), HttpResponse.json({}, { status: 201 }))),
    );
    renderApp('/sign-up');
    await userEvent.type(await screen.findByLabelText(/^Email/), 'new@demo.test');
    await userEvent.type(screen.getByLabelText(/^Password/), 'abc');
    expect(screen.getByText('Strength: Too short')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/^Password/));
    await userEvent.type(screen.getByLabelText(/^Password/), 'Correct-Horse-Battery-42');
    expect(screen.getByText(/^Strength: (Good|Strong)$/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Confirm password/), 'Something-Else-42');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/match/i)).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });
});

describe('token refresh interceptor', () => {
  it('refreshes once on 401 and retries the request', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.post('/api/auth/refresh', () =>
        HttpResponse.json({ accessToken: 'fresh', expiresIn: 900 }),
      ),
      http.get('/api/files', ({ request }) => {
        const auth = request.headers.get('Authorization');
        seen.push(auth);
        return auth === 'Bearer fresh'
          ? HttpResponse.json({ items: [], total: 0, page: 1, limit: 20 })
          : HttpResponse.json({}, { status: 401 });
      }),
    );
    tokenStore.set('stale');
    await expect(api('/api/files')).resolves.toMatchObject({ total: 0 });
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh']);
  });

  it('ends the session (once) when the refresh fails, and does not loop', async () => {
    const ended = vi.fn();
    let calls = 0;
    server.use(
      http.post('/api/auth/refresh', () => HttpResponse.json({}, { status: 401 })),
      http.get('/api/files', () => {
        calls += 1;
        return HttpResponse.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Sign in again' } },
          { status: 401 },
        );
      }),
    );
    tokenStore.set('stale');
    tokenStore.onSessionEnded(ended);
    await expect(api('/api/files')).rejects.toMatchObject({ status: 401 });
    expect(calls).toBe(1);
    expect(ended).toHaveBeenCalledTimes(1);
    tokenStore.onSessionEnded(null);
  });

  it('keeps the return path when a session expires mid-use', async () => {
    let alive = true;
    server.use(
      http.post('/api/auth/refresh', () =>
        alive
          ? HttpResponse.json({ accessToken: 'a', expiresIn: 900 })
          : HttpResponse.json({}, { status: 401 }),
      ),
      http.get('/api/auth/me', () => HttpResponse.json({ user: alice })),
      http.get('/api/sessions', () => {
        alive = false;
        return HttpResponse.json({}, { status: 401 });
      }),
    );
    const { router } = renderApp('/settings');
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'), { timeout: 4000 });
    expect(router.state.location.search).toBe('?next=%2Fsettings');
    expect(
      await within(document.body).findByRole('heading', { name: /sign in/i }),
    ).toBeInTheDocument();
  });
});
