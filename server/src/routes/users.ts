import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { User } from '../models/User';
import { requireAuth } from '../middleware/auth';
import { createLimiter, keys } from '../middleware/rateLimit';
import { parse } from '../middleware/validate';
import { AppError } from '../utils/AppError';

const lookupQuery = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: 'Enter a valid email address' })),
});

/** Exact-match lookup for the share dialog. No search, no prefix matching, rate-limited per user. */
export function usersRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));
  const limiter = createLimiter({
    name: 'lookup',
    windowMs: 15 * 60 * 1000,
    limit: ctx.config.rateLimits.lookup,
    key: keys.user,
    message: 'Too many lookups. Try again in a few minutes.',
  });

  router.get('/lookup', limiter, async (req, res) => {
    const { email } = parse(lookupQuery, req.query);
    const user = await User.findOne({ email, status: 'active' }).select('email').lean();
    if (!user) throw AppError.notFound('No active account uses that email.');
    res.json({
      user: {
        id: String(user._id),
        email: user.email,
        self: String(user._id) === req.auth!.userId,
      },
    });
  });

  return router;
}
