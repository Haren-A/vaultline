import type * as FileTypeModule from 'file-type';
import { ALLOWED_FILE_TYPES } from '../config/constants';
import { extensionOf } from './filename';

type AllowedKey = keyof typeof ALLOWED_FILE_TYPES;

export type DetectionResult =
  | { ok: true; mime: string; kind: AllowedKey }
  | {
      ok: false;
      reason: 'EXTENSION_NOT_ALLOWED' | 'CONTENT_NOT_ALLOWED' | 'MISMATCH';
      detected: string | null;
    };

/* file-type is ESM-only; Node >= 20.19 loads it through require(esm). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { fileTypeFromBuffer } = require('file-type') as typeof FileTypeModule;

const KINDS = Object.entries(ALLOWED_FILE_TYPES) as [
  AllowedKey,
  { mime: string; extensions: readonly string[] },
][];

function kindForExtension(ext: string): { kind: AllowedKey; mime: string } | undefined {
  const entry = KINDS.find(([, v]) => v.extensions.includes(ext));
  return entry ? { kind: entry[0], mime: entry[1].mime } : undefined;
}

/** Plain text: valid UTF-8 and no control characters other than tab, LF, CR and form feed. */
export function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, 64 * 1024);
  // eslint-disable-next-line no-control-regex -- detecting binary content
  if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(sample.toString('latin1'))) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

/**
 * Decides from the bytes, not the client's Content-Type. The extension must be on the allowlist
 * and must match the type detected from magic bytes; .txt has no magic bytes, so it must be text.
 */
export async function detectAllowedType(
  originalName: string,
  buf: Buffer,
): Promise<DetectionResult> {
  const claimed = kindForExtension(extensionOf(originalName));
  if (!claimed) return { ok: false, reason: 'EXTENSION_NOT_ALLOWED', detected: null };

  const detected = await fileTypeFromBuffer(buf);
  if (claimed.kind === 'txt') {
    if (!detected && looksLikeText(buf))
      return { ok: true, mime: claimed.mime, kind: claimed.kind };
    return { ok: false, reason: 'MISMATCH', detected: detected?.ext ?? 'binary' };
  }
  if (!detected) return { ok: false, reason: 'CONTENT_NOT_ALLOWED', detected: null };
  const actual = kindForExtension(detected.ext);
  if (!actual) return { ok: false, reason: 'CONTENT_NOT_ALLOWED', detected: detected.ext };
  if (actual.kind !== claimed.kind)
    return { ok: false, reason: 'MISMATCH', detected: detected.ext };
  return { ok: true, mime: claimed.mime, kind: claimed.kind };
}
