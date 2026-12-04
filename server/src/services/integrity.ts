import type { AppContext } from '../context';
import { FileModel } from '../models/File';
import { User } from '../models/User';
import { recordAudit } from './audit';
import { notify } from './notifications';
import { CRYPTO_SELECT, verifyStoredFile } from './files';

export interface ScanFailure {
  id: string;
  name: string;
  ownerEmail: string;
  reason: 'TAG_MISMATCH' | 'MISSING' | 'KEY_UNAVAILABLE';
}

export interface ScanProgress {
  done: number;
  total: number;
}

/**
 * Re-verifies the GCM tags of every stored file, one at a time (constant memory). Failures are
 * marked, audited as INTEGRITY_FAILURE and reported to the owner.
 */
export async function runIntegrityScan(
  ctx: AppContext,
  actor: { id: string; email: string },
  onProgress: (p: ScanProgress) => void = () => undefined,
): Promise<{ scanned: number; ok: number; failed: ScanFailure[]; durationMs: number }> {
  const started = Date.now();
  const total = await FileModel.countDocuments();
  const failed: ScanFailure[] = [];
  let done = 0;
  onProgress({ done, total });

  for await (const file of FileModel.find().select(CRYPTO_SELECT).sort({ createdAt: 1 }).cursor()) {
    let reason: ScanFailure['reason'] | null = null;
    try {
      await verifyStoredFile(ctx, file);
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      reason =
        e.code === 'ENOENT'
          ? 'MISSING'
          : e.name === 'UnknownKeyVersionError'
            ? 'KEY_UNAVAILABLE'
            : 'TAG_MISMATCH';
    }
    const now = new Date();
    await FileModel.updateOne(
      { _id: file._id },
      { $set: { integrityStatus: reason ? 'FAILED' : 'OK', lastIntegrityCheckAt: now } },
    );
    if (reason) {
      const owner = await User.findById(file.owner).select('email').lean();
      failed.push({
        id: String(file._id),
        name: file.originalName,
        ownerEmail: owner?.email ?? '',
        reason,
      });
      await recordAudit({
        action: 'INTEGRITY_FAILURE',
        result: 'DENIED',
        actor,
        file: { id: file._id, name: file.originalName, owner: file.owner },
        meta: { source: 'integrity-scan', reason },
      });
      await notify(ctx.hub, {
        recipient: file.owner,
        type: 'SECURITY_ALERT',
        file: file._id,
        message: `Integrity scan: ${file.originalName} failed verification (${reason === 'MISSING' ? 'file missing' : 'contents modified'}).`,
      });
    }
    done += 1;
    onProgress({ done, total });
  }
  return { scanned: done, ok: done - failed.length, failed, durationMs: Date.now() - started };
}
