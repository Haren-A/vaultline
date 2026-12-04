import { Router } from 'express';
import type { AppContext } from '../context';
import { RefreshToken } from '../models/RefreshToken';
import { requireAuth } from '../middleware/auth';
import { objectIdOr404 } from '../middleware/validate';
import { actorOf, recordAudit } from '../services/audit';
import { revokeFamily } from '../services/auth';
import { AppError } from '../utils/AppError';

/** A session is one refresh-token family; its live token carries the latest IP and device. */
export function sessionsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/', async (req, res) => {
    const auth = req.auth!;
    const tokens = await RefreshToken.find({
      user: auth.userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastUsedAt: -1 })
      .lean();
    const firstSeen = await RefreshToken.aggregate<{ _id: string; createdAt: Date }>([
      { $match: { family: { $in: tokens.map((t) => t.family) } } },
      { $group: { _id: '$family', createdAt: { $min: '$createdAt' } } },
    ]);
    const started = new Map(firstSeen.map((f) => [f._id, f.createdAt]));
    res.json({
      items: tokens.map((t) => ({
        id: String(t._id),
        ip: t.ip,
        userAgent: t.userAgent,
        lastUsedAt: t.lastUsedAt,
        createdAt: started.get(t.family) ?? t.createdAt,
        current: t.family === auth.sessionId,
      })),
    });
  });

  router.delete('/:id', async (req, res) => {
    const id = objectIdOr404(req.params.id);
    const token = await RefreshToken.findOne({ _id: id, user: req.auth!.userId }).lean();
    if (!token) throw AppError.notFound('Session not found');
    await revokeFamily(token.family);
    await recordAudit(
      {
        action: 'SESSION_REVOKED',
        result: 'ALLOWED',
        actor: actorOf(req),
        meta: { current: token.family === req.auth!.sessionId },
      },
      req,
    );
    res.status(204).end();
  });

  return router;
}
