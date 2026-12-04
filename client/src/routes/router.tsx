import type { ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import type { RouteObject } from 'react-router';
import { Root } from './root';
import { PublicOnly, RequireAdmin, RequireAuth } from '@/features/auth/guards';
import { AppShell } from '@/features/shell/app-shell';
import { NotFoundPage, RouteErrorPage } from './system-pages';

const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({
  Component: (await load()).default,
});

/** The route tree, shared by the app and by tests that render the whole app in memory. */
export const routes: RouteObject[] = [
  {
    element: <Root />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: '/sign-in',
        lazy: page(async () => {
          const { SignInPage } = await import('@/features/auth/sign-in-page');
          return {
            default: () => (
              <PublicOnly>
                <SignInPage />
              </PublicOnly>
            ),
          };
        }),
      },
      {
        path: '/sign-up',
        lazy: page(async () => {
          const { SignUpPage } = await import('@/features/auth/sign-up-page');
          return {
            default: () => (
              <PublicOnly>
                <SignUpPage />
              </PublicOnly>
            ),
          };
        }),
      },
      {
        path: '/',
        element: (
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        ),
        errorElement: <RouteErrorPage />,
        children: [
          {
            index: true,
            lazy: page(async () => ({
              default: (await import('@/features/overview/overview-page')).OverviewPage,
            })),
          },
          {
            path: 'files',
            lazy: page(async () => ({
              default: (await import('@/features/files/my-files-page')).MyFilesPage,
            })),
          },
          {
            path: 'files/:id',
            lazy: page(async () => ({
              default: (await import('@/features/files/file-detail-page')).FileDetailPage,
            })),
          },
          {
            path: 'shared',
            lazy: page(async () => ({
              default: (await import('@/features/shared/shared-with-me-page')).SharedWithMePage,
            })),
          },
          {
            path: 'activity',
            lazy: page(async () => ({
              default: (await import('@/features/activity/activity-page')).ActivityPage,
            })),
          },
          {
            path: 'settings',
            lazy: page(async () => ({
              default: (await import('@/features/settings/settings-page')).SettingsPage,
            })),
          },
          {
            path: 'admin/users',
            lazy: page(async () => {
              const { AdminUsersPage } = await import('@/features/admin/admin-users-page');
              return {
                default: () => (
                  <RequireAdmin>
                    <AdminUsersPage />
                  </RequireAdmin>
                ),
              };
            }),
          },
          {
            path: 'admin/security',
            lazy: page(async () => {
              const { SecurityCenterPage } = await import('@/features/admin/security-center-page');
              return {
                default: () => (
                  <RequireAdmin>
                    <SecurityCenterPage />
                  </RequireAdmin>
                ),
              };
            }),
          },
          {
            path: 'admin/crypto-log',
            lazy: page(async () => {
              const { CryptoLogPage } = await import('@/features/crypto-log/crypto-log-page');
              return {
                default: () => (
                  <RequireAdmin>
                    <CryptoLogPage />
                  </RequireAdmin>
                ),
              };
            }),
          },
          // The component gallery ships only in development builds.
          ...(import.meta.env.DEV
            ? [
                {
                  path: 'design-system',
                  lazy: page(async () => ({
                    default: (await import('./design-system/DesignSystemPage')).DesignSystemPage,
                  })),
                },
              ]
            : []),
          { path: '*', element: <NotFoundPage embedded /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
