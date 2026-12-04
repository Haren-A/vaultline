import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { rawFetch } from '@/api/client';
import { qk } from '@/api/hooks';
import type { AppNotification } from '@/api/types';

export interface SseEvent {
  event: string;
  data: string;
}

/** Incremental Server-Sent Events parser (fetch streams arrive in arbitrary chunks). */
export function createSseParser(onEvent: (e: SseEvent) => void) {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk.replace(/\r\n/g, '\n');
    let index: number;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) onEvent({ event, data: data.join('\n') });
    }
  };
}

const TOAST_TITLE: Record<AppNotification['type'], string> = {
  SHARE_RECEIVED: 'New file shared with you',
  PERMISSION_CHANGED: 'Your access changed',
  ACCESS_REVOKED: 'Access removed',
  SHARE_EXPIRING: 'Access expiring soon',
  FILE_DOWNLOADED: 'File downloaded',
  SECURITY_ALERT: 'Security alert',
};

/**
 * Keeps one authenticated SSE connection open while signed in. EventSource cannot send an
 * Authorization header, so this reads the stream with fetch and parses it. Reconnects with backoff.
 */
export function useNotificationStream(options: {
  enabled: boolean;
  onOpenFile: (fileId: string, type: AppNotification['type']) => void;
  onSignedOut: () => void;
}) {
  const qc = useQueryClient();
  const handlers = useRef(options);
  handlers.current = options;

  useEffect(() => {
    if (!options.enabled) return;
    const controller = new AbortController();
    let attempt = 0;
    let stopped = false;

    const handle = (e: SseEvent) => {
      if (e.event === 'ready') {
        attempt = 0;
        return;
      }
      if (e.event === 'signed-out') {
        stopped = true;
        controller.abort();
        handlers.current.onSignedOut();
        return;
      }
      if (e.event !== 'notification') return;
      let n: AppNotification;
      try {
        n = JSON.parse(e.data) as AppNotification;
      } catch {
        return;
      }
      void qc.invalidateQueries({ queryKey: qk.notifications });
      void qc.invalidateQueries({ queryKey: qk.stats });
      if (
        ['SHARE_RECEIVED', 'PERMISSION_CHANGED', 'ACCESS_REVOKED', 'SHARE_EXPIRING'].includes(
          n.type,
        )
      ) {
        void qc.invalidateQueries({ queryKey: qk.shared });
      }
      if (n.file) void qc.invalidateQueries({ queryKey: qk.file(n.file) });
      if (n.type === 'FILE_DOWNLOADED' || n.type === 'SECURITY_ALERT') {
        void qc.invalidateQueries({ queryKey: ['audit'] });
        if (n.file) void qc.invalidateQueries({ queryKey: qk.fileActivity(n.file) });
      }
      const action =
        n.file && n.type !== 'ACCESS_REVOKED'
          ? { label: 'Open', onClick: () => handlers.current.onOpenFile(n.file!, n.type) }
          : undefined;
      if (n.type === 'SECURITY_ALERT') {
        toast.error(TOAST_TITLE[n.type], { description: n.message, action, duration: 10_000 });
      } else {
        toast.message(TOAST_TITLE[n.type], { description: n.message, action });
      }
    };

    const connect = async () => {
      while (!stopped) {
        try {
          const res = await rawFetch('/api/notifications/stream', { signal: controller.signal });
          if (res.status === 401) return; // the auth provider handles the ended session
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          const feed = createSseParser(handle);
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            feed(value);
          }
        } catch (err) {
          if ((err as Error).name === 'AbortError') return;
        }
        if (stopped) return;
        // Missed events while disconnected are picked up by refetching the list.
        void qc.invalidateQueries({ queryKey: qk.notifications });
        attempt += 1;
        const delay =
          Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5)) * (0.75 + Math.random() * 0.5);
        await new Promise((r) => setTimeout(r, delay));
      }
    };
    void connect();
    return () => {
      stopped = true;
      controller.abort();
    };
  }, [options.enabled, qc]);
}
