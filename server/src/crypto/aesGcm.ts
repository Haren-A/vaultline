import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { CRYPTO } from '../config/constants';

/** Thrown when GCM authentication fails: wrong key, wrong AAD, or modified IV/ciphertext/tag. */
export class IntegrityError extends Error {
  constructor(message = 'Authentication tag verification failed') {
    super(message);
    this.name = 'IntegrityError';
  }
}

export interface Sealed {
  ciphertext: Buffer;
  iv: Buffer;
  tag: Buffer;
}

function assertKey(key: Buffer): void {
  if (key.length !== CRYPTO.keyBytes) throw new Error('AES-256-GCM key must be 32 bytes');
}

/** AES-256-GCM with a fresh random 12-byte IV per call. */
export function seal(
  plaintext: Buffer,
  key: Buffer,
  aad: Buffer,
  iv: Buffer = randomBytes(CRYPTO.ivBytes),
): Sealed {
  assertKey(key);
  if (iv.length !== CRYPTO.ivBytes) throw new Error('IV must be 12 bytes');
  const cipher = createCipheriv(CRYPTO.algorithm, key, iv, { authTagLength: CRYPTO.tagBytes });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

/** Decrypts and verifies; returns plaintext only if the tag is valid. */
export function open(sealed: Sealed, key: Buffer, aad: Buffer): Buffer {
  assertKey(key);
  if (sealed.iv.length !== CRYPTO.ivBytes || sealed.tag.length !== CRYPTO.tagBytes) {
    throw new IntegrityError('Malformed IV or tag');
  }
  const decipher = createDecipheriv(CRYPTO.algorithm, key, sealed.iv, {
    authTagLength: CRYPTO.tagBytes,
  });
  decipher.setAAD(aad);
  decipher.setAuthTag(sealed.tag);
  try {
    return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
  } catch {
    throw new IntegrityError();
  }
}
