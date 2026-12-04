import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { recordAudit, actorOf } from '../services/audit';
import { requestIdOf } from '../utils/requestId';

interface LimiterOptions {
  name: string;
  windowMs: number;
  limit: number;
  key: (req: Request) => string;
  /** Count only failed requests (status >= 400). */
  failuresOnly?: boolean;
  code?: 'RATE_LIMITED' | 'ACCOUNT_LOCKED';
  message: string;
}

export function createLimiter(o: LimiterOptions): RequestHandler {
  return rateLimit({
    windowMs: o.windowMs,
    limit: o.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: o.failuresOnly ?? false,
    keyGenerator: o.key,
    handler: (req, res) => {
      const reset =
        (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime?.getTime() ??
        Date.now() + o.windowMs;
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      // recordAudit never rejects; the 429 is sent once the entry is written.
      void recordAudit(
        {
          action: 'RATE_LIMITED',
          result: 'DENIED',
          actor: actorOf(req),
          meta: { limiter: o.name, path: req.path },
        },
        req,
      ).then(() => {
        res.status(429).json({
          error: {
            code: o.code ?? 'RATE_LIMITED',
            message: o.message,
            retryAfterSeconds: retryAfter,
            requestId: requestIdOf(req),
          },
        });
      });
    },
  });
}

const ip = (req: Request) => req.ip ?? 'unknown';
const emailOf = (req: Request): string => {
  const body: unknown = req.body;
  const email = body && typeof body === 'object' && 'email' in body ? body.email : '';
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
};

export const keys = {
  ip,
  ipEmail: (req: Request) => `${ip(req)}|${emailOf(req)}`,
  user: (req: Request) => req.auth?.userId ?? ip(req),
};
