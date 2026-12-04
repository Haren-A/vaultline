import {
  CAST,
  expect,
  fileRow,
  openAs,
  samplePdf,
  shareFromDrawer,
  test,
  uploadVia,
} from '../fixtures';

test('E11 Bob’s bell lights up live; Alice is told when Bob downloads', async ({ browser }) => {
  const alice = await openAs(browser, 'alice', '/files');
  const bob = await openAs(browser, 'bob', '/');
  // Clear Bob's unread count so the new badge is unambiguous.
  await bob.getByTestId('notifications-bell').click();
  const markAll = bob.getByRole('button', { name: /Mark all/i });
  if (await markAll.isEnabled()) await markAll.click();
  await bob.keyboard.press('Escape');
  await expect(bob.getByTestId('unread-badge')).toHaveCount(0);

  const file = samplePdf(`Live-${Date.now()}.pdf`);
  await uploadVia(alice, file);
  await fileRow(alice, file.name).click();
  await shareFromDrawer(alice, CAST.bob.email, 'Download');

  // Within 2 seconds, without a reload.
  await expect(bob.getByRole('button', { name: /^Notifications, \d+ unread$/ })).toBeVisible({
    timeout: 2_000,
  });
  await bob.getByTestId('notifications-bell').click();
  const item = bob.getByTestId('notification-item').filter({ hasText: file.name });
  await expect(item).toBeVisible();
  await bob.keyboard.press('Escape');

  await bob.goto('/shared');
  const row = bob.getByTestId('shared-row').filter({ hasText: file.name });
  await Promise.all([
    bob.waitForEvent('download'),
    row.getByRole('button', { name: `Download ${file.name}` }).click(),
  ]);

  await alice.keyboard.press('Escape');
  await expect(alice.getByTestId('file-drawer')).toBeHidden();
  await alice.getByTestId('notifications-bell').click();
  await expect(
    alice
      .getByTestId('notification-item')
      .filter({ hasText: CAST.bob.email })
      .filter({ hasText: /downloaded/i })
      .first(),
  ).toBeVisible({ timeout: 5_000 });
});
