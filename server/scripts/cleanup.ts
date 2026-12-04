/* npm run storage:cleanup — removes partial uploads and ciphertext files without a database record. */
import { FileModel } from '../src/models/File';
import { cleanupOrphans } from '../src/utils/storage';
import { c, fail, out, withContext } from './lib';

async function main() {
  await withContext(async (ctx) => {
    const result = await cleanupOrphans(ctx.storage, async (names) => {
      const known = await FileModel.find({ storedName: { $in: names } })
        .select('+storedName')
        .lean();
      return new Set(known.map((f) => f.storedName));
    });
    out(
      `${c.green('✔')} Removed ${result.tmpRemoved} partial upload(s) and ${result.orphansRemoved} orphaned file(s).`,
    );
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
