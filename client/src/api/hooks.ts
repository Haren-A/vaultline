import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type {
  AdminUser,
  AppNotification,
  AuditEntry,
  CryptoTrace,
  FileDetail,
  FileItem,
  Paged,
  Permission,
  PermissionLevel,
  SecurityOverview,
  Session,
  SharedFile,
  Stats,
  User,
} from './types';

export const qk = {
  stats: ['stats'] as const,
  files: (params?: FileListParams) =>
    params ? (['files', params] as const) : (['files'] as const),
  file: (id: string) => ['file', id] as const,
  fileActivity: (id: string) => ['file', id, 'activity'] as const,
  permissions: (id: string) => ['file', id, 'permissions'] as const,
  shared: ['shared'] as const,
  notifications: ['notifications'] as const,
  audit: (scope: 'mine' | 'admin', params?: AuditParams) =>
    params ? (['audit', scope, params] as const) : (['audit', scope] as const),
  traces: (params?: TraceParams) =>
    params ? (['admin', 'traces', params] as const) : (['admin', 'traces'] as const),
  sessions: ['sessions'] as const,
  adminUsers: (params?: { q?: string; page?: number }) =>
    params ? (['admin', 'users', params] as const) : (['admin', 'users'] as const),
  security: ['admin', 'security'] as const,
};

export interface FileListParams {
  q?: string;
  sort?: string;
  type?: string;
  page?: number;
  limit?: number;
}

