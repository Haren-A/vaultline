import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { admin, alice, http, HttpResponse, paged, renderApp, server, sessionHandlers } from './msw';
import type { CryptoTrace } from '@/api/types';

const now = new Date().toISOString();

const encrypted: CryptoTrace = {
  id: 't1',
  kind: 'FILE_ENCRYPTED',
  title: 'Encrypted Exam-Results-2026.pdf',
  actor: alice.id,
  actorEmail: alice.email,
  file: 'f1',
  fileName: 'Exam-Results-2026.pdf',
  fileOwner: alice.id,
  steps: [
    {
      label: '1. Data key (DEK) generated',
      value: '256-bit random key. Fingerprint 1a2b 3c4d',
      note: 'New key for this file only.',
    },
    { label: '2. Base IV (nonce)', value: '9f00 aa11 bb22', note: null },
  ],
  durationMs: 4.2,
  requestId: 'req-1',
  ip: '127.0.0.1',
  createdAt: now,
};

const forged: CryptoTrace = {
  ...encrypted,
  id: 't2',
  kind: 'TOKEN_REJECTED',
  title: 'Rejected access token on GET /api/admin/users',
  actor: null,
  actorEmail: null,
  file: null,
  fileName: null,
  fileOwner: null,
  steps: [{ label: '2. Verification', value: 'jwt.verify(…) → invalid signature', note: null }],
  durationMs: null,
  ip: '10.0.0.9',
};

describe('crypto log (admin only)', () => {
  it('shows the newest entry open with its numbered steps, IPs, and expands others on click', async () => {
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/traces', () =>
        HttpResponse.json(paged([encrypted, { ...encrypted, id: 't3', title: 'Older' }])),
      ),
    );
    renderApp('/admin/crypto-log');

    expect(await screen.findByRole('heading', { name: 'Crypto log', level: 1 })).toBeVisible();
    const [first, second] = await screen.findAllByTestId('trace');
    expect(within(first!).getByText('Encrypted')).toBeVisible();
    expect(within(first!).getAllByTestId('trace-step')).toHaveLength(2);
    // Step labels lose their "1." prefix: the number is drawn in the flow marker.
    expect(within(first!).getByText('Data key (DEK) generated')).toBeVisible();
    expect(within(first!).getByText('256-bit random key. Fingerprint 1a2b 3c4d')).toBeVisible();
    expect(within(first!).getByText('4.2 ms')).toBeVisible();
    expect(within(first!).getByText('127.0.0.1')).toBeVisible();
    expect(within(second!).queryByTestId('trace-step')).toBeNull();

    await userEvent.click(within(second!).getByRole('button', { name: /Older/ }));
    expect(within(second!).getAllByTestId('trace-step')).toHaveLength(2);
  });

  it('labels unverified callers and filters by user email', async () => {
    const urls: string[] = [];
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/traces', ({ request }) => {
        urls.push(request.url);
        return HttpResponse.json(paged([forged]));
      }),
    );
    renderApp('/admin/crypto-log');

    const trace = await screen.findByTestId('trace');
    expect(within(trace).getByText('Unverified caller')).toBeVisible();
    expect(within(trace).getByText('10.0.0.9')).toBeVisible();
    expect(within(trace).getByText('Token rejected')).toBeVisible();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Filter by user email' }),
      'bob@demo.test',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await vi.waitFor(() => expect(urls.at(-1)).toContain('user=bob%40demo.test'));
  });

  it('filters by file and can clear it', async () => {
    const urls: string[] = [];
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/traces', ({ request }) => {
        urls.push(request.url);
        return HttpResponse.json(paged([encrypted]));
      }),
    );
    renderApp('/admin/crypto-log?file=f1');
    expect(
      await screen.findByText('Exam-Results-2026.pdf', { selector: 'span.font-medium' }),
    ).toBeVisible();
    expect(urls[0]).toContain('file=f1');
    await userEvent.click(screen.getByRole('button', { name: 'Show every file' }));
    await vi.waitFor(() => expect(urls.at(-1)).not.toContain('file='));
  });

  it('is hidden from regular users: no link, and the page is refused without calling the API', async () => {
    let called = false;
    server.use(
      ...sessionHandlers(alice),
      http.get('/api/admin/traces', () => {
        called = true;
        return HttpResponse.json(paged([]));
      }),
    );
    renderApp('/admin/crypto-log');
    expect(
      await screen.findByRole('heading', { name: 'You don’t have permission to view this' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Crypto log' })).not.toBeInTheDocument();
    expect(called).toBe(false);
  });

  it('keeps the Activity page’s “All users” toggle working (regression)', async () => {
    const urls: string[] = [];
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/audit', ({ request }) => {
        urls.push(request.url);
        return HttpResponse.json(paged([]));
      }),
    );
    const { router } = renderApp('/activity');
    await screen.findByText('No activity yet');
    await userEvent.click(screen.getByRole('button', { name: 'All users' }));
    expect(router.state.location.search).toContain('scope=all');
    await vi.waitFor(() => expect(urls.length).toBeGreaterThan(0));
  });

  it('is in the admin navigation for admins', async () => {
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/audit', () => HttpResponse.json(paged([]))),
    );
    renderApp('/activity');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Crypto log' })).toHaveAttribute(
      'href',
      '/admin/crypto-log',
    );
  });
});
