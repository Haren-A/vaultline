import { CAST, expect, openAs, test } from '../fixtures';

test('E7 the admin reviews the global audit log and disables Bob; Bob is signed out', async ({
  browser,
}) => {
  const bob = await openAs(browser, 'bob', '/shared');
  const admin = await openAs(browser, 'admin', '/activity?scope=all');

  await expect(admin.getByRole('button', { name: 'All users' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(admin.getByText(CAST.alice.email).first()).toBeVisible();

  await admin.goto('/admin/users');
  const row = admin.getByTestId('user-row').filter({ hasText: CAST.bob.email });
  await row.getByRole('button', { name: 'Disable' }).click();
  await admin.getByRole('button', { name: 'Disable account' }).click();
  await expect(row.getByRole('button', { name: 'Enable' })).toBeVisible();

  // Bob is signed out: live over the event stream, or at the latest on his very next action.
  const navigated = await bob
    .waitForURL(/\/sign-in/, { timeout: 3_000 })
    .then(() => true)
    .catch(() => false);
  if (!navigated) {
    await bob.getByRole('link', { name: 'My Files' }).first().click();
    await expect(bob).toHaveURL(/\/sign-in/, { timeout: 10_000 });
  }

  // And he cannot sign back in while disabled.
  const res = await bob.request.post('/api/auth/login', { data: CAST.bob });
  expect(res.status()).toBe(401);

  await admin.goto('/admin/security');
  await expect(admin.getByRole('heading', { level: 1 })).toBeVisible();

  // Restore the demo state for later flows.
  await admin.goto('/admin/users');
  await admin
    .getByTestId('user-row')
    .filter({ hasText: CAST.bob.email })
    .getByRole('button', { name: 'Enable' })
    .click();
  await expect(
    admin
      .getByTestId('user-row')
      .filter({ hasText: CAST.bob.email })
      .getByRole('button', { name: 'Disable' }),
  ).toBeVisible();
});
