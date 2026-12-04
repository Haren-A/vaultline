import path from 'node:path';

const MAX_LENGTH = 255;

/**
 * Display-name sanitiser. Strips any path component (both separators), control and bidi-override
 * characters, and trims to 255 characters while keeping the extension. The result is only ever
 * stored and displayed; it never touches the filesystem.
 */
export function sanitizeFilename(input: string): string {
  const lastSegment = input.split(/[\\/]/).pop() ?? '';
  let name = lastSegment
    // eslint-disable-next-line no-control-regex -- intentionally removing control characters
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, '')
    .normalize('NFC')
    .trim();
  name = name.replace(/^\.+/, '').trim();
  if (!name) name = 'file';
  if (name.length > MAX_LENGTH) {
    const ext = path.extname(name).slice(0, 16);
    name = name.slice(0, MAX_LENGTH - ext.length) + ext;
  }
  return name;
}

/** Lowercased extension without the dot ("Report.PDF" -> "pdf"). */
export function extensionOf(name: string): string {
  return path.extname(name).slice(1).toLowerCase();
}

/** Content-Disposition header value with an ASCII fallback and an RFC 5987 UTF-8 filename. */
export function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
