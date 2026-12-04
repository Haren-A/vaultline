import {
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType2,
  Presentation,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type FileKind = 'pdf' | 'image' | 'text' | 'word' | 'sheet' | 'slides' | 'zip' | 'other';

export function fileKind(mimeType: string): FileKind {
  if (mimeType === 'application/pdf') return 'pdf';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'text/plain') return 'text';
  if (mimeType.includes('wordprocessingml')) return 'word';
  if (mimeType.includes('spreadsheetml')) return 'sheet';
  if (mimeType.includes('presentationml')) return 'slides';
  if (mimeType === 'application/zip') return 'zip';
  return 'other';
}

export const KIND_META: Record<FileKind, { icon: LucideIcon; label: string; tint: string }> = {
  pdf: { icon: FileType2, label: 'PDF', tint: 'bg-danger-soft text-danger-text' },
  image: { icon: FileImage, label: 'Image', tint: 'bg-info-soft text-info-text' },
  text: { icon: FileText, label: 'Text', tint: 'bg-subtle text-muted-foreground' },
  word: { icon: FileText, label: 'Word', tint: 'bg-primary-soft text-primary-emphasis' },
  sheet: { icon: FileSpreadsheet, label: 'Excel', tint: 'bg-success-soft text-success-text' },
  slides: { icon: Presentation, label: 'PowerPoint', tint: 'bg-warning-soft text-warning-text' },
  zip: { icon: FileArchive, label: 'ZIP', tint: 'bg-subtle text-muted-foreground' },
  other: { icon: File, label: 'File', tint: 'bg-subtle text-muted-foreground' },
};

export const ACCEPTED_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.txt',
  '.docx',
  '.xlsx',
  '.pptx',
  '.zip',
];
export const UPLOAD_HELP =
  'Upload a PDF, image (PNG or JPEG), text, Word, Excel, PowerPoint or ZIP file.';

/** Kinds the in-app viewer can show (the server's preview endpoint accepts the same types). */
export function canPreview(mimeType: string): boolean {
  const kind = fileKind(mimeType);
  return kind === 'pdf' || kind === 'image' || kind === 'text';
}
