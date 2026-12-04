import { Router } from 'express';
import type { Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AppContext } from '../context';
import { CryptoTrace, TRACE_KINDS } from '../models/CryptoTrace';
import { User } from '../models/User';
import { requireAuth, requireRole } from '../middleware/auth';
import { parse } from '../middleware/validate';

/*
 * The Crypto log: read-only access to the low-level traces written by services/cryptoTrace.ts.
 * Traces hold only public values (algorithms, parameters, IVs, salts, tags, wrapped keys, key
 * fingerprints), so showing them reveals nothing that helps decrypt a file or forge a session.
 */

const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid id');

export const traceQuery = z.object({
  kind: z.enum(TRACE_KINDS).optional(),
  file: objectId.optional(),
  user: z.string().trim().max(254).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
type TraceQuery = z.infer<typeof traceQuery>;

interface TraceRecord {
  _id: Types.ObjectId;
  kind: string;
  title: string;
  actor?: Types.ObjectId | null;
  actorEmail?: string | null;
  file?: Types.ObjectId | null;
  fileName?: string | null;
  fileOwner?: Types.ObjectId | null;
  steps: { label: string; value: string; note?: string | null }[];
  durationMs?: number | null;
  requestId?: string | null;
  ip?: string | null;
  createdAt?: Date;
}

export function serializeTrace(t: TraceRecord) {
  return {
    id: String(t._id),
    kind: t.kind,
    title: t.title,
    actor: t.actor ? String(t.actor) : null,
    actorEmail: t.actorEmail ?? null,
    file: t.file ? String(t.file) : null,
    fileName: t.fileName ?? null,
    fileOwner: t.fileOwner ? String(t.fileOwner) : null,
    steps: t.steps.map((s) => ({ label: s.label, value: s.value, note: s.note ?? null })),
    durationMs: t.durationMs ?? null,
    requestId: t.requestId ?? null,
    ip: t.ip ?? null,
    createdAt: t.createdAt,
  };
}

function baseFilter(q: TraceQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (q.kind) filter.kind = q.kind;
  if (q.file) filter.file = new Types.ObjectId(q.file);
  return filter;
}

async function respond(res: Response, filter: Record<string, unknown>, q: TraceQuery) {
  const [items, total] = await Promise.all([
    CryptoTrace.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean<TraceRecord[]>(),
    CryptoTrace.countDocuments(filter),
  ]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items: items.map(serializeTrace), total, page: q.page, limit: q.limit });
}

/**
 * GET /api/admin/traces: every trace, including anonymous attacks; optional user filter.
 * Admin only: the crypto log is a monitoring tool, so regular users have no route to it.
 */
export function adminTracesHandler(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx), requireRole('admin'));
  router.get('/', async (req, res) => {
    const q = parse(traceQuery, req.query);
    const filter = baseFilter(q);
    if (q.user) {
      const user = /^[0-9a-f]{24}$/i.test(q.user)
        ? await User.findById(q.user).select('_id').lean()
        : await User.findOne({ email: q.user.toLowerCase() }).select('_id').lean();
      filter.$or = user
        ? [{ actor: user._id }, { fileOwner: user._id }]
        : [{ actorEmail: q.user.toLowerCase() }];
    }
    await respond(res, filter, q);
  });
  return router;
}
