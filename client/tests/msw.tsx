/* Test-only HTTP mocking (MSW). The app itself always talks to the real API. */
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { ThemeProvider } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/toaster';
import { tokenStore } from '@/api/client';
import { routes } from '@/routes/router';
import type { AuditEntry, FileItem, Paged, SharedFile, Stats, User } from '@/api/types';

export { http, HttpResponse };

const now = new Date().toISOString();

export const alice: User = {
  id: 'u-alice',
  email: 'alice@demo.test',
  role: 'user',
  status: 'active',
  lastLoginAt: now,
  storageUsed: 4096,
  createdAt: now,
  quota: 1024 ** 3,
};
export const admin: User = { ...alice, id: 'u-admin', email: 'admin@demo.test', role: 'admin' };

export function fileItem(over: Partial<FileItem> = {}): FileItem {
  return {
    id: 'f1',
    owner: alice.id,
    originalName: 'Exam-Results-2026.pdf',
    mimeType: 'application/pdf',
    size: 1300,
    encryptedSize: 1316,
    keyVersion: 1,
    chunkSize: 65536,
    integrityStatus: 'UNCHECKED',
    lastIntegrityCheckAt: null,
    createdAt: now,
    updatedAt: now,
    access: 'OWNER',
    sharedWith: [],
    ...over,
  };
}

export function sharedFile(over: Partial<SharedFile> = {}): SharedFile {
  return {
    id: 's1',
    originalName: 'Research-Draft.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    size: 1200,
    createdAt: now,
    integrityStatus: 'OK',
    owner: { id: alice.id, email: alice.email },
    permission: { id: 'p1', level: 'VIEW', expiresAt: null, sharedAt: now },
    ...over,
  };
}

export const paged = <T,>(items: T[]): Paged<T> => ({
  items,
  total: items.length,
  page: 1,
  limit: 20,
});

const emptyTrend = { count: 0, trend: [0, 0, 0, 0, 0, 0, 0] };
export const stats: Stats = {
  files: emptyTrend,
  storage: { used: 4096, quota: 1024 ** 3 },
  outgoingShares: emptyTrend,
  sharedWithMe: emptyTrend,
  securityEvents7d: emptyTrend,
  recentActivity: [] as AuditEntry[],
  recentlyShared: [],
  deniedAttempts: [],
};

/** A signed-in session: refresh succeeds and /me returns `user`. */
export function sessionHandlers(user: User | null) {
  return [
    http.post('/api/auth/refresh', () =>
      user
        ? HttpResponse.json({ accessToken: 'test-access-token', expiresIn: 900 })
        : HttpResponse.json(
            { error: { code: 'UNAUTHENTICATED', message: 'Sign in' } },
            { status: 401 },
          ),
    ),
    http.get('/api/auth/me', () =>
      user
        ? HttpResponse.json({ user })
        : HttpResponse.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 }),
    ),
  ];
}

const defaults = [
  ...sessionHandlers(null),
  http.get('/api/stats', () => HttpResponse.json(stats)),
  http.get('/api/files', () => HttpResponse.json(paged([fileItem()]))),
  http.get('/api/files/shared', () => HttpResponse.json({ items: [] })),
  http.get('/api/notifications', () => HttpResponse.json({ ...paged([]), unreadCount: 0 })),
  http.get('/api/audit', () => HttpResponse.json(paged([]))),
  http.get('/api/notifications/stream', () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(': connected\n\n'));
      },
    });
    return new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } });
  }),
];

export const server = setupServer(...defaults);

/** Relative URLs ("/api/...") resolve against the jsdom origin, as they would in a browser. */
function resolveRelativeFetch() {
  const inner = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    inner(
      typeof input === 'string' && input.startsWith('/')
        ? new URL(input, window.location.origin)
        : input,
      init,
    )) as typeof fetch;
  return () => {
    globalThis.fetch = inner;
  };
}

let restoreFetch: (() => void) | undefined;
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  restoreFetch = resolveRelativeFetch();
});
afterEach(() => {
  server.resetHandlers();
  tokenStore.set(null);
});
afterAll(() => {
  restoreFetch?.();
  server.close();
});

/** Renders the whole app (real routes, guards and providers) at `path`. */
export function renderApp(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { ...utils, router, queryClient };
}
