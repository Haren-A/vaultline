import { createContext, useContext } from 'react';

export type UploadStage = 'queued' | 'uploading' | 'encrypting' | 'secured' | 'error';

export interface UploadItem {
  id: string;
  file: File;
  stage: UploadStage;
  /** 0..1 while uploading bytes. */
  progress: number;
  error: string | null;
  fileId: string | null;
}

export interface UploadContextValue {
  items: UploadItem[];
  enqueue: (files: File[]) => void;
  openPicker: () => void;
  retry: (id: string) => void;
  dismiss: (id: string) => void;
  clearFinished: () => void;
}

export const UploadContext = createContext<UploadContextValue | null>(null);

export function useUploads(): UploadContextValue {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error('useUploads must be used inside <UploadProvider>');
  return ctx;
}
