import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { CryptoTrace } from '../models/CryptoTrace';
import type { TraceKind } from '../models/CryptoTrace';
import { requestIdOf } from '../utils/requestId';

type Id = string | Types.ObjectId;

export interface TraceStep {
  label: string;
  value: string;
  note?: string;
}

export interface TraceEntry {
  kind: TraceKind;
  title: string;
  actor?: { id: Id; email: string } | null;
  file?: { id: Id; name: string; owner: Id } | null;
  steps: TraceStep[];
  durationMs?: number;
}

/**
 * A key fingerprint: the first 8 bytes of SHA-256(key), as hex. It identifies a key (two equal
 * fingerprints mean the same key) but reveals nothing that helps recover it.
 */
export function fingerprint(key: Buffer): string {
  return createHash('sha256')
    .update(key)
    .digest('hex')
    .slice(0, 16)
    .replace(/(.{4})(?!$)/g, '$1 ');
}

/** Hex with spaces every 2 bytes; long values are cut with an ellipsis. */
export function hex(buf: Buffer, maxBytes = 32): string {
  const shown = buf
    .subarray(0, maxBytes)
    .toString('hex')
    .replace(/(.{4})(?!$)/g, '$1 ');
  return buf.length > maxBytes ? `${shown} … (${buf.length} bytes)` : shown;
}

/** Parses "$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>" into public parameters (no hash). */
export function argonParams(encoded: string): { params: string; salt: string } {
  const parts = encoded.split('$');
  return {
    params: `${parts[1] ?? '?'} ${parts[2] ?? ''} ${parts[3] ?? ''}`.trim(),
    salt: parts[4] ?? '?',
  };
}

/** Writes one trace entry. Never throws into the request. */
export async function recordTrace(entry: TraceEntry, req?: Request): Promise<void> {
  try {
    await CryptoTrace.create({
      kind: entry.kind,
      title: entry.title,
      actor: entry.actor?.id ?? null,
      actorEmail: entry.actor?.email ?? null,
      file: entry.file?.id ?? null,
      fileName: entry.file?.name ?? null,
      fileOwner: entry.file?.owner ?? null,
      steps: entry.steps,
      durationMs: entry.durationMs ?? null,
      requestId: req ? requestIdOf(req) : null,
    });
  } catch (err) {
    req?.log?.error({ err, kind: entry.kind }, 'failed to write crypto trace');
  }
}

export const ms = (start: bigint) => Number((process.hrtime.bigint() - start) / 1000n) / 1000;
