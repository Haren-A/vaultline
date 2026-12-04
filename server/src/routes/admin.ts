import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { USER_STATUSES } from '../config/constants';
import { AuditLog } from '../models/AuditLog';
import { FileModel } from '../models/File';
import { User } from '../models/User';
import { requireAuth, requireRole } from '../middleware/auth';
import { objectIdOr404, parse } from '../middleware/validate';
import { actorOf, recordAudit } from '../services/audit';
import { revokeAllForUser } from '../services/auth';
import { runIntegrityScan } from '../services/integrity';
import { AppError } from '../utils/AppError';
import { escapeRegex } from '../utils/text';
import { adminAuditHandler } from './audit';
import { adminTracesHandler } from './traces';
import { serializeAudit } from './files';

const usersQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const statusSchema = z.object({ status: z.enum(USER_STATUSES) });

const DAY = 24 * 3600 * 1000;
const startOfDay = (d = new Date()) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Admins audit and manage accounts. Nothing here reads or decrypts file contents. */
export function adminRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/audit', adminAuditHandler(ctx));
  router.use('/traces', adminTracesHandler(ctx));
  router.use(requireAuth(ctx), requireRole('admin'));

  router.get('/users', async (req, res) => {
    const q = parse(usersQuery, req.query);
    const filter = q.q ? { email: { $regex: escapeRegex(q.q.toLowerCase()) } } : {};
    const [users, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: 1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit),
      User.countDocuments(filter),
    ]);
    const counts = await FileModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { owner: { $in: users.map((u) => u._id) } } },
      { $group: { _id: '$owner', n: { $sum: 1 } } },
    ]);
    const fileCount = new Map(counts.map((c) => [String(c._id), c.n]));
    const now = Date.now();
    res.json({
      items: users.map((u) => ({
        ...u.toJSON(),
        locked: Boolean(u.lockUntil && u.lockUntil.getTime() > now),
        fileCount: fileCount.get(String(u._id)) ?? 0,
      })),
      total,
      page: q.page,
      limit: q.limit,
    });
  });

  router.patch('/users/:id', async (req, res) => {
    const id = objectIdOr404(req.params.id, 'User not found');
    const { status } = parse(statusSchema, req.body);
    if (id === req.auth!.userId)
      throw new AppError(400, 'VALIDATION_ERROR', 'You can’t change your own account status.');
    const user = await User.findByIdAndUpdate(
      id,
      { $set: status === 'active' ? { status, failedLoginCount: 0, lockUntil: null } : { status } },
      { new: true },
    );
    if (!user) throw AppError.notFound('User not found');
    if (status === 'disabled') {
      await revokeAllForUser(user._id);
      ctx.hub.disconnect(String(user._id));
    }
    await recordAudit(
      {
        action: status === 'disabled' ? 'USER_DISABLED' : 'USER_ENABLED',
        result: 'ALLOWED',
        actor: actorOf(req),
        target: { id: user._id, email: user.email },
      },
      req,
    );
    res.json({ user: user.toJSON() });
  });

  router.get('/security', async (_req, res) => {
    const today = startOfDay();
    const since = new Date(today.getTime() - 13 * DAY);
    const [
      blockedToday,
      failedLoginsToday,
      lockedAccounts,
      failedIntegrity,
      totalFiles,
      users,
      series,
      targeted,
      recent,
    ] = await Promise.all([
      AuditLog.countDocuments({ action: 'ACCESS_DENIED', createdAt: { $gte: today } }),
      AuditLog.countDocuments({ action: 'LOGIN_FAILED', createdAt: { $gte: today } }),
      User.countDocuments({ lockUntil: { $gt: new Date() } }),
      FileModel.countDocuments({ integrityStatus: 'FAILED' }),
      FileModel.countDocuments(),
      User.countDocuments(),
      AuditLog.aggregate<{ _id: string; denied: number; failedLogins: number }>([
        { $match: { result: 'DENIED', createdAt: { $gte: since } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            denied: { $sum: { $cond: [{ $ne: ['$action', 'LOGIN_FAILED'] }, 1, 0] } },
            failedLogins: { $sum: { $cond: [{ $eq: ['$action', 'LOGIN_FAILED'] }, 1, 0] } },
          },
        },
      ]),
      AuditLog.aggregate<{ _id: unknown; count: number; fileName: string; last: Date }>([
        {
          $match: { action: { $in: ['ACCESS_DENIED', 'INTEGRITY_FAILURE'] }, file: { $ne: null } },
        },
        {
          $group: {
            _id: '$file',
            count: { $sum: 1 },
            fileName: { $last: '$fileName' },
            last: { $max: '$createdAt' },
            owner: { $last: '$fileOwner' },
          },
        },
        { $sort: { count: -1, last: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: 'users',
            localField: 'owner',
            foreignField: '_id',
            as: 'ownerDoc',
            pipeline: [{ $project: { email: 1 } }],
          },
        },
      ]),
      AuditLog.find({ result: 'DENIED' }).sort({ createdAt: -1 }).limit(8).lean(),
    ]);
    const byDay = new Map(series.map((s) => [s._id, s]));
    const days = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(since.getTime() + i * DAY).toISOString().slice(0, 10);
      const row = byDay.get(day);
      return { day, denied: row?.denied ?? 0, failedLogins: row?.failedLogins ?? 0 };
    });
    res.json({
      tiles: {
        blockedToday,
        failedLoginsToday,
        lockedAccounts,
        failedIntegrity,
        totalFiles,
        users,
      },
      deniedSeries: days,
      mostTargeted: targeted.map((t) => ({
        fileId: String(t._id),
        fileName: t.fileName,
        count: t.count,
        lastAttemptAt: t.last,
        ownerEmail: (t as unknown as { ownerDoc: { email: string }[] }).ownerDoc[0]?.email ?? null,
      })),
      recentDenied: recent.map(serializeAudit),
    });
  });

  /** Streams NDJSON progress lines, then a final result line, so the UI can show real progress. */
  router.post('/integrity-scan', async (req, res) => {
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    const write = (obj: unknown) => res.write(`${JSON.stringify(obj)}\n`);
    const actor = { id: req.auth!.userId, email: req.auth!.email };
    const result = await runIntegrityScan(ctx, actor, (p) => write({ type: 'progress', ...p }));
    write({ type: 'result', ...result });
    res.end();
  });

  return router;
}
