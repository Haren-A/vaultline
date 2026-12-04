import { Router } from 'express';
import { Types } from 'mongoose';
import type { AppContext } from '../context';
import { AuditLog } from '../models/AuditLog';
import { FileModel } from '../models/File';
import { Permission } from '../models/Permission';
import { User } from '../models/User';
import { requireAuth } from '../middleware/auth';
import { serializeAudit } from './files';

const DAY = 24 * 3600 * 1000;
const SECURITY_ACTIONS = [
  'ACCESS_DENIED',
  'INTEGRITY_FAILURE',
  'LOGIN_FAILED',
  'ACCOUNT_LOCKED',
  'TOKEN_REUSE',
  'UPLOAD_REJECTED',
  'RATE_LIMITED',
];

function lastSevenDays(): string[] {
  const today = new Date();
  return Array.from({ length: 7 }, (_, i) =>
    new Date(today.getTime() - (6 - i) * DAY).toISOString().slice(0, 10),
  );
}

async function dailyCounts(
  model: typeof AuditLog | typeof FileModel | typeof Permission,
  match: Record<string, unknown>,
): Promise<number[]> {
  const days = lastSevenDays();
  const since = new Date(`${days[0]}T00:00:00.000Z`);
  const rows = await (model as typeof AuditLog).aggregate<{ _id: string; n: number }>([
    { $match: { ...match, createdAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        n: { $sum: 1 },
      },
    },
  ]);
  const map = new Map(rows.map((r) => [r._id, r.n]));
  return days.map((d) => map.get(d) ?? 0);
}

/** Dashboard figures, all computed from real records for the signed-in user. */
export function statsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/', async (req, res) => {
    const me = new Types.ObjectId(req.auth!.userId);
    const now = new Date();
    const active = { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] };
    const myFileIds = (await FileModel.find({ owner: me }).select('_id').lean()).map((f) => f._id);
    const scope = { $or: [{ actor: me }, { fileOwner: me }, { targetUser: me }] };
    const since7 = new Date(now.getTime() - 7 * DAY);

    const [
      user,
      fileCount,
      outgoing,
      incoming,
      securityEvents7d,
      recentActivity,
      recentlyShared,
      deniedRecent,
      uploadsSeries,
      sharesSeries,
      incomingSeries,
      securitySeries,
    ] = await Promise.all([
      User.findById(me).select('storageUsed').lean(),
      FileModel.countDocuments({ owner: me }),
      Permission.countDocuments({ file: { $in: myFileIds }, ...active }),
      Permission.countDocuments({ grantee: me, ...active }),
      AuditLog.countDocuments({
        ...scope,
        action: { $in: SECURITY_ACTIONS },
        createdAt: { $gte: since7 },
      }),
      // Routine sign-ins and sign-outs would crowd out file events here; the Activity page has them.
      AuditLog.find({ ...scope, action: { $nin: ['LOGIN_SUCCESS', 'LOGOUT'] } })
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
      Permission.find({ grantee: me, ...active })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate<{
          file: { _id: unknown; originalName: string; mimeType: string; size: number } | null;
        }>('file', 'originalName mimeType size')
        .populate<{ grantedBy: { _id: unknown; email: string } | null }>('grantedBy', 'email')
        .lean(),
      AuditLog.find({ fileOwner: me, result: 'DENIED', actor: { $ne: me } })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      dailyCounts(FileModel, { owner: me }),
      dailyCounts(Permission, { file: { $in: myFileIds } }),
      dailyCounts(Permission, { grantee: me }),
      dailyCounts(AuditLog, { ...scope, action: { $in: SECURITY_ACTIONS } }),
    ]);

    res.json({
      files: { count: fileCount, trend: uploadsSeries },
      storage: { used: user?.storageUsed ?? 0, quota: ctx.config.userQuotaBytes },
      outgoingShares: { count: outgoing, trend: sharesSeries },
      sharedWithMe: { count: incoming, trend: incomingSeries },
      securityEvents7d: { count: securityEvents7d, trend: securitySeries },
      recentActivity: recentActivity.map(serializeAudit),
      recentlyShared: recentlyShared
        .filter((p) => p.file)
        .map((p) => ({
          fileId: (p.file!._id as unknown as Types.ObjectId).toHexString(),
          fileName: p.file!.originalName,
          mimeType: p.file!.mimeType,
          size: p.file!.size,
          level: p.level,
          expiresAt: p.expiresAt,
          sharedAt: p.createdAt,
          ownerEmail: p.grantedBy?.email ?? '',
        })),
      deniedAttempts: deniedRecent.map(serializeAudit),
    });
  });

  return router;
}
