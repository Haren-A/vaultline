import type { AppContext } from '../context';
import { SECURITY } from '../config/constants';
import { Permission } from '../models/Permission';
import { notify } from './notifications';

/** Sends one SHARE_EXPIRING notification per share in its last 24 hours. */
export async function notifyExpiringShares(ctx: AppContext, now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + SECURITY.shareExpiringWindowHours * 3600 * 1000);
  const due = await Permission.find({
    expiresAt: { $gt: now, $lte: horizon },
    expiryNotifiedAt: null,
  })
    .populate<{ file: { _id: unknown; originalName: string } | null }>('file', 'originalName')
    .lean();
  let sent = 0;
  for (const p of due) {
    // Claim first so two server instances never notify twice.
    const claimed = await Permission.updateOne(
      { _id: p._id, expiryNotifiedAt: null },
      { $set: { expiryNotifiedAt: now } },
    );
    if (claimed.modifiedCount !== 1 || !p.file) continue;
    const hours = Math.max(1, Math.round((p.expiresAt!.getTime() - now.getTime()) / 3600_000));
    await notify(ctx.hub, {
      recipient: p.grantee,
      type: 'SHARE_EXPIRING',
      file: p.file._id as string,
      actor: p.grantedBy,
      message: `Your access to ${p.file.originalName} expires in ${hours} hour${hours === 1 ? '' : 's'}`,
    });
    sent += 1;
  }
  return sent;
}

export function startExpiryJob(ctx: AppContext, intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    notifyExpiringShares(ctx).catch((err: unknown) =>
      ctx.logger.error({ err }, 'expiry job failed'),
    );
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
