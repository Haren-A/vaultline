import { randomBytes } from 'node:crypto';
import { CRYPTO } from '../config/constants';
import { open, seal } from './aesGcm';

export interface WrappedKey {
  wrappedKey: Buffer;
  wrapIv: Buffer;
  wrapTag: Buffer;
}

/** Key-encryption keys by version. The current version wraps new keys. */
export interface KeyRing {
  currentVersion: number;
  get(version: number): Buffer | undefined;
}

export function createKeyRing(
  current: { version: number; key: Buffer },
  previous?: Buffer,
): KeyRing {
  const keys = new Map<number, Buffer>([[current.version, current.key]]);
  if (previous && current.version > 1) keys.set(current.version - 1, previous);
  return { currentVersion: current.version, get: (v) => keys.get(v) };
}

export class UnknownKeyVersionError extends Error {
  constructor(version: number) {
    super(`No master key configured for key version ${version}`);
    this.name = 'UnknownKeyVersionError';
  }
}

export function generateDek(): Buffer {
  return randomBytes(CRYPTO.keyBytes);
}

/** The file id is the AAD, so a wrapped key cannot be moved onto another file record. */
const wrapAad = (fileId: string) => Buffer.from(`dek:${fileId}`, 'utf8');

export function wrapKey(dek: Buffer, kek: Buffer, fileId: string): WrappedKey {
  const { ciphertext, iv, tag } = seal(dek, kek, wrapAad(fileId));
  return { wrappedKey: ciphertext, wrapIv: iv, wrapTag: tag };
}

export function unwrapKey(wrapped: WrappedKey, kek: Buffer, fileId: string): Buffer {
  return open(
    { ciphertext: wrapped.wrappedKey, iv: wrapped.wrapIv, tag: wrapped.wrapTag },
    kek,
    wrapAad(fileId),
  );
}

/** Unwraps a file's DEK with the KEK matching its keyVersion. Caller must wipe the result. */
export function unwrapForFile(
  file: WrappedKey & { keyVersion: number; id: string },
  ring: KeyRing,
): Buffer {
  const kek = ring.get(file.keyVersion);
  if (!kek) throw new UnknownKeyVersionError(file.keyVersion);
  return unwrapKey(file, kek, file.id);
}
