import { FileModel } from '../models/File';
import type { KeyRing } from './envelope';
import { unwrapKey, wrapKey } from './envelope';

export interface RotationReport {
  rewrapped: number;
  alreadyCurrent: number;
  failed: { id: string; reason: string }[];
}

/**
 * Re-wraps every file's data key under a new master key without touching file contents.
 * Each file is updated atomically and only if its keyVersion is unchanged, so the script is safe
 * to re-run after an interruption (files already on the new version are skipped).
 */
export async function rotateMasterKey(opts: {
  oldRing: KeyRing;
  newKey: Buffer;
  newVersion: number;
}): Promise<RotationReport> {
  const report: RotationReport = { rewrapped: 0, alreadyCurrent: 0, failed: [] };
  const cursor = FileModel.find().select('+wrappedKey +wrapIv +wrapTag keyVersion').cursor();
  for await (const file of cursor) {
    const id = String(file._id);
    if (file.keyVersion === opts.newVersion) {
      report.alreadyCurrent += 1;
      continue;
    }
    const oldKek = opts.oldRing.get(file.keyVersion);
    if (!oldKek) {
      report.failed.push({ id, reason: `no key for version ${file.keyVersion}` });
      continue;
    }
    let dek: Buffer | undefined;
    try {
      dek = unwrapKey(file, oldKek, id);
      const wrapped = wrapKey(dek, opts.newKey, id);
      const res = await FileModel.updateOne(
        { _id: file._id, keyVersion: file.keyVersion },
        { $set: { ...wrapped, keyVersion: opts.newVersion } },
      );
      if (res.modifiedCount === 1) report.rewrapped += 1;
    } catch (err) {
      report.failed.push({ id, reason: err instanceof Error ? err.name : 'unknown' });
    } finally {
      dek?.fill(0);
    }
  }
  return report;
}
