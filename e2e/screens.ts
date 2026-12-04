import type { Browser, Page } from '@playwright/test';
import { CAST, expect, fileIdByName, signInApi } from './fixtures';
import type { Actor } from './fixtures';

export type Theme = 'light' | 'dark';

export interface Screen {
  name: string;
  as: Actor | null;
  path: string | (() => Promise<string>);
  /** Optional interaction after load (open a drawer, dialog, …). */
  prepare?: (page: Page) => Promise<void>;
  ready: (page: Page) => Promise<void>;
}

const h1 = (text: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible();
};

/** Every screen of the app, as the person who would normally see it. */
export const SCREENS: Screen[] = [
  { name: 'sign-in', as: null, path: '/sign-in', ready: h1(/sign in/i) },
  { name: 'sign-up', as: null, path: '/sign-up', ready: h1(/create/i) },
  { name: 'overview', as: 'alice', path: '/', ready: h1(/Good/) },
  {
    name: 'my-files',
    as: 'alice',
    path: '/files',
    ready: async (p) =>
      expect(p.getByText('Exam-Results-2026.pdf').locator('visible=true').first()).toBeVisible(),
  },
  {
    name: 'file-drawer',
    as: 'alice',
    path: '/files',
    prepare: async (p) => {
      await p.getByText('Research-Draft.docx').locator('visible=true').first().click();
    },
    ready: async (p) => expect(p.getByTestId('file-drawer')).toBeVisible(),
  },
  {
    name: 'share-dialog',
    as: 'alice',
    path: '/files',
    prepare: async (p) => {
      await p.getByText('Budget-Q4.xlsx').locator('visible=true').first().click();
      await p
        .getByTestId('file-drawer')
        .getByRole('button', { name: 'Share', exact: true })
        .first()
        .click();
      await p.getByLabel('Recipient email').fill(CAST.bob.email);
      await expect(p.getByTestId('share-summary')).toBeVisible();
    },
    ready: async (p) => expect(p.getByRole('dialog', { name: /^Share “/ })).toBeVisible(),
  },
  {
    name: 'file-viewer',
    as: 'alice',
    path: '/files',
    prepare: async (p) => {
      await p
        .getByRole('button', { name: 'Open Exam-Results-2026.pdf' })
        .locator('visible=true')
        .first()
        .click();
    },
    ready: async (p) =>
      expect(p.getByTestId('file-viewer').getByRole('img', { name: 'Page 1' })).toBeVisible(),
  },
  {
    name: 'file-detail',
    as: 'alice',
    path: async () => `/files/${await fileIdByName('alice', 'Research-Draft.docx')}`,
    ready: h1('Research-Draft.docx'),
  },
  {
    name: 'shared-with-me',
    as: 'bob',
    path: '/shared',
    ready: async (p) =>
      expect(p.getByText('Research-Draft.docx').locator('visible=true').first()).toBeVisible(),
  },
  { name: 'activity', as: 'alice', path: '/activity', ready: h1('Activity') },
  { name: 'settings', as: 'alice', path: '/settings', ready: h1('Settings') },
  {
    name: 'notifications',
    as: 'bob',
    path: '/',
    prepare: async (p) => p.getByTestId('notifications-bell').click(),
    ready: async (p) =>
      expect(
        p.getByRole('dialog', { name: 'Notifications' }).or(p.getByLabel('Notifications').last()),
      ).toBeVisible(),
  },
  { name: 'admin-users', as: 'admin', path: '/admin/users', ready: h1('Users') },
  { name: 'security-center', as: 'admin', path: '/admin/security', ready: h1(/Security/) },
  { name: 'audit-log-admin', as: 'admin', path: '/activity?scope=all', ready: h1('Activity') },
  { name: 'not-found', as: 'alice', path: '/no-such-page', ready: h1('This page isn’t available') },
  {
    name: 'forbidden',
    as: 'alice',
    path: '/admin/users',
    ready: h1('You don’t have permission to view this'),
  },
];

export async function openScreen(
  browser: Browser,
  screen: Screen,
  theme: Theme,
  width = 1440,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: width < 500 ? 812 : width < 1000 ? 1024 : 900 },
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  await context.addInitScript((t) => {
    try {
      localStorage.setItem('vaultline-theme', t);
    } catch {
      /* ignore */
    }
  }, theme);
  if (screen.as) await signInApi(context, CAST[screen.as]);
  const page = await context.newPage();
  const path = typeof screen.path === 'string' ? screen.path : await screen.path();
  await page.goto(path);
  if (screen.as)
    await expect(
      page
        .getByTestId('user-menu')
        .or(page.getByRole('button', { name: 'Open navigation' }))
        .first(),
    ).toBeVisible();
  if (screen.prepare) await screen.prepare(page);
  await screen.ready(page);
  // Let fonts, queries and entrance animations settle (the live event stream keeps the network
  // busy, so "networkidle" never arrives on signed-in screens).
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  return page;
}
