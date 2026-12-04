import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { Notification } from '../models/Notification';
import { requireAuth } from '../middleware/auth';
import { objectIdOr404, parse } from '../middleware/validate';
import { AppError } from '../utils/AppError';

const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unread: z.enum(['true', 'false']).optional(),
});

export function notificationsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    const filter: Record<string, unknown> = { recipient: req.auth!.userId };
    if (q.unread === 'true') filter.readAt = null;
    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipient: req.auth!.userId, readAt: null }),
    ]);
    res.json({
      items: items.map((n) => n.toJSON()),
      total,
      unreadCount,
      page: q.page,
      limit: q.limit,
    });
  });

  /** Only the recipient can mark a notification; anyone else gets 404. */
  router.patch('/:id/read', async (req, res) => {
    const id = objectIdOr404(req.params.id, 'Notification not found');
    const updated = await Notification.findOneAndUpdate(
      { _id: id, recipient: req.auth!.userId },
      { $set: { readAt: new Date() } },
      { new: true },
    );
    if (!updated) throw AppError.notFound('Notification not found');
    res.json({ notification: updated.toJSON() });
  });

  router.post('/read-all', async (req, res) => {
    const result = await Notification.updateMany(
      { recipient: req.auth!.userId, readAt: null },
      { $set: { readAt: new Date() } },
    );
    res.json({ updated: result.modifiedCount });
  });

  /**
   * Live stream (Server-Sent Events). Authenticated with the access token in the Authorization
   * header; the client uses fetch-based SSE because EventSource cannot send headers.
   */
  router.get('/stream', (req, res) => {
    const userId = req.auth!.userId;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    res.write(`event: ready\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);

    const unsubscribe = ctx.hub.subscribe(userId, res);
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 25_000);
    heartbeat.unref();
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  return router;
}
