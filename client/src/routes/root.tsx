import { Outlet } from 'react-router';
import { AuthProvider } from '@/features/auth/auth-provider';

/** Everything below the router shares one auth session. */
export function Root() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}
