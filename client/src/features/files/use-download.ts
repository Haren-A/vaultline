import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, downloadFile } from '@/api/client';
import { qk } from '@/api/hooks';

export function useDownload() {
  const [pending, setPending] = useState<string | null>(null);
  const qc = useQueryClient();
  const download = async (id: string, name: string) => {
    setPending(id);
    try {
      await downloadFile(id, name);
      toast.success(`Downloaded ${name}`, {
        description: 'Integrity verified before the first byte was sent.',
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INTEGRITY_FAILURE') {
        toast.error('Integrity check failed', { description: err.message, duration: 10_000 });
      } else if (err instanceof ApiError && err.status === 404) {
        toast.error('You no longer have access to this file', {
          description: 'The owner may have removed your access or deleted it.',
        });
        void qc.invalidateQueries({ queryKey: qk.shared });
      } else {
        toast.error('Download failed', {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    } finally {
      setPending(null);
      void qc.invalidateQueries({ queryKey: qk.file(id) });
      void qc.invalidateQueries({ queryKey: qk.fileActivity(id) });
    }
  };
  return { download, pending };
}
