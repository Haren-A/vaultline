import { Router } from 'express';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { SECURITY } from '../config/constants';
import { User } from '../models/User';
import { RefreshToken } from '../models/RefreshToken';
import { requireAuth } from '../middleware/auth';
import { createLimiter, keys } from '../middleware/rateLimit';
import { parse } from '../middleware/validate';
import { recordAudit, actorOf } from '../services/audit';
import {
  hashPassword,
  issueRefreshToken,
  newFamily,
  revokeAllForUser,
  revokeFamily,
  rotateRefreshToken,
  signAccessToken,
  verifyAgainstDummy,
  verifyPassword,
} from '../services/auth';
import { AppError } from '../utils/AppError';
import { sha256Hex } from '../utils/tokens';
import jwt from 'jsonwebtoken';
import { argonParams, ms, recordTrace } from '../services/cryptoTrace';
import type { TraceStep } from '../services/cryptoTrace';

/** Public description of the tokens just issued. The signature and token strings are never shown. */
function tokenSteps(accessToken: string, refreshToken: string, first: number): TraceStep[] {
  const decoded = jwt.decode(accessToken, { complete: true });
  const payload = (decoded?.payload ?? {}) as Record<string, unknown>;
  const claims = Object.entries(payload)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join(', ');
  const ttl = Number(payload.exp) - Number(payload.iat);
  return [
    {
      label: `${first}. Access token (JWT) signed`,
      value: `header ${JSON.stringify(decoded?.header ?? {})} · claims { ${claims} }`,
      note: `HMAC-SHA256 signature with the server’s secret (hidden). Valid ${Math.round(ttl / 60)} min, kept only in the page’s memory, never in storage.`,
    },
    {
      label: `${first + 1}. Refresh token issued`,
      value: `256 random bits, sent as an HttpOnly, SameSite=Strict cookie. Database keeps only SHA-256: ${sha256Hex(refreshToken).slice(0, 16)}…`,
      note: 'Single use: each refresh retires it and issues a new one (rotation).',
    },
  ];
}

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address' }).max(254));
const newPassword = z
  .string()
  .min(SECURITY.passwordMinLength, `Use at least ${SECURITY.passwordMinLength} characters`)
  .max(SECURITY.passwordMaxLength, `Use at most ${SECURITY.passwordMaxLength} characters`);

/* Unknown keys (e.g. "role") are stripped by zod and never reach the database. */
const registerSchema = z.object({ email, password: newPassword });
const loginSchema = z.object({
  email,
  password: z.string().min(1).max(SECURITY.passwordMaxLength),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(SECURITY.passwordMaxLength),
  newPassword,
});

const INVALID = () => new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
const lockedError = (retryAfterSeconds: number) =>
  new AppError(429, 'ACCOUNT_LOCKED', 'Too many sign-in attempts. Try again later.', {
    retryAfterSeconds,
  });

