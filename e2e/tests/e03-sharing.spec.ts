import { readFileSync } from 'node:fs';
import {
  CAST,
  directDownloadStatus,
  expect,
  fileIdByName,
  fileRow,
  openAs,
  samplePdf,
  shareFromDrawer,
  test,
  uploadVia,
} from '../fixtures';
import type { Page } from '@playwright/test';

test.describe.serial('E3–E5 share, change permission, revoke', () => {
  const file = samplePdf(`Shared-Plan-${Date.now()}.pdf`);
  let alice: Page;
  let bob: Page;
  let fileId: string;

  test.beforeAll(async ({ browser }) => {
    alice = await openAs(browser, 'alice', '/files');
    bob = await openAs(browser, 'bob', '/shared');
    await uploadVia(alice, file);
    fileId = await fileIdByName('alice', file.name);
  });

  test('E3 Alice shares with Bob (Download); Bob downloads an identical file', async () => {
    await fileRow(alice, file.name).click();
    await shareFromDrawer(alice, CAST.bob.email, 'Download');

    await bob.reload();
    const row = bob.getByTestId('shared-row').filter({ hasText: file.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText(CAST.alice.email);
    const [download] = await Promise.all([
      bob.waitForEvent('download'),
      row.getByRole('button', { name: `Download ${file.name}` }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(file.name);
    const bytes = readFileSync((await download.path())!);
    expect(bytes.equals(file.buffer)).toBe(true);
  });

  test('E4 Alice changes Bob to View: his download button is disabled and the URL returns 404', async () => {
    const drawer = alice.getByTestId('file-drawer');
    await drawer.getByRole('combobox', { name: `Permission for ${CAST.bob.email}` }).click();
    await alice.getByRole('option', { name: 'Can view' }).click();
    await expect(
      drawer.getByRole('combobox', { name: `Permission for ${CAST.bob.email}` }),
    ).toHaveText('Can view');

    await bob.reload();
    const row = bob.getByTestId('shared-row').filter({ hasText: file.name });
    await expect(row.getByRole('button', { name: /not allowed: view only/ })).toBeDisabled();
    expect(await directDownloadStatus('bob', fileId)).toBe(404);
  });

  test('E4b View only still lets Bob open and read the PDF inside the app', async () => {
    const row = bob.getByTestId('shared-row').filter({ hasText: file.name });
    await row.getByRole('button', { name: `Open ${file.name}` }).click();
    const viewer = bob.getByTestId('file-viewer');
    await expect(viewer.getByText(/View only: you can read it here/)).toBeVisible();
    await expect(viewer.getByRole('img', { name: 'Page 1' })).toBeVisible();
    // The page is drawn: the canvas has pixels that are not plain white.
    await expect
      .poll(() =>
        viewer
          .locator('canvas')
          .first()
          .evaluate((c: HTMLCanvasElement) => {
            const ctx = c.getContext('2d');
            if (!ctx || c.width === 0) return false;
            const { data } = ctx.getImageData(0, 0, c.width, c.height);
            for (let i = 0; i < data.length; i += 4) if (data[i]! < 200) return true;
            return false;
          }),
      )
      .toBe(true);
    await expect(viewer.getByRole('button', { name: /^Download/ })).toHaveCount(0);
    await viewer.getByRole('button', { name: 'Close viewer' }).click();
    await expect(viewer).toHaveCount(0);
  });

  test('E5 Alice revokes: the file leaves Bob’s list and the URL returns 404', async () => {
    const drawer = alice.getByTestId('file-drawer');
    await drawer.getByRole('button', { name: `Revoke access for ${CAST.bob.email}` }).click();
    await alice.getByRole('button', { name: 'Revoke access' }).click();
    await expect(drawer.getByText('Only you can access this file.')).toBeVisible();

    await bob.reload();
    await expect(bob.getByRole('heading', { name: 'Shared with me' })).toBeVisible();
    await expect(bob.getByTestId('shared-row').filter({ hasText: file.name })).toHaveCount(0);
    expect(await directDownloadStatus('bob', fileId)).toBe(404);
  });
});
