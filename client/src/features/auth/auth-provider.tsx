import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, refreshAccessToken, tokenStore } from '@/api/client';
import type { User } from '@/api/types';
import { AuthContext } from './auth-context';
import type { AuthContextValue, AuthStatus } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const locationRef = useRef(location);
  locationRef.current = location;

  const loadMe = useCallback(async () => {
    const { user: me } = await api<{ user: User }>('/api/auth/me');
    setUser(me);
    setStatus('authenticated');
    return me;
  }, []);

  // Restore the session from the refresh cookie on first load (the access token is memory-only).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = await refreshAccessToken();
      if (cancelled) return;
      if (!token) {
        setStatus('anonymous');
        return;
      }
      try {
        await loadMe();
      } catch {
        if (!cancelled) setStatus('anonymous');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  const endSession = useCallback(
    (message?: string) => {
      tokenStore.set(null);
      setUser(null);
      setStatus('anonymous');
      queryClient.clear();
      const { pathname, search } = locationRef.current;
      const next = pathname.startsWith('/sign-')
        ? ''
        : `?next=${encodeURIComponent(pathname + search)}`;
      void navigate(`/sign-in${next}`, { replace: true });
      if (message) toast.message(message);
    },
    [navigate, queryClient],
  );

  // A failed silent refresh anywhere in the app ends the session.
  useEffect(() => {
    tokenStore.onSessionEnded(() => endSession('Your session ended. Sign in again to continue.'));
    return () => tokenStore.onSessionEnded(null);
  }, [endSession]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await api<{ accessToken: string; user: User }>('/api/auth/login', {
        method: 'POST',
        json: { email, password },
        noRefresh: true,
      });
      tokenStore.set(res.accessToken);
      queryClient.clear();
      return loadMe();
    },
    [loadMe, queryClient],
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      await api('/api/auth/register', {
        method: 'POST',
        json: { email, password },
        noRefresh: true,
      });
      return signIn(email, password);
    },
    [signIn],
  );

  const signOut = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', noRefresh: true });
    } catch {
      /* the local session ends either way */
    }
    tokenStore.set(null);
    setUser(null);
    setStatus('anonymous');
    queryClient.clear();
    void navigate('/sign-in', { replace: true });
  }, [navigate, queryClient]);

  const refreshUser = useCallback(async () => {
    await loadMe();
  }, [loadMe]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, signOut, refreshUser }),
    [status, user, signIn, signUp, signOut, refreshUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
