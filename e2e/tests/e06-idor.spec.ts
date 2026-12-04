import { CAST, expect, fileIdByName, openAs, test } from '../fixtures';

test('E6 Bob opens Alice’s file ID directly: 404 page, ACCESS_DENIED in Alice’s activity', async ({
  browser,
}) => {
  const fileId = await fileIdByName('alice', 'Budget-Q4.xlsx');
  const bob = await openAs(browser, 'bob');
  await bob.goto(`/files/${fileId}`);
  await expect(bob.getByRole('heading', { name: 'This page isn’t available' })).toBeVisible();
  await expect(bob.getByText('Budget-Q4.xlsx')).toHaveCount(0);

  const alice = await openAs(browser, 'alice', '/activity?result=DENIED');
  await expect(
    alice.getByText(`Blocked: ${CAST.bob.email} tried to open your file`).first(),
  ).toBeVisible();
});

test('E12 Charlie opens Alice’s file URL: 404 for Charlie, live alert for Alice', async ({
  browser,
}) => {
  const fileId = await fileIdByName('alice', 'Exam-Results-2026.pdf');
  const alice = await openAs(browser, 'alice', '/files');
  // Give the live stream a moment to connect before the attempt.
  await alice.waitForTimeout(500);
  const charlie = await openAs(browser, 'charlie');
  await charlie.goto(`/files/${fileId}`);
  await expect(charlie.getByRole('heading', { name: 'This page isn’t available' })).toBeVisible();

  // No reload: the alert arrives over the live stream.
  await expect(
    alice.getByText(new RegExp(`${CAST.charlie.email}.*(tried|blocked)`, 'i')).first(),
  ).toBeVisible({ timeout: 5_000 });
  await expect(alice.getByRole('button', { name: /^Notifications, \d+ unread$/ })).toBeVisible();
});
