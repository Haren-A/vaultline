import { open as openFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { CRYPTO } from '../config/constants';
import { IntegrityError, open, seal } from './aesGcm';

/*
 * Chunked AES-256-GCM file format (see SECURITY.md, "File encryption format").
 *
 *   file = chunk_0 || chunk_1 || ... || chunk_{n-1}
 *   chunk_i = ciphertext_i (<= chunkSize bytes) || tag_i (16 bytes)
 *   n = max(1, ceil(size / chunkSize))       (an empty file is one empty chunk)
 *   nonce_i = baseIv with its last 4 bytes XOR i (big-endian)   -> unique per chunk, per-file DEK
 *   aad_i   = "file:" fileId ":" i ":" (1 if last chunk else 0)  -> binds file id, order and end
 *
 * Every chunk is authenticated, chunks cannot be reordered, dropped, truncated, or moved to another
 * file. Downloads verify every chunk before the first plaintext byte is sent, then stream.
 */

export interface ChunkParams {
  dek: Buffer;
  baseIv: Buffer;
  fileId: string;
  size: number;
  chunkSize: number;
}

export function chunkCount(size: number, chunkSize: number): number {
  return Math.max(1, Math.ceil(size / chunkSize));
}

export function expectedEncryptedSize(size: number, chunkSize: number): number {
  return size + chunkCount(size, chunkSize) * CRYPTO.tagBytes;
}

export function chunkNonce(baseIv: Buffer, index: number): Buffer {
  const nonce = Buffer.from(baseIv);
  const counter = nonce.readUInt32BE(8) ^ index;
  nonce.writeUInt32BE(counter >>> 0, 8);
  return nonce;
}

export function chunkAad(fileId: string, index: number, final: boolean): Buffer {
  return Buffer.from(`file:${fileId}:${index}:${final ? 1 : 0}`, 'utf8');
}

export function newBaseIv(): Buffer {
  return randomBytes(CRYPTO.ivBytes);
}

/** Encrypts an in-memory plaintext into the chunked format and writes it to `destPath`. */
export async function encryptToFile(
  plaintext: Buffer,
  destPath: string,
  params: Omit<ChunkParams, 'size'>,
): Promise<{ encryptedSize: number; finalTag: Buffer; firstTag: Buffer; head: Buffer }> {
  const size = plaintext.length;
  const n = chunkCount(size, params.chunkSize);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- server-generated path inside STORAGE_DIR
  const handle = await openFile(destPath, 'wx', 0o600);
  let written = 0;
  let finalTag: Buffer = Buffer.alloc(0);
  let firstTag: Buffer = Buffer.alloc(0);
  let head: Buffer = Buffer.alloc(0);
  try {
    for (let i = 0; i < n; i += 1) {
      const slice = plaintext.subarray(
        i * params.chunkSize,
        Math.min(size, (i + 1) * params.chunkSize),
      );
      const final = i === n - 1;
      const sealed = seal(
        slice,
        params.dek,
        chunkAad(params.fileId, i, final),
        chunkNonce(params.baseIv, i),
      );
      const out = Buffer.concat([sealed.ciphertext, sealed.tag]);
      await handle.write(out, 0, out.length, written);
      written += out.length;
      if (i === 0) {
        firstTag = sealed.tag;
        head = Buffer.from(sealed.ciphertext.subarray(0, 16));
      }
      if (final) finalTag = sealed.tag;
    }
    await handle.sync();
  } finally {
    await handle.close();
  }
  return { encryptedSize: written, finalTag, firstTag, head };
}

async function readExactly(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buf, offset, length - offset, position + offset);
    // Defensive: only reachable if the file shrinks between the size check and this read.
    /* istanbul ignore next */
    if (bytesRead === 0) throw new IntegrityError('Ciphertext is truncated');
    offset += bytesRead;
  }
  return buf;
}

/**
 * Yields verified plaintext chunks. Throws IntegrityError on any modification, truncation,
 * extension, or a final tag that differs from the one recorded at upload time.
 */
export async function* decryptChunks(
  path: string,
  params: ChunkParams & { finalTag: Buffer },
): AsyncGenerator<Buffer> {
  const n = chunkCount(params.size, params.chunkSize);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- resolved via safeStoragePath
  const handle = await openFile(path, 'r');
  try {
    const { size: diskSize } = await handle.stat();
    if (diskSize !== expectedEncryptedSize(params.size, params.chunkSize)) {
      throw new IntegrityError('Ciphertext length does not match the recorded size');
    }
    let position = 0;
    for (let i = 0; i < n; i += 1) {
      const final = i === n - 1;
      const plainLen = final ? params.size - i * params.chunkSize : params.chunkSize;
      const block = await readExactly(handle, plainLen + CRYPTO.tagBytes, position);
      position += block.length;
      const tag = block.subarray(plainLen);
      if (final && !tag.equals(params.finalTag)) throw new IntegrityError('Final tag mismatch');
      yield open(
        { ciphertext: block.subarray(0, plainLen), iv: chunkNonce(params.baseIv, i), tag },
        params.dek,
        chunkAad(params.fileId, i, final),
      );
    }
  } finally {
    await handle.close();
  }
}

/** Runs the full authentication pass without keeping plaintext. */
export async function verifyFile(
  path: string,
  params: ChunkParams & { finalTag: Buffer },
): Promise<void> {
  for await (const chunk of decryptChunks(path, params)) chunk.fill(0);
}
