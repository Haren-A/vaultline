/*
 * API client. The access token lives only in memory (never in localStorage); the refresh token is
 * an httpOnly cookie the browser sends to /api automatically. A 401 triggers one silent refresh
 * (shared by every request that fails at the same time) and a single retry; if the refresh fails
 * the session is over and the app returns to sign-in with the current path kept.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { details?: unknown; retryAfterSeconds?: number | null; requestId?: string | null } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = extra.details;
    this.retryAfterSeconds = extra.retryAfterSeconds ?? null;
    this.requestId = extra.requestId ?? null;
  }

  /** Field errors from a 400 VALIDATION_ERROR, keyed by field path. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { path?: string; message?: string }[]) {
      if (d.path && d.message && !(d.path in out)) out[d.path] = d.message;
    }
    return out;
  }
}

export const NETWORK_ERROR_MESSAGE = 'Can’t reach Vaultline. Check your connection and try again.';

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let onSessionEnded: (() => void) | null = null;
let onTokenChanged: ((token: string | null) => void) | null = null;

export const tokenStore = {
  get: () => accessToken,
  set(token: string | null) {
    accessToken = token;
    onTokenChanged?.(token);
  },
  /** Called when a refresh fails: the auth provider clears the user and redirects. */
  onSessionEnded(fn: (() => void) | null) {
    onSessionEnded = fn;
  },
  onTokenChanged(fn: ((token: string | null) => void) | null) {
    onTokenChanged = fn;
  },
};

interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    retryAfterSeconds?: number;
    requestId?: string;
  };
}

function retryAfterFrom(res: Response, body: ErrorBody): number | null {
  const header = Number(res.headers.get('Retry-After'));
  if (Number.isFinite(header) && header > 0) return header;
  const fromBody = body.error?.retryAfterSeconds;
  if (typeof fromBody === 'number') return fromBody;
  const details = body.error?.details as { retryAfterSeconds?: number } | undefined;
  return typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : null;
}

export async function toApiError(res: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await res.json()) as ErrorBody;
  } catch {
    body = {};
  }
  return new ApiError(
    res.status,
    body.error?.code ?? 'HTTP_ERROR',
    body.error?.message ?? 'Something went wrong. Try again.',
    {
      details: body.error?.details,
      retryAfterSeconds: retryAfterFrom(res, body),
      requestId: body.error?.requestId ?? null,
    },
  );
}

/** Exchanges the refresh cookie for a new access token. One request at a time, shared. */
export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) return null;
      const body = (await res.json()) as { accessToken: string };
      tokenStore.set(body.accessToken);
      return body.accessToken;
    } catch {
      return null;
    } finally {
      queueMicrotask(() => {
        refreshInFlight = null;
      });
    }
  })();
  return refreshInFlight;
}

export interface RequestOptions {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** Skip the silent refresh (auth endpoints). */
  noRefresh?: boolean;
}

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Raw fetch with auth header and refresh-once-on-401. Returns the Response (any status). */
export async function rawFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let body = options.body;
    if (options.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(options.json);
    }
    return fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body,
      credentials: 'same-origin',
      signal: options.signal,
    });
  };

  let res: Response;
  try {
    res = await send(accessToken);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE);
  }
  if (res.status === 401 && !options.noRefresh) {
    const fresh = await refreshAccessToken();
    if (!fresh) {
      tokenStore.set(null);
      onSessionEnded?.();
      return res;
    }
    res = await send(fresh);
  }
  return res;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await rawFetch(path, options);
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Downloads through fetch (so the Authorization header is sent) and saves the blob. */
export async function downloadFile(fileId: string, fallbackName: string): Promise<void> {
  await saveFrom(`/api/files/${encodeURIComponent(fileId)}/download`, fallbackName);
}

/** Fetches a file's contents for the in-app viewer (works with view-only access; nothing is saved). */
export async function fetchPreview(fileId: string, signal?: AbortSignal): Promise<Blob> {
  const res = await rawFetch(`/api/files/${encodeURIComponent(fileId)}/preview`, { signal });
  if (!res.ok) throw await toApiError(res);
  return res.blob();
}

/** Fetches an authenticated resource and saves it with the server's file name. */
export async function saveFrom(
  path: string,
  fallbackName: string,
  query?: RequestOptions['query'],
): Promise<void> {
  const res = await rawFetch(path, { query });
  if (!res.ok) throw await toApiError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filenameFromDisposition(res.headers.get('Content-Disposition')) ?? fallbackName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* fall through to the plain filename */
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header);
  return plain?.[1] ?? null;
}

export interface UploadHandle<T> {
  promise: Promise<T>;
  abort: () => void;
}

/**
 * Multipart upload with byte progress (fetch cannot report upload progress, XHR can).
 * `onUploaded` fires when every byte has reached the server, i.e. while it validates and encrypts.
 */
export function uploadFile<T>(
  file: File,
  handlers: { onProgress?: (fraction: number) => void; onUploaded?: () => void },
): UploadHandle<T> {
  let xhr: XMLHttpRequest | null = null;
  const attempt = (token: string | null) =>
    new Promise<{ status: number; body: string; retryAfter: string | null }>((resolve, reject) => {
      const req = new XMLHttpRequest();
      xhr = req;
      req.open('POST', '/api/files');
      if (token) req.setRequestHeader('Authorization', `Bearer ${token}`);
      req.upload.onprogress = (e) => {
        if (e.lengthComputable) handlers.onProgress?.(e.loaded / e.total);
      };
      req.upload.onload = () => handlers.onUploaded?.();
      req.onload = () =>
        resolve({
          status: req.status,
          body: req.responseText,
          retryAfter: req.getResponseHeader('Retry-After'),
        });
      req.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE));
      req.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      const form = new FormData();
      form.append('file', file, file.name);
      req.send(form);
    });

  const promise = (async () => {
    let result = await attempt(accessToken);
    if (result.status === 401) {
      const fresh = await refreshAccessToken();
      if (!fresh) {
        tokenStore.set(null);
        onSessionEnded?.();
      } else {
        handlers.onProgress?.(0);
        result = await attempt(fresh);
      }
    }
    if (result.status >= 200 && result.status < 300) return JSON.parse(result.body) as T;
    const res = new Response(result.body || '{}', {
      status: result.status,
      headers: result.retryAfter ? { 'Retry-After': result.retryAfter } : {},
    });
    throw await toApiError(res);
  })();

  return { promise, abort: () => (xhr as XMLHttpRequest | null)?.abort() };
}
