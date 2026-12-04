/*
 * npm run demo:tamper [fileId] — flips one byte in the middle of a stored .enc file so the
 * integrity failure can be shown live. Running it again on the same file flips the byte back.
 */
import { open } from 'node:fs/promises';
import { FileModel } from '../src/models/File';
import { CRYPTO_SELECT, storagePathOf } from '../src/services/files';
import { c, fail, isObjectId, out, withContext } from './lib';

async function main() {
  const arg = process.argv.slice(2).find((a) => !a.startsWith('-'));
  if (arg && !isObjectId(arg)) fail('Usage: npm run demo:tamper [fileId]');
  await withContext(async (ctx) => {
    const file = await (
      arg ? FileModel.findById(arg) : FileModel.findOne().sort({ createdAt: -1 })
    ).select(CRYPTO_SELECT);
    if (!file) fail(arg ? `No file with id ${arg}` : 'No files yet. Run npm run demo:reset first.');
    const f = file!;
    const p = storagePathOf(ctx, f);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- resolved via safeStoragePath
    const handle = await open(p, 'r+');
    try {
      const { size } = await handle.stat();
      const offset = Math.floor(size / 2);
      const byte = Buffer.alloc(1);
      await handle.read(byte, 0, 1, offset);
      const before = byte[0]!;
      byte[0] = before ^ 0x01;
      await handle.write(byte, 0, 1, offset);
      out(`${c.yellow('⚠')} Flipped 1 bit of ${c.bold(f.originalName)} (${String(f._id)})`);
      out(`  ${p}`);
      out(
        `  offset ${offset}: 0x${before.toString(16).padStart(2, '0')} → 0x${byte[0].toString(16).padStart(2, '0')}`,
      );
      out();
      out(
        `Now download it in the app (expect an integrity error), or run the admin integrity scan.`,
      );
      out(c.dim(`Run the same command again to flip the byte back.`));
    } finally {
      await handle.close();
    }
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
