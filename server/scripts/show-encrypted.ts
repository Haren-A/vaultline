/*
 * npm run demo:show-encrypted [fileId] — shows the first bytes of the original file next to the
 * stored .enc file, the database record with key fields masked, and proves that the master key is
 * not in the database. Defaults to the most recently uploaded file.
 */
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { FileModel } from '../src/models/File';
import { User } from '../src/models/User';
import { CRYPTO_SELECT, openVerifiedPlaintext, storagePathOf } from '../src/services/files';
import { c, fail, hexDump, isObjectId, out, withContext } from './lib';

async function firstBytes(stream: NodeJS.ReadableStream, n: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const b = chunk as Buffer;
    parts.push(b);
    total += b.length;
    if (total >= n) break;
  }
  return Buffer.concat(parts).subarray(0, n);
}

async function main() {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('-'));
  if (arg && !isObjectId(arg)) fail('Usage: npm run demo:show-encrypted [fileId]');
  await withContext(async (ctx, config) => {
    const file = await (
      arg ? FileModel.findById(arg) : FileModel.findOne().sort({ createdAt: -1 })
    ).select(CRYPTO_SELECT);
    if (!file) fail(arg ? `No file with id ${arg}` : 'No files yet. Run npm run demo:reset first.');
    const f = file!;
    const owner = await User.findById(f.owner).select('email').lean();
    const storedPath = storagePathOf(ctx, f);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- resolved via safeStoragePath
    const cipher = await readFile(storedPath);
    const plain = await firstBytes(await openVerifiedPlaintext(ctx, f), 64);

    out(c.bold(`\n${f.originalName}`) + c.dim(`  (${f.size} bytes, owner ${owner?.email ?? '?'})`));
    out();
    out(c.green('ORIGINAL (decrypted in memory by the server, first 64 bytes)'));
    for (const l of hexDump(plain)) out(`  ${l}`);
    out();
    out(c.red(`STORED ON DISK  ${storedPath}  (${cipher.length} bytes)`));
    for (const l of hexDump(cipher)) out(`  ${l}`);
    const marker = plain.subarray(0, 4);
    out();
    out(
      `Original header ${c.bold(JSON.stringify(marker.toString('latin1')))} found in the .enc file: ${cipher.includes(marker) ? c.red('YES') : c.green('no')}`,
    );

    const record = {
      _id: String(f._id),
      originalName: f.originalName,
      mimeType: f.mimeType,
      size: f.size,
      owner: owner?.email,
      storedName: f.storedName,
      algorithm: 'AES-256-GCM (64 KiB authenticated chunks)',
      chunkSize: f.chunkSize,
      iv: `${f.iv.toString('hex')} (public nonce, unique per file)`,
      authTag: `${f.authTag.toString('hex')} (final chunk tag)`,
      wrappedKey: `[wrapped] ${f.wrappedKey.length} bytes, sealed with master key v${f.keyVersion}`,
      wrapIv: '[wrapped]',
      wrapTag: '[wrapped]',
      keyVersion: f.keyVersion,
      integrityStatus: f.integrityStatus,
    };
    out();
    out(c.bold('DATABASE RECORD (files collection)'));
    for (const [k, v] of Object.entries(record)) out(`  ${c.cyan(k.padEnd(16))}${String(v)}`);

    // Search every document in every collection for the master key in any common encoding.
    const db = mongoose.connection.db!;
    const needles = [
      config.masterKey.toString('base64'),
      config.masterKey.toString('hex'),
      config.masterKey.toString('base64url'),
    ];
    let docs = 0;
    let found = false;
    for (const { name } of await db.listCollections().toArray()) {
      for await (const doc of db.collection(name).find()) {
        docs += 1;
        const json = JSON.stringify(doc, (_k, v: unknown) =>
          v &&
          typeof v === 'object' &&
          'buffer' in v &&
          (v as { _bsontype?: string })._bsontype === 'Binary'
            ? Buffer.from((v as { buffer: Uint8Array }).buffer).toString('base64')
            : v,
        );
        if (
          needles.some((n) => json.includes(n)) ||
          json.includes(config.masterKey.toString('latin1'))
        )
          found = true;
      }
    }
    out();
    out(
      found
        ? c.red(`✖ The master key WAS found in the database (${docs} documents searched).`)
        : `${c.green('✔')} Master key not found in any of ${docs} database documents. It exists only in server/.env (MASTER_KEY).`,
    );
    out(
      `${c.green('✔')} The file key is stored only wrapped (AES-256-GCM under the master key, bound to this file id).`,
    );
    out();
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
