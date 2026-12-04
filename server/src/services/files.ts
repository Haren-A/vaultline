import { randomUUID } from 'node:crypto';
import { rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Types } from 'mongoose';
import type { AppContext } from '../context';
import { CRYPTO } from '../config/constants';
import { FileModel } from '../models/File';
import type { FileDocument } from '../models/File';
import { Permission } from '../models/Permission';
import { User } from '../models/User';
import { generateDek, unwrapForFile, wrapKey } from '../crypto/envelope';
import {
  chunkAad,
  chunkCount,
  chunkNonce,
  decryptChunks,
  encryptToFile,
  newBaseIv,
  verifyFile,
} from '../crypto/fileCipher';
import { safeStoragePath } from '../utils/storage';
import { sha256Hex } from '../utils/tokens';
import { fingerprint, hex, ms } from './cryptoTrace';
import type { TraceStep } from './cryptoTrace';

/** Fields needed to decrypt; selected explicitly because they are select:false. */
export const CRYPTO_SELECT = '+storedName +iv +authTag +wrappedKey +wrapIv +wrapTag +sha256';

export class QuotaExceededError extends Error {
  constructor() {
    super('Storage quota exceeded');
    this.name = 'QuotaExceededError';
  }
}

/** Atomically reserves quota; returns false if the upload would exceed it. */
async function reserveQuota(userId: string, bytes: number, quota: number): Promise<boolean> {
  const res = await User.updateOne(
    { _id: userId, storageUsed: { $lte: quota - bytes } },
    { $inc: { storageUsed: bytes } },
  );
  return res.modifiedCount === 1;
}

async function releaseQuota(userId: string | Types.ObjectId, bytes: number): Promise<void> {
  await User.updateOne({ _id: userId }, { $inc: { storageUsed: -bytes } });
}

export interface StoreInput {
  ownerId: string;
  originalName: string;
  mimeType: string;
  plaintext: Buffer;
}

/**
 * Atomic encrypted upload: encrypt into STORAGE_DIR/tmp, create the DB record, then rename the
 * ciphertext into place. Any failure removes both the file and the record and releases quota.
 */
export async function storeEncryptedFile(
  ctx: AppContext,
  input: StoreInput,
  onTrace?: (steps: TraceStep[], durationMs: number) => void,
): Promise<FileDocument> {
  const started = process.hrtime.bigint();
  const size = input.plaintext.length;
  if (!(await reserveQuota(input.ownerId, size, ctx.config.userQuotaBytes)))
    throw new QuotaExceededError();

  const fileId = new Types.ObjectId();
  const storedName = `${randomUUID()}.enc`;
  const tmpPath = path.join(ctx.storage.tmp, `${randomUUID()}.part`);
  const finalPath = safeStoragePath(ctx.storage.root, storedName);
  const dek = generateDek();
  const baseIv = newBaseIv();
  const kekVersion = ctx.keyRing.currentVersion;
  const kek = ctx.keyRing.get(kekVersion);
  if (!kek) throw new Error('Current master key is not configured');

  let recordCreated = false;
  let moved = false;
  try {
    const { encryptedSize, finalTag, firstTag, head } = await encryptToFile(
      input.plaintext,
      tmpPath,
      {
        dek,
        baseIv,
        fileId: String(fileId),
        chunkSize: CRYPTO.chunkBytes,
      },
    );
    const wrapped = wrapKey(dek, kek, String(fileId));
    const doc = await FileModel.create({
      _id: fileId,
      owner: input.ownerId,
      originalName: input.originalName,
      storedName,
      mimeType: input.mimeType,
      size,
      encryptedSize,
      sha256: sha256Hex(input.plaintext),
      iv: baseIv,
      authTag: finalTag,
      ...wrapped,
      keyVersion: kekVersion,
      chunkSize: CRYPTO.chunkBytes,
      integrityStatus: 'OK',
      lastIntegrityCheckAt: new Date(),
    });
    recordCreated = true;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- both paths are server-generated
    await rename(tmpPath, finalPath);
    moved = true;
    if (onTrace) {
      const id = String(fileId);
      const n = chunkCount(size, CRYPTO.chunkBytes);
      const magic = input.plaintext.subarray(0, 4);
      onTrace(
        [
          {
            label: '1. Data key (DEK) generated',
            value: `256-bit random key from the OS CSPRNG (crypto.randomBytes(32)). Fingerprint ${fingerprint(dek)}`,
            note: 'New key for this file only. The fingerprint is SHA-256(key), first 8 bytes: it identifies the key without revealing it.',
          },
          {
            label: '2. Base IV (nonce)',
            value: hex(baseIv),
            note: '96 bits, random. IVs are public by design; they only must never repeat under one key.',
          },
          {
            label: '3. Chunking',
            value: `${size.toLocaleString('en')} bytes → ${n} chunk${n === 1 ? '' : 's'} of up to ${CRYPTO.chunkBytes / 1024} KiB, AES-256-GCM each`,
          },
          {
            label: '4. Chunk 0',
            value: `nonce ${hex(chunkNonce(baseIv, 0))} · AAD "${chunkAad(id, 0, n === 1).toString()}" · tag ${hex(firstTag)}`,
            note: 'The AAD binds file id, chunk number and "last chunk" flag, so chunks can’t be reordered, cut off or moved to another file.',
          },
          ...(n > 1
            ? [
                {
                  label: `   Chunk ${n - 1} (last)`,
                  value: `nonce ${hex(chunkNonce(baseIv, n - 1))} · AAD "${chunkAad(id, n - 1, true).toString()}" · tag ${hex(finalTag)}`,
                },
              ]
            : []),
          {
            label: '5. Plaintext → ciphertext',
            value: `first bytes ${hex(magic)} ("${magic.toString('latin1').replace(/[^\x20-\x7e]/g, '.')}") → ${hex(head, 16)}`,
            note: 'The file signature disappears: the stored file looks like random bytes.',
          },
          {
            label: '6. DEK wrapped with master key (KEK)',
            value: `KEK v${kekVersion} (fingerprint ${fingerprint(kek)}) · AES-256-GCM · IV ${hex(wrapped.wrapIv)} · tag ${hex(wrapped.wrapTag)}`,
            note: `AAD "dek:${id}" ties the wrapped key to this file record.`,
          },
          {
            label: '7. Stored',
            value: `wrapped DEK ${hex(wrapped.wrappedKey)} in MongoDB; ${encryptedSize.toLocaleString('en')} bytes of ciphertext on disk as ${storedName}`,
            note: 'The plain DEK is wiped from memory (zero-filled) right after this step.',
          },
        ],
        ms(started),
      );
    }
    return doc;
  } catch (err) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- server-generated path
    await unlink(tmpPath).catch(() => undefined);
    if (moved) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- server-generated path
      await unlink(finalPath).catch(() => undefined);
    }
    if (recordCreated) await FileModel.deleteOne({ _id: fileId }).catch(() => undefined);
    await releaseQuota(input.ownerId, size);
    throw err;
  } finally {
    dek.fill(0);
  }
}

