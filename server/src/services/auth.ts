import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import type { AppConfig } from '../config/env';
import type { Role } from '../config/constants';
import { SECURITY } from '../config/constants';
import { RefreshToken } from '../models/RefreshToken';
import { randomToken, sha256Hex } from '../utils/tokens';

/* OWASP-recommended argon2id parameters (m=19 MiB, t=2, p=1) raised to 64 MiB / t=3. */
const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;
/** Burns the same work as a real verification so unknown emails take as long as wrong passwords. */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomToken(24));
  await verifyPassword(await dummyHash, password);
}

export interface AccessClaims {
  sub: string;
  role: Role;
  sid: string;
}

export function signAccessToken(config: AppConfig, claims: AccessClaims): string {
  return jwt.sign({ role: claims.role, sid: claims.sid }, config.jwtAccessSecret, {
    algorithm: 'HS256',
    subject: claims.sub,
    expiresIn: config.accessTokenTtlSeconds,
    issuer: SECURITY.jwtIssuer,
    audience: SECURITY.jwtAudience,
    jwtid: randomUUID(),
  });
}

/** Verifies signature, algorithm, issuer, audience and expiry. Throws on any failure. */
export function verifyAccessToken(config: AppConfig, token: string): AccessClaims {
  const payload = jwt.verify(token, config.jwtAccessSecret, {
    algorithms: ['HS256'],
    issuer: SECURITY.jwtIssuer,
    audience: SECURITY.jwtAudience,
  });
  if (typeof payload === 'string' || typeof payload.sub !== 'string')
    throw new Error('Bad token payload');
  const { role, sid } = payload as { role?: unknown; sid?: unknown };
  if ((role !== 'user' && role !== 'admin') || typeof sid !== 'string')
    throw new Error('Bad token claims');
  return { sub: payload.sub, role, sid };
}

interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

/** Issues a refresh token. Only its SHA-256 hash is stored. */
export async function issueRefreshToken(
  config: AppConfig,
  userId: string | Types.ObjectId,
  family: string,
  client: ClientInfo,
): Promise<{ token: string; id: Types.ObjectId }> {
  const token = randomToken(32);
  const doc = await RefreshToken.create({
    user: userId,
    tokenHash: sha256Hex(token),
    family,
    expiresAt: new Date(Date.now() + config.refreshTokenTtlSeconds * 1000),
    ip: client.ip,
    userAgent: client.userAgent?.slice(0, 512) ?? null,
    lastUsedAt: new Date(),
  });
  return { token, id: doc._id };
}

export function newFamily(): string {
  return randomUUID();
}

export type RotationResult =
  | { status: 'ok'; userId: string; family: string; token: string }
  | { status: 'invalid' }
  | { status: 'reused'; userId: string; family: string };

/**
 * Rotates a refresh token. The old token is claimed atomically (revokedAt set) so two concurrent
 * uses cannot both succeed. Presenting an already-rotated token revokes the whole family.
 */
export async function rotateRefreshToken(
  config: AppConfig,
  presented: string,
  client: ClientInfo,
): Promise<RotationResult> {
  const tokenHash = sha256Hex(presented);
  const now = new Date();
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now, lastUsedAt: now } },
    { new: false },
  );
  if (!claimed) {
    const existing = await RefreshToken.findOne({ tokenHash }).lean();
    if (existing && existing.revokedAt) {
      await revokeFamily(existing.family);
      return { status: 'reused', userId: String(existing.user), family: existing.family };
    }
    return { status: 'invalid' };
  }
  const next = await issueRefreshToken(config, claimed.user, claimed.family, client);
  await RefreshToken.updateOne({ _id: claimed._id }, { $set: { replacedBy: next.id } });
  return { status: 'ok', userId: String(claimed.user), family: claimed.family, token: next.token };
}

export async function revokeFamily(family: string): Promise<void> {
  await RefreshToken.updateMany({ family, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeAllForUser(
  userId: string | Types.ObjectId,
  exceptFamily?: string,
): Promise<void> {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null, ...(exceptFamily ? { family: { $ne: exceptFamily } } : {}) },
    { $set: { revokedAt: new Date() } },
  );
}

/** A session is alive while its family has an unrevoked, unexpired token. */
export async function isSessionActive(family: string): Promise<boolean> {
  const found = await RefreshToken.exists({
    family,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  return found !== null;
}
