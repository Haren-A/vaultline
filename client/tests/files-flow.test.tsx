import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  alice,
  fileItem,
  http,
  HttpResponse,
  paged,
  renderApp,
  server,
  sessionHandlers,
  sharedFile,
} from './msw';
import type { FileDetail, Permission } from '@/api/types';
import type * as ClientModule from '@/api/client';

/*
 * jsdom's FormData cannot be serialised by MSW's XMLHttpRequest interceptor, so here the upload
 * transport is a fetch with the same contract (progress → uploaded → JSON or ApiError). The queue,
 * provider and UI under test are the real ones; the real XHR path is covered by the Playwright flows.
 */
vi.mock('@/api/client', async (importOriginal) => {
  const real = await importOriginal<typeof ClientModule>();
  return {
    ...real,
    uploadFile: <T,>(
      file: File,
      handlers: { onProgress?: (f: number) => void; onUploaded?: () => void },
    ) => {
      const controller = new AbortController();
      const promise = (async () => {
        handlers.onProgress?.(0.5);
        handlers.onUploaded?.();
        const res = await fetch('/api/files', {
          method: 'POST',
          body: JSON.stringify({ name: file.name }),
          signal: controller.signal,
        });
        if (!res.ok) throw await real.toApiError(res);
        return (await res.json()) as T;
      })();
      return { promise, abort: () => controller.abort() };
    },
  };
});

const detail = (over: Partial<FileDetail> = {}): FileDetail => ({
  id: 'f1',
  owner: { id: alice.id, email: alice.email },
  originalName: 'Exam-Results-2026.pdf',
  mimeType: 'application/pdf',
  size: 1300,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  access: 'OWNER',
  integrityStatus: 'OK',
  lastIntegrityCheckAt: null,
  encryption: {
    algorithm: 'AES-256-GCM',
    mode: 'chunked',
    keyVersion: 1,
    chunkSize: 65536,
    encryptedSize: 1316,
    integrityStatus: 'OK',
    lastIntegrityCheckAt: null,
  },
  ...over,
});

const bobPermission: Permission = {
  id: 'p-bob',
  level: 'DOWNLOAD',
  expiresAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  expired: false,
  grantee: { id: 'u-bob', email: 'bob@demo.test' },
};

function signedInAsAlice() {
  server.use(...sessionHandlers(alice));
}

function ownerFileHandlers(permissions: Permission[]) {
  let current = [...permissions];
  server.use(
    http.get('/api/files/f1', () => HttpResponse.json({ file: detail() })),
    http.get('/api/files/f1/activity', () => HttpResponse.json({ items: [] })),
    http.get('/api/files/f1/permissions', () => HttpResponse.json({ items: current })),
  );
  return {
    set(next: Permission[]) {
      current = next;
    },
  };
}