type CryptoFile = FileDocument;

function chunkParams(ctx: AppContext, file: CryptoFile) {
  const dek = unwrapForFile(
    {
      id: String(file._id),
      keyVersion: file.keyVersion,
      wrappedKey: file.wrappedKey,
      wrapIv: file.wrapIv,
      wrapTag: file.wrapTag,
    },
    ctx.keyRing,
  );
  return {
    dek,
    baseIv: file.iv,
    fileId: String(file._id),
    size: file.size,
    chunkSize: file.chunkSize,
    finalTag: file.authTag,
  };
}

export function storagePathOf(ctx: AppContext, file: CryptoFile): string {
  return safeStoragePath(ctx.storage.root, file.storedName);
}

/** Full authentication pass over a stored file. Throws IntegrityError (or ENOENT) on failure. */
export async function verifyStoredFile(ctx: AppContext, file: CryptoFile): Promise<void> {
  const params = chunkParams(ctx, file);
  try {
    await verifyFile(storagePathOf(ctx, file), params);
  } finally {
    params.dek.fill(0);
  }
}

/**
 * Verifies every chunk first, then returns a stream of verified plaintext. No plaintext byte
 * exists outside this process until the whole file has authenticated.
 */
export async function openVerifiedPlaintext(
  ctx: AppContext,
  file: CryptoFile,
  onTrace?: (steps: TraceStep[], durationMs: number) => void,
): Promise<Readable> {
  const started = process.hrtime.bigint();
  await verifyStoredFile(ctx, file);
  const params = chunkParams(ctx, file);
  if (onTrace) {
    const n = chunkCount(file.size, file.chunkSize);
    const kek = ctx.keyRing.get(file.keyVersion);
    onTrace(
      [
        {
          label: '1. Access check passed',
          value: 'The file was loaded by a query that already contains the permission condition',
        },
        {
          label: '2. DEK unwrapped',
          value: `KEK v${file.keyVersion}${kek ? ` (fingerprint ${fingerprint(kek)})` : ''} opened the wrapped key → DEK fingerprint ${fingerprint(params.dek)}`,
          note: 'Same fingerprint as when the file was uploaded: the right key, and the wrap tag verified.',
        },
        {
          label: '3. Every chunk authenticated first',
          value: `${n}/${n} GCM tags valid · final tag ${hex(file.authTag)} matches the one recorded at upload`,
          note: 'No plaintext leaves the server until the whole file has verified.',
        },
        {
          label: '4. Streamed, then key wiped',
          value: `${file.size.toLocaleString('en')} bytes of verified plaintext sent; DEK zero-filled when the stream closes`,
        },
      ],
      ms(started),
    );
  }
  const source = decryptChunks(storagePathOf(ctx, file), params);
  const stream = Readable.from(source, { objectMode: false });
  const wipe = () => params.dek.fill(0);
  stream.once('close', wipe);
  stream.once('error', wipe);
  return stream;
}

/** Deletes the ciphertext, every permission and the record; audit entries are kept. */
export async function deleteStoredFile(ctx: AppContext, file: CryptoFile): Promise<void> {
  await Permission.deleteMany({ file: file._id });
  await FileModel.deleteOne({ _id: file._id });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- resolved via safeStoragePath
  await unlink(storagePathOf(ctx, file)).catch(() => undefined);
  await releaseQuota(file.owner, file.size);
}
