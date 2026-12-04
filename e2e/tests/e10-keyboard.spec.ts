import type { Locator, Page } from '@playwright/test';
import { CAST, expect, fileRow, openAs, samplePdf, test } from '../fixtures';

/** Presses Tab until `target` has focus — real keyboard navigation, no programmatic focus. */
async function tabTo(page: Page, target: Locator, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${target.toString()} with Tab`);
}

test('E10 / T17 keyboard only: upload, share and revoke without a mouse', async ({ browser }) => {
  const alice = await openAs(browser, 'alice', '/files');
  const file = samplePdf(`Keyboard-${Date.now()}.pdf`);

  // Wait until the page has settled (session restored, list loaded) so focus isn't lost to a re-render.
  await expect(alice.getByTestId('file-row').first()).toBeVisible();

  // Upload: the Upload button opens the system picker from the keyboard. Listen for the chooser
  // before tabbing: Playwright enables file-chooser interception asynchronously.
  const chooserEvent = alice.waitForEvent('filechooser');
  const uploadButton = alice.getByTestId('upload-button');
  await tabTo(alice, uploadButton);
  await expect(uploadButton).toBeFocused();
  await alice.keyboard.press('Enter');
  const chooser = await chooserEvent;
  await chooser.setFiles(file);
  await expect(
    alice.getByTestId('upload-row').filter({ hasText: file.name }).getByLabel('Secured'),
  ).toBeVisible({ timeout: 20_000 });

  // Open the file.
  await tabTo(
    alice,
    fileRow(alice, file.name).getByRole('button', { name: file.name, exact: true }),
  );
  await alice.keyboard.press('Enter');
  const drawer = alice.getByTestId('file-drawer');
  await expect(drawer).toBeVisible();

  // Share with Bob, choosing Download with the arrow keys.
  await tabTo(alice, drawer.getByRole('button', { name: 'Share', exact: true }).first());
  await alice.keyboard.press('Enter');
  const dialog = alice.getByRole('dialog', { name: /^Share “/ });
  await expect(dialog.getByLabel('Recipient email')).toBeFocused();
  await alice.keyboard.type(CAST.bob.email);
  await expect(dialog.getByTestId('recipient-match')).toBeVisible();
  await tabTo(alice, dialog.getByRole('radio', { name: /^View/ }));
  await alice.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('radio', { name: /^Download/ })).toBeChecked();
  await tabTo(alice, dialog.getByRole('button', { name: 'Share', exact: true }));
  await alice.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  const row = drawer.getByTestId('access-row').filter({ hasText: CAST.bob.email });
  await expect(row).toBeVisible();

  // Revoke and confirm.
  await tabTo(alice, row.getByRole('button', { name: `Revoke access for ${CAST.bob.email}` }));
  await alice.keyboard.press('Enter');
  const confirm = alice.getByRole('alertdialog').or(alice.getByRole('dialog', { name: /Revoke/ }));
  await expect(confirm).toBeVisible();
  await tabTo(alice, confirm.getByRole('button', { name: 'Revoke access' }));
  await alice.keyboard.press('Enter');
  await expect(drawer.getByText('Only you can access this file.')).toBeVisible();
});
