import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, uploadFile } from '@/api/client';
import { qk } from '@/api/hooks';
import type { FileItem } from '@/api/types';
import { ACCEPTED_EXTENSIONS } from '@/lib/file-kind';
import { UploadContext } from './upload-context';
import type { UploadContextValue, UploadItem } from './upload-context';
import { DropOverlay } from './drop-overlay';
import { UploadQueuePanel } from './upload-queue-panel';

const CONCURRENCY = 2;
let counter = 0;

export function UploadProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const running = useRef(new Set<string>());
  const qc = useQueryClient();

  const patch = useCallback((id: string, changes: Partial<UploadItem>) => {
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...changes } : i)));
  }, []);

  const start = useCallback(
    (item: UploadItem) => {
      running.current.add(item.id);
      patch(item.id, { stage: 'uploading', progress: 0, error: null });
      setAnnouncement(`Uploading ${item.file.name}`);
      const handle = uploadFile<{ file: FileItem }>(item.file, {
        onProgress: (fraction) => patch(item.id, { progress: fraction }),
        onUploaded: () => {
          patch(item.id, { stage: 'encrypting', progress: 1 });
          setAnnouncement(`Encrypting ${item.file.name}`);
        },
      });
      handle.promise
        .then(({ file }) => {
          patch(item.id, { stage: 'secured', fileId: file.id });
          setAnnouncement(`${item.file.name} is encrypted and stored`);
          void qc.invalidateQueries({ queryKey: qk.files() });
          void qc.invalidateQueries({ queryKey: qk.stats });
          void qc.invalidateQueries({ queryKey: ['audit'] });
        })
        .catch((err: unknown) => {
          const message =
            err instanceof ApiError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'Upload failed. Try again.';
          patch(item.id, { stage: 'error', error: message });
          setAnnouncement(`Upload of ${item.file.name} failed: ${message}`);
          if (err instanceof ApiError && (err.status === 415 || err.status === 413)) {
            toast.error(`Couldn’t upload ${item.file.name}`, { description: message });
          }
        })
        .finally(() => {
          running.current.delete(item.id);
          setItems((list) => [...list]); // wake the scheduler
        });
    },
    [patch, qc],
  );

  // Scheduler: keep up to CONCURRENCY uploads running.
  useEffect(() => {
    const free = CONCURRENCY - running.current.size;
    if (free <= 0) return;
    items
      .filter((i) => i.stage === 'queued' && !running.current.has(i.id))
      .slice(0, free)
      .forEach(start);
  }, [items, start]);

  const enqueue = useCallback((files: File[]) => {
    if (!files.length) return;
    setItems((list) => [
      ...list,
      ...files.map((file) => ({
        id: `u${(counter += 1)}`,
        file,
        stage: 'queued' as const,
        progress: 0,
        error: null,
        fileId: null,
      })),
    ]);
  }, []);

  const value = useMemo<UploadContextValue>(
    () => ({
      items,
      enqueue,
      openPicker: () => inputRef.current?.click(),
      retry: (id) => patch(id, { stage: 'queued', error: null, progress: 0 }),
      dismiss: (id) =>
        setItems((list) => list.filter((i) => i.id !== id || running.current.has(id))),
      clearFinished: () =>
        setItems((list) => list.filter((i) => i.stage !== 'secured' && i.stage !== 'error')),
    }),
    [items, enqueue, patch],
  );

  return (
    <UploadContext.Provider value={value}>
      {children}
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept={ACCEPTED_EXTENSIONS.join(',')}
        aria-hidden
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          enqueue(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <DropOverlay onDrop={enqueue} />
      <UploadQueuePanel />
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
    </UploadContext.Provider>
  );
}
