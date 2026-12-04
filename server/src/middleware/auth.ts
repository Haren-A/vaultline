import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { AppContext } from '../context';
import type { Role } from '../config/constants';
import { User } from '../models/User';
import { isSessionActive, verifyAccessToken } from '../services/auth';
import { AppError } from '../utils/AppError';
import { actorOf, recordAudit } from '../services/audit';
import { traceRejectedToken, traceRoleCheckFailed } from '../services/cryptoTrace';

/**
 * Verifies the bearer token, then reloads the user and session on every request, so disabling a
 * user, revoking a session or changing a password takes effect immediately.
 */
export function requireAuth(ctx: AppContext): RequestHandler {
  return async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(header);
    if (!match?.[1]) throw AppError.unauthorized();

    let claims;
    try {
      claims = verifyAccessToken(ctx.config, match[1]);
    } catch (err) {
      // Routine expiry happens every 15 minutes and is not an attack, so it leaves no trace.
      if (!(err instanceof jwt.TokenExpiredError)) await traceRejectedToken(req, match[1], err);
      throw AppError.unauthorized('Your session has expired. Sign in again.');
    }

    const user = await User.findOne({ _id: claims.sub, status: 'active' })
      .select('email role')
      .lean();
    if (!user) throw AppError.unauthorized('Your session has ended. Sign in again.');
    if (!(await isSessionActive(claims.sid))) {
      throw AppError.unauthorized('Your session has ended. Sign in again.');
    }

    req.auth = {
      userId: String(user._id),
      email: user.email,
      role: user.role,
      sessionId: claims.sid,
    };
    next();
  };
}

/** Role check; the role comes from the database (via requireAuth), not from the token. */
export function requireRole(role: Role): RequestHandler {
  // Express 5 forwards rejected promises to the error handler. The audit write is awaited so
  // the entry exists before the client sees the 403.
  return async (req, _res, next) => {
    if (req.auth?.role !== role) {
      await recordAudit(
        {
          action: 'ACCESS_DENIED',
          result: 'DENIED',
          actor: actorOf(req),
          meta: { reason: 'ROLE', path: req.originalUrl.slice(0, 200) },
        },
        req,
      );
      await traceRoleCheckFailed(req, role);
      throw new AppError(403, 'FORBIDDEN', 'You don’t have permission to do that.');
    }
    next();
  };
}
