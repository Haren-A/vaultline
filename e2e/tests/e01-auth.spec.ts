import { expect, test } from '../fixtures';

test('E1 register, sign in and sign out', async ({ page }) => {
  const email = `e1-${Date.now()}@demo.test`;
  const password = 'E1-Strong-Pass-2026!';

  await page.goto('/sign-up');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[autocomplete=new-password]').first().fill(password);
  await page.locator('input[autocomplete=new-password]').nth(1).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('user-menu')).toBeVisible();

  await page.getByTestId('user-menu').click();
  await page.getByTestId('sign-out').click();
  await expect(page).toHaveURL(/\/sign-in/);

  await page.locator('input[type=email]').fill(email);
  await page.locator('input[autocomplete=current-password]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Good');

  await page.getByTestId('user-menu').click();
  await page.getByTestId('sign-out').click();
  await expect(page).toHaveURL(/\/sign-in/);
  // Signed out means signed out: protected routes send you back with the return path kept.
  await page.goto('/files');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Ffiles/);
});

test('E9 repeated wrong passwords show the lockout message with a countdown', async ({
  page,
  request,
}) => {
  const email = `e9-${Date.now()}@demo.test`;
  const created = await request.post('/api/auth/register', {
    data: { email, password: 'E9-Strong-Pass-2026!' },
  });
  expect(created.status()).toBe(201);

  await page.goto('/sign-in');
  await page.locator('input[type=email]').fill(email);
  const password = page.locator('input[autocomplete=current-password]');
  const alert = page.getByRole('alert').filter({ hasText: 'Too many sign-in attempts' });
  for (let i = 0; i < 7 && !(await alert.isVisible()); i += 1) {
    await password.fill(`wrong-password-${i}`);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/auth/login')),
      page.getByRole('button', { name: 'Sign in' }).click(),
    ]);
  }
  await expect(alert).toBeVisible();
  const countdown = alert.locator('.font-mono');
  await expect(countdown).toHaveText(/^\d{1,2}:\d{2}$/);
  const first = await countdown.textContent();
  await expect(countdown).not.toHaveText(first ?? '', { timeout: 3_000 });
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
});