export function useFiles(params: FileListParams) {
  return useQuery({
    queryKey: qk.files(params),
    queryFn: ({ signal }) => api<Paged<FileItem>>('/api/files', { query: { ...params }, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useFile(id: string | null) {
  return useQuery({
    queryKey: qk.file(id ?? ''),
    queryFn: ({ signal }) =>
      api<{ file: FileDetail }>(`/api/files/${id}`, { signal }).then((r) => r.file),
    enabled: Boolean(id),
    retry: false,
  });
}

export function useFileActivity(id: string | null, enabled = true) {
  return useQuery({
    queryKey: qk.fileActivity(id ?? ''),
    queryFn: ({ signal }) =>
      api<{ items: AuditEntry[] }>(`/api/files/${id}/activity`, { signal }).then((r) => r.items),
    enabled: Boolean(id) && enabled,
    retry: false,
  });
}

export function usePermissions(fileId: string | null, enabled = true) {
  return useQuery({
    queryKey: qk.permissions(fileId ?? ''),
    queryFn: ({ signal }) =>
      api<{ items: Permission[] }>(`/api/files/${fileId}/permissions`, { signal }).then(
        (r) => r.items,
      ),
    enabled: Boolean(fileId) && enabled,
    retry: false,
  });
}

export function useSharedFiles() {
  return useQuery({
    queryKey: qk.shared,
    queryFn: ({ signal }) =>
      api<{ items: SharedFile[] }>('/api/files/shared', { signal }).then((r) => r.items),
  });
}

export function useStats() {
  return useQuery({
    queryKey: qk.stats,
    queryFn: ({ signal }) => api<Stats>('/api/stats', { signal }),
  });
}

export function useNotifications() {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: ({ signal }) =>
      api<Paged<AppNotification> & { unreadCount: number }>('/api/notifications', {
        query: { limit: 50 },
        signal,
      }),
  });
}

export interface AuditParams {
  action?: string;
  result?: string;
  from?: string;
  to?: string;
  user?: string;
  page?: number;
  limit?: number;
}

export function useAudit(scope: 'mine' | 'admin', params: AuditParams, enabled = true) {
  return useQuery({
    queryKey: qk.audit(scope, params),
    queryFn: ({ signal }) =>
      api<Paged<AuditEntry>>(scope === 'admin' ? '/api/admin/audit' : '/api/audit', {
        query: { ...params },
        signal,
      }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export interface TraceParams {
  kind?: string;
  file?: string;
  user?: string;
  page?: number;
  limit?: number;
}

/**
 * The crypto log (admin only). Polls while the page is visible so a demo shows new steps without
 * a reload.
 */
export function useTraces(params: TraceParams) {
  return useQuery({
    queryKey: qk.traces(params),
    queryFn: ({ signal }) =>
      api<Paged<CryptoTrace>>('/api/admin/traces', { query: { ...params }, signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 5000,
  });
}

export function useSessions() {
  return useQuery({
    queryKey: qk.sessions,
    queryFn: ({ signal }) =>
      api<{ items: Session[] }>('/api/sessions', { signal }).then((r) => r.items),
  });
}

export function useAdminUsers(params: { q?: string; page?: number }) {
  return useQuery({
    queryKey: qk.adminUsers(params),
    queryFn: ({ signal }) =>
      api<Paged<AdminUser>>('/api/admin/users', { query: { ...params, limit: 25 }, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useSecurityOverview() {
  return useQuery({
    queryKey: qk.security,
    queryFn: ({ signal }) => api<SecurityOverview>('/api/admin/security', { signal }),
    refetchInterval: 15_000,
  });
}

export function lookupUser(email: string, signal?: AbortSignal) {
  return api<{ user: { id: string; email: string; self: boolean } }>('/api/users/lookup', {
    query: { email },
    signal,
  }).then((r) => r.user);
}

/* ---------- mutations ---------- */

function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: readonly (readonly unknown[])[]) =>
    Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useRenameFile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<{ file: FileItem }>(`/api/files/${id}`, { method: 'PATCH', json: { name } }),
    onSuccess: (_d, v) => invalidate(qk.files(), qk.file(v.id), qk.stats),
  });
}

export function useDeleteFile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id }: { id: string; name: string }) =>
      api(`/api/files/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate(qk.files(), qk.stats, ['me']),
  });
}

export function useGrantAccess(fileId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { email: string; level: PermissionLevel; expiresAt: string | null }) =>
      api<{ permission: Permission }>(`/api/files/${fileId}/permissions`, {
        method: 'POST',
        json: input,
      }),
    onSuccess: () =>
      invalidate(qk.permissions(fileId), qk.files(), qk.fileActivity(fileId), qk.stats),
  });
}

export function useUpdatePermission(fileId: string) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { pid: string; level?: PermissionLevel; expiresAt?: string | null }) =>
      api<{ permission: Permission }>(`/api/files/${fileId}/permissions/${input.pid}`, {
        method: 'PATCH',
        json: { level: input.level, expiresAt: input.expiresAt },
      }),
    // Optimistic: the level changes in the list immediately and rolls back on error.
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: qk.permissions(fileId) });
      const previous = qc.getQueryData<Permission[]>(qk.permissions(fileId));
      if (previous && input.level) {
        qc.setQueryData<Permission[]>(
          qk.permissions(fileId),
          previous.map((p) => (p.id === input.pid ? { ...p, level: input.level! } : p)),
        );
      }
      return { previous };
    },
    onError: (_e, _v, context) => {
      if (context?.previous) qc.setQueryData(qk.permissions(fileId), context.previous);
    },
    onSettled: () => invalidate(qk.permissions(fileId), qk.files(), qk.fileActivity(fileId)),
  });
}

export function useRevokeAccess(fileId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ pid }: { pid: string; email: string }) =>
      api(`/api/files/${fileId}/permissions/${pid}`, { method: 'DELETE' }),
    onSuccess: () =>
      invalidate(qk.permissions(fileId), qk.files(), qk.fileActivity(fileId), qk.stats),
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/notifications/${id}/read`, { method: 'PATCH' }),
    onMutate: (id) => {
      qc.setQueryData<Paged<AppNotification> & { unreadCount: number }>(qk.notifications, (old) =>
        old
          ? {
              ...old,
              unreadCount: Math.max(
                0,
                old.unreadCount - (old.items.some((n) => n.id === id && !n.readAt) ? 1 : 0),
              ),
              items: old.items.map((n) =>
                n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n,
              ),
            }
          : old,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ updated: number }>('/api/notifications/read-all', { method: 'POST' }),
    onMutate: () => {
      const now = new Date().toISOString();
      qc.setQueryData<Paged<AppNotification> & { unreadCount: number }>(qk.notifications, (old) =>
        old
          ? {
              ...old,
              unreadCount: 0,
              items: old.items.map((n) => ({ ...n, readAt: n.readAt ?? now })),
            }
          : old,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}

export function useRevokeSession() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api(`/api/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => invalidate(qk.sessions),
  });
}

export function useChangePassword() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api<{ accessToken?: string }>('/api/auth/change-password', { method: 'POST', json: input }),
    onSuccess: () => invalidate(qk.sessions),
  });
}

export function useSetUserStatus() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'disabled'; email: string }) =>
      api<{ user: User }>(`/api/admin/users/${id}`, { method: 'PATCH', json: { status } }),
    onSuccess: () => invalidate(qk.adminUsers(), qk.security, qk.audit('admin')),
  });
}