describe('upload queue', () => {
  it('moves through Uploading → Secured and shows the new file', async () => {
    signedInAsAlice();
    let uploaded = false;
    server.use(
      http.get('/api/files', () =>
        HttpResponse.json(
          paged(
            uploaded
              ? [fileItem({ id: 'f2', originalName: 'notes.txt', mimeType: 'text/plain' })]
              : [],
          ),
        ),
      ),
      http.post('/api/files', () => {
        uploaded = true;
        return HttpResponse.json(
          { file: fileItem({ id: 'f2', originalName: 'notes.txt' }) },
          { status: 201 },
        );
      }),
    );
    renderApp('/files');
    await screen.findByRole('heading', { name: 'My Files' });
    await userEvent.upload(
      screen.getByTestId('file-input'),
      new File(['hello'], 'notes.txt', { type: 'text/plain' }),
    );
    const row = await screen.findByTestId('upload-row');
    expect(within(row).getByText('notes.txt')).toBeInTheDocument();
    expect(await within(row).findByLabelText('Secured')).toBeInTheDocument();
    expect((await screen.findAllByRole('button', { name: 'notes.txt' })).length).toBeGreaterThan(0);
  });

  it('shows a friendly error and lets you retry', async () => {
    signedInAsAlice();
    let attempts = 0;
    server.use(
      http.post('/api/files', () => {
        attempts += 1;
        return attempts === 1
          ? HttpResponse.json(
              { error: { code: 'UNSUPPORTED_TYPE', message: 'That file type isn’t allowed.' } },
              { status: 415 },
            )
          : HttpResponse.json(
              { file: fileItem({ id: 'f3', originalName: 'plan.txt' }) },
              { status: 201 },
            );
      }),
    );
    renderApp('/files');
    await screen.findByRole('heading', { name: 'My Files' });
    await userEvent.upload(
      screen.getByTestId('file-input'),
      new File(['x'], 'plan.txt', { type: 'text/plain' }),
    );
    const row = await screen.findByTestId('upload-row');
    expect(await within(row).findByText('That file type isn’t allowed.')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Retry plan.txt' }));
    expect(await within(row).findByLabelText('Secured')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});

describe('sharing', () => {
  it('validates the recipient, summarises the grant and sends it', async () => {
    signedInAsAlice();
    const perms = ownerFileHandlers([]);
    let body: unknown = null;
    server.use(
      http.get('/api/users/lookup', ({ request }) => {
        const email = new URL(request.url).searchParams.get('email');
        return email === 'bob@demo.test'
          ? HttpResponse.json({ user: { id: 'u-bob', email, self: false } })
          : HttpResponse.json(
              { error: { code: 'NOT_FOUND', message: 'No account' } },
              { status: 404 },
            );
      }),
      http.post('/api/files/f1/permissions', async ({ request }) => {
        body = await request.json();
        perms.set([bobPermission]);
        return HttpResponse.json({ permission: bobPermission }, { status: 201 });
      }),
    );
    renderApp('/files/f1');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Share' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: /^Share “/ });

    await userEvent.type(within(dialog).getByLabelText(/Recipient email/), 'nobody@demo.test');
    expect(
      await within(dialog).findByText('No active account uses that email.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Share' })).toBeDisabled();

    await userEvent.clear(within(dialog).getByLabelText(/Recipient email/));
    await userEvent.type(within(dialog).getByLabelText(/Recipient email/), 'bob@demo.test');
    expect(await within(dialog).findByTestId('recipient-match')).toHaveTextContent('bob@demo.test');
    await userEvent.click(within(dialog).getByRole('radio', { name: /^Download/ }));
    expect(within(dialog).getByTestId('share-summary')).toHaveTextContent(/bob/i);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(body).toMatchObject({ email: 'bob@demo.test', level: 'DOWNLOAD' }));
    expect(await screen.findByTestId('access-row')).toHaveTextContent('bob@demo.test');
  });

  it('asks for confirmation before revoking', async () => {
    signedInAsAlice();
    const perms = ownerFileHandlers([bobPermission]);
    let revoked = false;
    server.use(
      http.delete('/api/files/f1/permissions/p-bob', () => {
        revoked = true;
        perms.set([]);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/files/f1');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Revoke access for bob@demo.test' }),
    );
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Revoke bob@demo.test’s access?');
    expect(revoked).toBe(false);
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(revoked).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'Revoke access for bob@demo.test' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke access' }),
    );
    expect(await screen.findByText('Only you can access this file.')).toBeInTheDocument();
    expect(revoked).toBe(true);
  });
});

describe('shared with me', () => {
  it('disables Download for view-only access and explains why', async () => {
    signedInAsAlice();
    server.use(
      http.get('/api/files/shared', () =>
        HttpResponse.json({
          items: [
            sharedFile(),
            sharedFile({
              id: 's2',
              originalName: 'Budget.xlsx',
              permission: {
                id: 'p2',
                level: 'DOWNLOAD',
                expiresAt: null,
                sharedAt: new Date().toISOString(),
              },
            }),
          ],
        }),
      ),
    );
    renderApp('/shared');
    const viewOnly = await screen.findAllByRole('button', {
      name: 'Download Research-Draft.docx (not allowed: view only)',
    });
    viewOnly.forEach((b) => expect(b).toBeDisabled());
    const allowed = screen.getAllByRole('button', { name: 'Download Budget.xlsx' });
    allowed.forEach((b) => expect(b).toBeEnabled());
  });

  it('lets a view-only recipient open and read the file in the app, without a download', async () => {
    signedInAsAlice();
    let previews = 0;
    server.use(
      http.get('/api/files/shared', () =>
        HttpResponse.json({
          items: [sharedFile({ id: 's3', originalName: 'notes.txt', mimeType: 'text/plain' })],
        }),
      ),
      http.get('/api/files/s3/preview', () => {
        previews += 1;
        return new HttpResponse('Meeting notes: ship on Friday.', {
          headers: { 'Content-Type': 'text/plain' },
        });
      }),
    );
    renderApp('/shared');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open notes.txt' }))[0]!);
    const viewer = await screen.findByTestId('file-viewer');
    expect(await within(viewer).findByText('Meeting notes: ship on Friday.')).toBeInTheDocument();
    expect(within(viewer).getByText(/View only: you can read it here/)).toBeInTheDocument();
    expect(within(viewer).queryByRole('button', { name: /^Download/ })).not.toBeInTheDocument();
    expect(previews).toBe(1);

    await userEvent.click(within(viewer).getByRole('button', { name: 'Close viewer' }));
    await waitFor(() => expect(screen.queryByTestId('file-viewer')).not.toBeInTheDocument());
  });

  it('tells a view-only recipient when a file type can’t be opened in the browser', async () => {
    signedInAsAlice();
    server.use(http.get('/api/files/shared', () => HttpResponse.json({ items: [sharedFile()] })));
    renderApp('/shared');
    const open = await screen.findAllByRole('button', {
      name: 'Open Research-Draft.docx (not available for this file type)',
    });
    open.forEach((b) => expect(b).toBeDisabled());
  });

  it('shows an empty state when nothing is shared', async () => {
    signedInAsAlice();
    renderApp('/shared');
    expect(await screen.findByText('Nothing shared with you yet')).toBeInTheDocument();
  });
});

describe('lists: loading, empty and error states', () => {
  it('shows an error with a retry when files fail to load', async () => {
    signedInAsAlice();
    let fail = true;
    server.use(
      http.get('/api/files', () =>
        fail
          ? HttpResponse.json(
              { error: { code: 'INTERNAL', message: 'Something went wrong' } },
              { status: 500 },
            )
          : HttpResponse.json(paged([fileItem()])),
      ),
    );
    renderApp('/files');
    expect(await screen.findByText('Couldn’t load your files')).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Try again' });
    fail = false;
    await userEvent.click(retry);
    expect((await screen.findAllByText('Exam-Results-2026.pdf')).length).toBeGreaterThan(0);
  });

  it('shows the empty state for a new account', async () => {
    signedInAsAlice();
    server.use(http.get('/api/files', () => HttpResponse.json(paged([]))));
    renderApp('/files');
    expect(await screen.findByText('Your vault is empty')).toBeInTheDocument();
  });
});

describe('activity filters', () => {
  it('sends the chosen filters to the API and keeps them in the URL', async () => {
    signedInAsAlice();
    const queries: string[] = [];
    server.use(
      http.get('/api/audit', ({ request }) => {
        queries.push(new URL(request.url).search);
        return HttpResponse.json(paged([]));
      }),
    );
    const { router } = renderApp('/activity');
    await screen.findByRole('heading', { name: 'Activity' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Filter by result' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Denied' }));
    await waitFor(() => expect(queries.at(-1)).toContain('result=DENIED'));
    expect(router.state.location.search).toContain('result=DENIED');
  });
});
