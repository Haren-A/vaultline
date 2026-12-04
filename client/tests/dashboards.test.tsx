import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { admin, alice, http, HttpResponse, renderApp, server, sessionHandlers, stats } from './msw';
import type { AuditEntry, SecurityOverview } from '@/api/types';

const denied: AuditEntry = {
  id: 'd1',
  action: 'ACCESS_DENIED',
  result: 'DENIED',
  actor: 'u-charlie',
  actorEmail: 'charlie@demo.test',
  file: 'f1',
  fileName: 'Exam-Results-2026.pdf',
  fileOwner: alice.id,
  targetUser: null,
  targetEmail: null,
  ip: '127.0.0.1',
  userAgent: null,
  meta: { reason: 'NO_PERMISSION' },
  requestId: null,
  createdAt: new Date().toISOString(),
};

const days = Array.from({ length: 7 }, (_, i) =>
  new Date(Date.now() - (6 - i) * 864e5).toISOString().slice(0, 10),
);

const overview: SecurityOverview = {
  tiles: {
    blockedToday: 3,
    failedLoginsToday: 5,
    lockedAccounts: 1,
    failedIntegrity: 1,
    totalFiles: 3,
    users: 4,
  },
  deniedSeries: days.map((day, i) => ({
    day,
    denied: i === 6 ? 3 : 0,
    failedLogins: i === 6 ? 5 : i,
  })),
  mostTargeted: [
    {
      fileId: 'f1',
      fileName: 'Exam-Results-2026.pdf',
      count: 3,
      lastAttemptAt: new Date().toISOString(),
      ownerEmail: alice.email,
    },
  ],
  recentDenied: [denied],
};

describe('overview', () => {
  it('greets the user and shows real counts with their weekly trend', async () => {
    server.use(
      ...sessionHandlers(alice),
      http.get('/api/stats', () =>
        HttpResponse.json({
          ...stats,
          files: { count: 3, trend: [0, 0, 0, 0, 0, 1, 2] },
          securityEvents7d: { count: 2, trend: [0, 0, 0, 0, 0, 0, 2] },
          deniedAttempts: [denied],
        }),
      ),
    );
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: /, Alice$/ })).toBeInTheDocument();
    expect(screen.getByText('Encrypted files')).toBeInTheDocument();
    expect(screen.getByText(/2 security events involving you this week/)).toBeInTheDocument();
    expect(
      screen.getByText('Blocked: charlie@demo.test tried to open your file'),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry when the figures cannot load', async () => {
    server.use(
      ...sessionHandlers(alice),
      http.get('/api/stats', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Server unavailable' } },
          { status: 500 },
        ),
      ),
    );
    renderApp('/');
    expect(await screen.findByText('Couldn’t load your overview')).toBeInTheDocument();
    expect(screen.getByText('Server unavailable')).toBeInTheDocument();
  });
});

describe('security center', () => {
  it('shows tiles, the denied chart with a table view, and the most targeted files', async () => {
    server.use(
      ...sessionHandlers(admin),
      http.get('/api/admin/security', () => HttpResponse.json(overview)),
    );
    renderApp('/admin/security');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Security Center' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Blocked attempts today')).toBeInTheDocument();
    expect(screen.getAllByText('Exam-Results-2026.pdf').length).toBeGreaterThan(0);

    await userEvent.click(
      within(screen.getByRole('group', { name: 'Chart view' })).getByRole('button', {
        name: /Table/,
      }),
    );
    const grid = await screen.findByRole('table', { name: 'Denied events per day' });
    expect(within(grid).getAllByRole('row')).toHaveLength(overview.deniedSeries.length + 1);
  });
});
