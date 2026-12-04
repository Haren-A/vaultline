import { Router } from 'express';
import type { Response } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { AUDIT_ACTIONS, AUDIT_RESULTS } from '../config/constants';
import { AuditLog } from '../models/AuditLog';
import { User } from '../models/User';
import { requireAuth, requireRole } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { csvCell } from '../utils/text';
import { serializeAudit } from './files';

export const auditQuery = z.object({
  action: z.enum(AUDIT_ACTIONS).optional(),
  result: z.enum(AUDIT_RESULTS).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  user: z.string().trim().max(254).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  format: z.enum(['json', 'csv']).default('json'),
});
type AuditQuery = z.infer<typeof auditQuery>;

function baseFilter(q: AuditQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (q.action) filter.action = q.action;
  if (q.result) filter.result = q.result;
  if (q.from || q.to) {
    filter.createdAt = {
      ...(q.from ? { $gte: q.from } : {}),
      ...(q.to ? { $lte: q.to } : {}),
    };
  }
  return filter;
}

const CSV_COLUMNS = [
  'createdAt',
  'action',
  'result',
  'actorEmail',
  'fileName',
  'targetEmail',
  'ip',
  'userAgent',
  'requestId',
  'meta',
] as const;

async function respond(res: Response, filter: Record<string, unknown>, q: AuditQuery) {
  if (q.format === 'csv') {
    const rows = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(10_000).lean();
    const lines = [CSV_COLUMNS.join(',')];
    for (const r of rows.map(serializeAudit)) {
      lines.push(
        [
          r.createdAt,
          r.action,
          r.result,
          r.actorEmail,
          r.fileName,
          r.targetEmail,
          r.ip,
          r.userAgent,
          r.requestId,
          JSON.stringify(r.meta),
        ]
          .map(csvCell)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(`${lines.join('\n')}\n`);
    return;
  }
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ items: items.map(serializeAudit), total, page: q.page, limit: q.limit });
}

/** Append-only by design: this router (and the admin one) only ever reads. */
export function auditRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  // Own activity, events on files I own (even after deletion), and events that target me.
  router.get('/', async (req, res) => {
    const q = parse(auditQuery, req.query);
    const me = req.auth!.userId;
    const filter = {
      ...baseFilter(q),
      $or: [{ actor: me }, { fileOwner: me }, { targetUser: me }],
    };
    await respond(res, filter, q);
  });

  return router;
}

export function adminAuditHandler(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx), requireRole('admin'));
  router.get('/', async (req, res) => {
    const q = parse(auditQuery, req.query);
    const filter = baseFilter(q);
    if (q.user) {
      const user = /^[0-9a-f]{24}$/i.test(q.user)
        ? await User.findById(q.user).select('_id').lean()
        : await User.findOne({ email: q.user.toLowerCase() }).select('_id').lean();
      filter.$or = user
        ? [{ actor: user._id }, { targetUser: user._id }]
        : [{ actorEmail: q.user.toLowerCase() }];
    }
    await respond(res, filter, q);
  });
  return router;
}
