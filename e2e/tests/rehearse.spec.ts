/*
 * E13 / npm run demo:rehearse — the Section 9 playbook, act by act, in separate browser windows
 * (Alice, Bob, Charlie, Admin) plus the real demo scripts. Use it to rehearse, or as the backup
 * if a live step fails. Every step is asserted, so a green run means the live demo will work.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import {
  CAST,
  expect,
  fileIdByName,
  fileRow,
  samplePdf,
  shareFromDrawer,
  signInApi,
  test,
  uploadVia,
} from '../fixtures';
import { apiURL, SERVER_DIR, serverEnv } from '../stack';

const say = (text: string) => console.log(`\n\x1b[1m\x1b[36m▶ ${text}\x1b[0m`);

function demoScript(name: string, args: string[] = []): string {
  const output = execFileSync('npx', ['tsx', `scripts/${name}.ts`, ...args], {
    cwd: SERVER_DIR,
    env: { ...process.env, ...serverEnv(), API_URL: apiURL, FORCE_COLOR: '1' },
    encoding: 'utf8',
  });
  console.log(output);
  return output;
}

async function window(browser: Browser, who: keyof typeof CAST | null, path = '/'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (who) await signInApi(context, CAST[who]);
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

test('E13 the whole demo, start to finish', async ({ browser }) => {
  const pause = (page: Page, ms = 600) => page.waitForTimeout(process.env.CI ? 0 : ms);

  say('Act 1 · Secure accounts: register live, then lock an account with wrong passwords');
  const visitor = await window(browser, null, '/sign-up');
  const examinerEmail = `examiner-${Date.now()}@demo.test`;
  const examinerPassword = 'Examiner-Live-Pass-2026!';
  await visitor.locator('input[type=email]').fill(examinerEmail);
  await visitor
    .locator('input[autocomplete=new-password]')
    .first()
    .pressSequentially('Examiner-Live-Pass-2026!', { delay: process.env.CI ? 0 : 40 });
  await expect(visitor.getByText(/^Strength: (Good|Strong)$/)).toBeVisible();
  await visitor.locator('input[autocomplete=new-password]').nth(1).fill(examinerPassword);
  await visitor.getByRole('button', { name: 'Create account' }).click();
  await expect(visitor.getByTestId('user-menu')).toBeVisible();
  await visitor.context().close();

  const charlie = await window(browser, null, '/sign-in');
  await charlie.locator('input[type=email]').fill(examinerEmail);
  const lockout = charlie.getByText('Too many sign-in attempts');
  for (let i = 0; i < 7 && !(await lockout.isVisible()); i += 1) {
    await charlie.locator('input[autocomplete=current-password]').fill(`wrong-guess-${i}`);
    await Promise.all([
      charlie.waitForResponse((r) => r.url().endsWith('/api/auth/login')),
      charlie.getByRole('button', { name: 'Sign in' }).click(),
    ]);
  }
  await expect(lockout).toBeVisible();
  await pause(charlie, 1500);

  say('Act 2 · Encrypted upload: Uploading → Encrypting → Secured, then the bytes on disk');
  const alice = await window(browser, 'alice', '/files');
  const file = samplePdf(`Thesis-Final-${Date.now()}.pdf`);
  await uploadVia(alice, file);
  await fileRow(alice, file.name).click();
  await expect(alice.getByTestId('file-drawer').getByText('Encrypted at rest')).toBeVisible();
  const fileId = await fileIdByName('alice', file.name);
  const shown = demoScript('show-encrypted', [fileId]);
  expect(shown).toContain('Master key not found');

  say('Act 3 · Controlled sharing: VIEW first, live bell, then upgrade to DOWNLOAD');
  const bob = await window(browser, 'bob', '/shared');
  await shareFromDrawer(alice, CAST.bob.email, 'View');
  await expect(bob.getByRole('button', { name: /^Notifications, \d+ unread$/ })).toBeVisible({
    timeout: 5_000,
  });
  await bob.reload();
  const bobRow = bob.getByTestId('shared-row').filter({ hasText: file.name });
  await expect(bobRow.getByRole('button', { name: /not allowed: view only/ })).toBeDisabled();
  const drawer = alice.getByTestId('file-drawer');
  await drawer.getByRole('combobox', { name: `Permission for ${CAST.bob.email}` }).click();
  await alice.getByRole('option', { name: 'Can download' }).click();
  await bob.reload();
  const [download] = await Promise.all([
    bob.waitForEvent('download'),
    bobRow.getByRole('button', { name: `Download ${file.name}` }).click(),
  ]);
  expect(readFileSync((await download.path())!).equals(file.buffer)).toBe(true);
  await expect(alice.getByText(`${CAST.bob.email} downloaded ${file.name}`).first()).toBeVisible({
    timeout: 5_000,
  });

  say('Act 4 · Unauthorized access: Charlie pastes the URL, then the attack script');
  await charlie.context().close();
  const charlieIn = await window(browser, 'charlie', `/files/${fileId}`);
  await expect(charlieIn.getByRole('heading', { name: 'This page isn’t available' })).toBeVisible();
  await expect(
    alice.getByText(new RegExp(`Blocked: ${CAST.charlie.email} tried to open`)).first(),
  ).toBeVisible({ timeout: 5_000 });
  const attack = demoScript('attack', [`--url=${apiURL}`]);
  expect(attack).toMatch(/All \d+ attacks BLOCKED/);

  say('Act 5 · Instant revocation: Bob has the file open, Alice revokes, Bob clicks Download');
  await bobRow.getByRole('button', { name: file.name }).first().click();
  await alice.keyboard.press('Escape');
  await fileRow(alice, file.name).click();
  await alice
    .getByTestId('file-drawer')
    .getByRole('button', { name: `Revoke access for ${CAST.bob.email}` })
    .click();
  await alice.getByRole('button', { name: 'Revoke access' }).click();
  await bob
    .getByTestId('file-drawer')
    .getByRole('button', { name: `Download ${file.name}` })
    .click();
  await expect(bob.getByText('You no longer have access to this file')).toBeVisible();
  await bob.keyboard.press('Escape');
  await expect(bob.getByTestId('shared-row').filter({ hasText: file.name })).toHaveCount(0);

  say('Act 6 · Tamper detection: flip one byte, download refused, scan flags exactly that file');
  const budgetId = await fileIdByName('alice', 'Budget-Q4.xlsx');
  demoScript('tamper', [budgetId]);
  await alice.keyboard.press('Escape');
  await alice.goto('/files');
  await fileRow(alice, 'Budget-Q4.xlsx').click();
  await alice
    .getByTestId('file-drawer')
    .getByRole('button', { name: 'Download Budget-Q4.xlsx' })
    .click();
  await expect(alice.getByText('Integrity check failed').first()).toBeVisible();
  const adminPage = await window(browser, 'admin', '/admin/security');
  await adminPage.getByTestId('run-scan').click();
  const result = adminPage.getByTestId('scan-result');
  await expect(result).toContainText(/1 of \d+ files failed verification/, { timeout: 20_000 });
  await expect(result).toContainText('Budget-Q4.xlsx');
  demoScript('tamper', [budgetId]); // flips the same bit back, so the demo can run again

  say('Act 7 · Audit & monitoring: the global log, filtered to DENIED, exported as CSV');
  await adminPage.goto('/activity?scope=all&result=DENIED');
  await expect(adminPage.getByText(/Blocked: charlie@demo\.test/).first()).toBeVisible();
  const [csv] = await Promise.all([
    adminPage.waitForEvent('download'),
    adminPage.getByTestId('export-csv').click(),
  ]);
  const text = readFileSync((await csv.path())!, 'utf8');
  expect(text.split('\n')[0]).toMatch(/action/i);
  expect(text).toContain('ACCESS_DENIED');

  say('Act 8 · Quality proof: run `npm run verify` and open the coverage and Playwright reports');
  await pause(adminPage, 1500);
});
