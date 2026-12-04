import { CAST, expect, signInApi, test } from '../fixtures';
import { production } from '../stack';

// G9: the production build loads with no console errors, under the production security headers.
test.skip(!production, 'Runs against the production build (npm run test:e2e:prod).');

test('G9 production build: security headers and a clean console on every main screen', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    // The silent session-restore check answers 401 before sign-in; that is expected, not an error.
    if (m.type() === 'error' && !/status of 401/.test(m.text())) problems.push(m.text());
  });

  const res = await page.goto('/sign-in');
  const headers = res!.headers();
  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');

  await signInApi(context, CAST.alice);
  for (const path of ['/', '/files', '/shared', '/activity', '/settings']) {
    await page.goto(path);
    await expect(page.getByTestId('user-menu')).toBeVisible();
    await page.waitForTimeout(300);
  }
  await page.goto('/files');
  await page.getByText('Exam-Results-2026.pdf').locator('visible=true').first().click();
  await expect(page.getByTestId('file-drawer')).toBeVisible();
  expect(problems).toEqual([]);
});
