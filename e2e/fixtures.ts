import { test as base, expect, request as pwRequest } from '@playwright/test';
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createRequire } from 'node:module';
import path from 'node:path';
import { baseURL, ROOT } from './stack';

export { expect };

/** The demo cast created by demo:reset (test-only passwords, documented in the README). */
export const CAST = {
  alice: { email: 'alice@demo.test', password: 'Alice-Demo-Pass-2026' },
  bob: { email: 'bob@demo.test', password: 'Bob-Demo-Pass-2026' },
  charlie: { email: 'charlie@demo.test', password: 'Charlie-Demo-Pass-2026' },
  admin: { email: 'admin@demo.test', password: 'Admin-Demo-Pass-2026' },
} as const;
export type Actor = keyof typeof CAST;

const require = createRequire(import.meta.url);
const samples = require(path.join(ROOT, 'scripts/lib/samples.cjs')) as {
  pdf: (title: string, lines: string[]) => Buffer;
};

/** A small, real PDF with unique content, so every test works on its own file. */
export function samplePdf(name: string): { name: string; mimeType: string; buffer: Buffer } {
  return {
    name,
    mimeType: 'application/pdf',
    buffer: samples.pdf(name.replace(/\.pdf$/, ''), [
      `Generated for ${name}`,
      new Date().toISOString(),
    ]),
  };
}

/** Signs in through the API: the refresh cookie lands in this context, the app restores the session. */
export async function signInApi(
  context: BrowserContext,
  who: { email: string; password: string },
): Promise<void> {
  const res = await context.request.post('/api/auth/login', { data: who });
  expect(res.status(), `sign-in as ${who.email}`).toBe(200);
}

/** A separate browser context per person, exactly like separate people on separate machines. */
export async function openAs(
  browser: Browser,
  who: Actor | { email: string; password: string },
  path = '/',
): Promise<Page> {
  const context = await browser.newContext();
  await signInApi(context, typeof who === 'string' ? CAST[who] : who);
  const page = await context.newPage();
  await page.goto(path);
  await expect(page.getByTestId('user-menu')).toBeVisible();
  return page;
}

/**
 * A separate API session (its own login, so it never races the app's refresh-token rotation)
 * for direct checks such as "the direct download URL returns 404".
 */
export async function apiAs(who: Actor): Promise<{ api: APIRequestContext; token: string }> {
  const api = await pwRequest.newContext({ baseURL });
  const res = await api.post('/api/auth/login', { data: CAST[who] });
  expect(res.status(), `API sign-in as ${who}`).toBe(200);
  const { accessToken: token } = (await res.json()) as { accessToken: string };
  return { api, token };
}

export async function directDownloadStatus(who: Actor, fileId: string): Promise<number> {
  const { api, token } = await apiAs(who);
  const res = await api.get(`/api/files/${fileId}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  await api.dispose();
  return res.status();
}

export async function uploadVia(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(file);
  await expect(
    page.getByTestId('upload-row').filter({ hasText: file.name }).getByLabel('Secured'),
  ).toBeVisible({ timeout: 20_000 });
}

/** The visible row for a file in My Files (the mobile card list renders the same names hidden). */
export function fileRow(page: Page, name: string) {
  return page.getByTestId('file-row').filter({ hasText: name });
}

export async function fileIdByName(owner: Actor, name: string): Promise<string> {
  const { api, token } = await apiAs(owner);
  const res = await api.get(`/api/files?q=${encodeURIComponent(name)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as { items: { id: string; originalName: string }[] };
  await api.dispose();
  const hit = body.items.find((f) => f.originalName === name);
  expect(hit, `file ${name} exists`).toBeTruthy();
  return hit!.id;
}

/** Shares from the file drawer through the real dialog. */
export async function shareFromDrawer(
  page: Page,
  email: string,
  level: 'View' | 'Download',
): Promise<void> {
  const drawer = page.getByTestId('file-drawer');
  await drawer.getByRole('button', { name: 'Share', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /^Share “/ });
  await dialog.getByLabel('Recipient email').fill(email);
  await expect(dialog.getByTestId('recipient-match')).toBeVisible();
  const name = new RegExp(`^${level}`);
  const radio = dialog.getByRole('radio', { name });
  await dialog.locator('label', { has: page.getByRole('radio', { name }) }).click();
  await expect(radio).toBeChecked();
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(drawer.getByTestId('access-row').filter({ hasText: email })).toBeVisible();
}

/** axe-core: no serious or critical violations (G8 / T30). */
export async function expectAccessible(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    ),
    `axe on ${label}`,
  ).toEqual([]);
}

export const test = base;