function client(req: Request) {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

export function authRouter(ctx: AppContext): Router {
  const router = Router();
  const { config } = ctx;
  const windowMs = 15 * 60 * 1000;

  const cookieOptions = (): CookieOptions => ({
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: SECURITY.refreshCookiePath,
    maxAge: config.refreshTokenTtlSeconds * 1000,
  });
  const setRefreshCookie = (res: Response, token: string) =>
    res.cookie(SECURITY.refreshCookieName, token, cookieOptions());
  const clearRefreshCookie = (res: Response) =>
    res.clearCookie(SECURITY.refreshCookieName, { ...cookieOptions(), maxAge: undefined });
  const readRefreshCookie = (req: Request): string | undefined => {
    const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[
      SECURITY.refreshCookieName
    ];
    return typeof value === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : undefined;
  };

  const loginLimiter = createLimiter({
    name: 'login',
    windowMs,
    limit: config.rateLimits.auth,
    key: keys.ipEmail,
    failuresOnly: true,
    code: 'ACCOUNT_LOCKED',
    message: 'Too many sign-in attempts. Try again later.',
  });
  const registerLimiter = createLimiter({
    name: 'register',
    windowMs,
    limit: config.rateLimits.register,
    key: keys.ip,
    message: 'Too many sign-up attempts. Try again later.',
  });
  const refreshLimiter = createLimiter({
    name: 'refresh',
    windowMs,
    limit: 120,
    key: keys.ip,
    message: 'Too many requests. Try again later.',
  });

  /**
   * Registration never reveals whether an email already has an account: both cases return the
   * same 201 body after the same hashing work. The user then signs in.
   */
  router.post('/register', registerLimiter, async (req, res) => {
    const input = parse(registerSchema, req.body);
    const hashStart = process.hrtime.bigint();
    const passwordHash = await hashPassword(input.password);
    const hashMs = ms(hashStart);
    const existing = await User.exists({ email: input.email });
    if (!existing) {
      const user = await User.create({ email: input.email, passwordHash });
      const argon = argonParams(passwordHash);
      await recordTrace(
        {
          kind: 'PASSWORD_HASHED',
          title: 'Account created: password hashed with Argon2id',
          actor: { id: user._id, email: user.email },
          steps: [
            {
              label: '1. Salt generated',
              value: `16 random bytes (base64): ${argon.salt}`,
              note: 'Salts are public. They make every hash unique, so precomputed tables are useless.',
            },
            {
              label: '2. Argon2id',
              value: `${argon.params} (64 MiB memory, 3 passes, 1 lane) → 32-byte hash`,
              note: 'Memory-hard on purpose: each guess costs an attacker the same 64 MiB and time.',
            },
            {
              label: '3. Stored',
              value:
                'Only the encoded hash is saved. The password itself is never stored or logged.',
            },
          ],
          durationMs: hashMs,
        },
        req,
      );
      await recordAudit(
        { action: 'REGISTER', result: 'ALLOWED', actor: { id: user._id, email: user.email } },
        req,
      );
    } else {
      await recordAudit(
        {
          action: 'REGISTER',
          result: 'DENIED',
          meta: { reason: 'EMAIL_IN_USE', email: input.email },
        },
        req,
      );
    }
    res.status(201).json({ message: 'Account created. You can sign in now.' });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash');

    if (!user) {
      await verifyAgainstDummy(input.password);
      await recordAudit(
        {
          action: 'LOGIN_FAILED',
          result: 'DENIED',
          meta: { reason: 'UNKNOWN_EMAIL', email: input.email },
        },
        req,
      );
      throw INVALID();
    }

    const actor = { id: user._id, email: user.email };
    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      await verifyAgainstDummy(input.password);
      await recordAudit(
        { action: 'LOGIN_FAILED', result: 'DENIED', actor, meta: { reason: 'LOCKED' } },
        req,
      );
      throw lockedError(Math.ceil((user.lockUntil.getTime() - Date.now()) / 1000));
    }

    const verifyStart = process.hrtime.bigint();
    const valid = await verifyPassword(user.passwordHash, input.password);
    const verifyMs = ms(verifyStart);
    if (!valid || user.status !== 'active') {
      if (!valid) {
        const failed = user.failedLoginCount + 1;
        const locks = failed >= SECURITY.maxFailedLogins;
        const argon = argonParams(user.passwordHash);
        await recordTrace(
          {
            kind: 'SIGN_IN_FAILED',
            title: locks
              ? `Wrong password ${failed} of ${SECURITY.maxFailedLogins}: account locked`
              : `Wrong password (${failed} of ${SECURITY.maxFailedLogins})`,
            actor,
            steps: [
              {
                label: '1. Password checked',
                value: `Argon2id recomputed with the stored salt ${argon.salt} and ${argon.params}; compared in constant time → no match`,
                note: `${verifyMs.toFixed(0)} ms. The typed password is never stored or logged, only the result of the comparison.`,
              },
              {
                label: '2. Failure counter',
                value: `${failed} of ${SECURITY.maxFailedLogins} consecutive failures`,
                note: 'Reset to 0 by the next successful sign-in.',
              },
              {
                label: '3. Response',
                value: locks
                  ? `Account locked for ${SECURITY.lockoutMinutes} minutes; this answer is still the generic 401, the next attempt gets 429 ACCOUNT_LOCKED`
                  : '401 "Email or password is incorrect" (same text as for an unknown email)',
                note: 'One message for both cases, so the response never reveals whether the email has an account.',
              },
            ],
            durationMs: verifyMs,
          },
          req,
        );
        if (locks) {
          const lockUntil = new Date(Date.now() + SECURITY.lockoutMinutes * 60 * 1000);
          await User.updateOne({ _id: user._id }, { $set: { failedLoginCount: 0, lockUntil } });
          await recordAudit(
            { action: 'LOGIN_FAILED', result: 'DENIED', actor, meta: { reason: 'WRONG_PASSWORD' } },
            req,
          );
          await recordAudit(
            {
              action: 'ACCOUNT_LOCKED',
              result: 'DENIED',
              actor,
              meta: { minutes: SECURITY.lockoutMinutes },
            },
            req,
          );
          // Same 401 as any wrong password: the lock (and the per-IP+email limiter) answer the next
          // attempt with 429 for known and unknown emails alike, so lockout reveals nothing.
          throw INVALID();
        }
        await User.updateOne({ _id: user._id }, { $set: { failedLoginCount: failed } });
      }
      await recordAudit(
        {
          action: 'LOGIN_FAILED',
          result: 'DENIED',
          actor,
          meta: { reason: valid ? 'DISABLED' : 'WRONG_PASSWORD' },
        },
        req,
      );
      throw INVALID();
    }

    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginCount: 0, lockUntil: null, lastLoginAt: new Date() } },
    );
    const family = newFamily();
    const refresh = await issueRefreshToken(config, user._id, family, client(req));
    const accessToken = signAccessToken(config, {
      sub: String(user._id),
      role: user.role,
      sid: family,
    });
    setRefreshCookie(res, refresh.token);
    await recordAudit({ action: 'LOGIN_SUCCESS', result: 'ALLOWED', actor }, req);
    const argon = argonParams(user.passwordHash);
    await recordTrace(
      {
        kind: 'SIGNED_IN',
        title: 'Signed in: password verified, tokens issued',
        actor,
        steps: [
          {
            label: '1. Password checked',
            value: `Argon2id recomputed with the stored salt ${argon.salt} and ${argon.params}; compared in constant time → match`,
            note: `${verifyMs.toFixed(0)} ms. Unknown emails run the same work against a dummy hash, so timing doesn’t reveal which emails exist.`,
          },
          ...tokenSteps(accessToken, refresh.token, 2),
        ],
        durationMs: verifyMs,
      },
      req,
    );
    res.json({ accessToken, expiresIn: config.accessTokenTtlSeconds, user: user.toJSON() });
  });

  router.post('/refresh', refreshLimiter, async (req, res) => {
    const presented = readRefreshCookie(req);
    if (!presented) throw AppError.unauthorized('Your session has ended. Sign in again.');

    const result = await rotateRefreshToken(config, presented, client(req));
    if (result.status === 'reused') {
      const user = await User.findById(result.userId).select('email').lean();
      await recordAudit(
        {
          action: 'TOKEN_REUSE',
          result: 'DENIED',
          actor: user ? { id: user._id, email: user.email } : null,
          meta: { family: result.family.slice(0, 8) },
        },
        req,
      );
      await recordTrace(
        {
          kind: 'TOKEN_REUSE_DETECTED',
          title: 'Stolen-token alarm: an old refresh token was used again',
          actor: user ? { id: user._id, email: user.email } : null,
          steps: [
            {
              label: '1. Lookup',
              value: `SHA-256 of the presented cookie matched a token that was already rotated (family ${result.family.slice(0, 8)}…)`,
            },
            {
              label: '2. Response',
              value:
                'The whole session family is revoked: both the thief and the real user must sign in again',
              note: 'Only one party can hold the newest token, so a second use proves a copy exists.',
            },
          ],
        },
        req,
      );
      clearRefreshCookie(res);
      throw AppError.unauthorized('Your session has ended. Sign in again.');
    }
    if (result.status === 'invalid') {
      clearRefreshCookie(res);
      throw AppError.unauthorized('Your session has ended. Sign in again.');
    }

    const user = await User.findOne({ _id: result.userId, status: 'active' }).lean();
    if (!user) {
      await revokeFamily(result.family);
      clearRefreshCookie(res);
      throw AppError.unauthorized('Your session has ended. Sign in again.');
    }
    setRefreshCookie(res, result.token);
    const accessToken = signAccessToken(config, {
      sub: String(user._id),
      role: user.role,
      sid: result.family,
    });
    await recordTrace(
      {
        kind: 'SESSION_ROTATED',
        title: 'Session refreshed: refresh token rotated',
        actor: { id: user._id, email: user.email },
        steps: [
          {
            label: '1. Old refresh token retired',
            value: `Found by its SHA-256 ${sha256Hex(presented).slice(0, 16)}…, atomically marked revoked`,
          },
          ...tokenSteps(accessToken, result.token, 2),
        ],
      },
      req,
    );
    res.json({
      accessToken,
      expiresIn: config.accessTokenTtlSeconds,
      user: {
        id: String(user._id),
        email: user.email,
        role: user.role,
        status: user.status,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        storageUsed: user.storageUsed,
      },
    });
  });

  router.post('/logout', async (req, res) => {
    const presented = readRefreshCookie(req);
    if (presented) {
      const token = await RefreshToken.findOne({ tokenHash: sha256Hex(presented) }).lean();
      if (token) {
        await revokeFamily(token.family);
        const user = await User.findById(token.user).select('email').lean();
        await recordAudit(
          {
            action: 'LOGOUT',
            result: 'ALLOWED',
            actor: user ? { id: user._id, email: user.email } : null,
          },
          req,
        );
      }
    }
    clearRefreshCookie(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth(ctx), async (req, res) => {
    const user = await User.findById(req.auth?.userId);
    if (!user) throw AppError.unauthorized();
    res.json({ user: { ...user.toJSON(), quota: config.userQuotaBytes } });
  });

  router.post('/change-password', requireAuth(ctx), async (req, res) => {
    const input = parse(changePasswordSchema, req.body);
    const auth = req.auth!;
    const user = await User.findById(auth.userId).select('+passwordHash');
    if (!user || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      await recordAudit(
        {
          action: 'PASSWORD_CHANGED',
          result: 'DENIED',
          actor: actorOf(req),
          meta: { reason: 'WRONG_CURRENT_PASSWORD' },
        },
        req,
      );
      throw new AppError(400, 'VALIDATION_ERROR', 'Your current password is incorrect.', [
        { path: 'currentPassword', message: 'Your current password is incorrect.' },
      ]);
    }
    if (input.currentPassword === input.newPassword) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Choose a password you haven’t used here.', [
        { path: 'newPassword', message: 'Choose a different password.' },
      ]);
    }
    const hashStart = process.hrtime.bigint();
    user.passwordHash = await hashPassword(input.newPassword);
    const hashMs = ms(hashStart);
    await user.save();
    const argon = argonParams(user.passwordHash);
    await recordTrace(
      {
        kind: 'PASSWORD_HASHED',
        title: 'Password changed: new Argon2id hash, every session revoked',
        actor: actorOf(req),
        steps: [
          { label: '1. New salt', value: argon.salt },
          { label: '2. Argon2id', value: `${argon.params} → 32-byte hash` },
          {
            label: '3. Sessions',
            value: 'All refresh tokens revoked; this browser gets a fresh session',
          },
        ],
        durationMs: hashMs,
      },
      req,
    );
    // Every session, including this one, is revoked; this browser gets a fresh session.
    await revokeAllForUser(user._id);
    const family = newFamily();
    const refresh = await issueRefreshToken(config, user._id, family, client(req));
    setRefreshCookie(res, refresh.token);
    const accessToken = signAccessToken(config, {
      sub: String(user._id),
      role: user.role,
      sid: family,
    });
    await recordAudit({ action: 'PASSWORD_CHANGED', result: 'ALLOWED', actor: actorOf(req) }, req);
    res.json({ accessToken, expiresIn: config.accessTokenTtlSeconds });
  });

  return router;
}
