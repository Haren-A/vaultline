import { createHash } from 'node:crypto';
import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import { CryptoTrace } from '../models/CryptoTrace';
import type { TraceKind } from '../models/CryptoTrace';
import { requestIdOf } from '../utils/requestId';

type Id = string | Types.ObjectId;

export interface TraceStep {
  label: string;
  value: string;
  note?: string;
}

export interface TraceEntry {
  kind: TraceKind;
  title: string;
  actor?: { id: Id; email: string } | null;
  file?: { id: Id; name: string; owner: Id } | null;
  steps: TraceStep[];
  durationMs?: number;
}

/**
 * A key fingerprint: the first 8 bytes of SHA-256(key), as hex. It identifies a key (two equal
 * fingerprints mean the same key) but reveals nothing that helps recover it.
 */
export function fingerprint(key: Buffer): string {
  return createHash('sha256')
    .update(key)
    .digest('hex')
    .slice(0, 16)
    .replace(/(.{4})(?!$)/g, '$1 ');
}

/** Hex with spaces every 2 bytes; long values are cut with an ellipsis. */
export function hex(buf: Buffer, maxBytes = 32): string {
  const shown = buf
    .subarray(0, maxBytes)
    .toString('hex')
    .replace(/(.{4})(?!$)/g, '$1 ');
  return buf.length > maxBytes ? `${shown} … (${buf.length} bytes)` : shown;
}

/** Parses "$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>" into public parameters (no hash). */
export function argonParams(encoded: string): { params: string; salt: string } {
  const parts = encoded.split('$');
  return {
    params: `${parts[1] ?? '?'} ${parts[2] ?? ''} ${parts[3] ?? ''}`.trim(),
    salt: parts[4] ?? '?',
  };
}

/** Writes one trace entry. Never throws into the request. */
export async function recordTrace(entry: TraceEntry, req?: Request): Promise<void> {
  try {
    await CryptoTrace.create({
      kind: entry.kind,
      title: entry.title,
      actor: entry.actor?.id ?? null,
      actorEmail: entry.actor?.email ?? null,
      file: entry.file?.id ?? null,
      fileName: entry.file?.name ?? null,
      fileOwner: entry.file?.owner ?? null,
      steps: entry.steps,
      durationMs: entry.durationMs ?? null,
      requestId: req ? requestIdOf(req) : null,
      ip: req?.ip ?? null,
    });
  } catch (err) {
    req?.log?.error({ err, kind: entry.kind }, 'failed to write crypto trace');
  }
}

export const ms = (start: bigint) => Number((process.hrtime.bigint() - start) / 1000n) / 1000;

/** Shortens attacker-controlled text so a step always fits the schema's length limits. */
export function clip(text: string, max = 400): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function why(message: string): string {
  if (/signature is required/i.test(message))
    return 'The token has no signature (alg "none"). Only HS256 is accepted, so it is refused before its claims are read.';
  if (/invalid algorithm/i.test(message))
    return 'The header names an algorithm other than HS256. The allowed algorithm is fixed on the server, never taken from the token.';
  if (/invalid signature/i.test(message))
    return 'HMAC-SHA256 recomputed over header.payload with the server’s secret does not match the signature: the claims were edited, or it was signed with another key.';
  if (/audience|issuer/i.test(message))
    return 'Signed correctly but for another audience or issuer, so it was not issued for this API.';
  if (/malformed|invalid token|unexpected token/i.test(message))
    return 'The value is not a well-formed JWT (header.payload.signature).';
  return 'The token passed its signature check but its claims are not ones this server issues.';
}

/**
 * Trace for an access token that failed verification (not routine expiry). The claims are shown
 * as the attacker sent them, marked untrusted; the signature itself is never stored. The trace has
 * no actor: the identity in an unverified token proves nothing, so only admins see it.
 */
export async function traceRejectedToken(req: Request, token: string, err: unknown) {
  const decoded = jwt.decode(token, { complete: true });
  const message = err instanceof Error ? err.message : String(err);
  const payload = decoded && typeof decoded.payload === 'object' ? decoded.payload : null;
  await recordTrace(
    {
      kind: 'TOKEN_REJECTED',
      title: `Rejected access token on ${req.method} ${clip(req.originalUrl, 120)}`,
      steps: [
        {
          label: '1. Token presented (decoded, not trusted)',
          value: decoded
            ? clip(`header ${JSON.stringify(decoded.header)} · claims ${JSON.stringify(payload)}`)
            : 'Could not be decoded as a JWT',
          note: 'Anyone can read or write these fields: a JWT is only base64url, not encryption. Only the signature makes them trustworthy.',
        },
        {
          label: '2. Verification',
          value: clip(
            `jwt.verify(token, secret, { algorithms: ["HS256"], issuer, audience }) → ${message}`,
          ),
          note: why(message),
        },
        {
          label: '3. Response',
          value: '401 Unauthorized. No database lookup, no role check, no file query happened.',
        },
      ],
    },
    req,
  );
}

/** Trace for a valid token whose user (re-read from the database) lacks the required role. */
export async function traceRoleCheckFailed(req: Request, role: string) {
  const auth = req.auth;
  await recordTrace(
    {
      kind: 'ROLE_CHECK_FAILED',
      title: `Admin page refused: ${req.method} ${clip(req.originalUrl, 120)}`,
      actor: auth ? { id: auth.userId, email: auth.email } : null,
      steps: [
        {
          label: '1. Token verified',
          value: `HS256 signature valid, issuer and audience match, not expired → user ${auth?.userId ?? '?'}`,
        },
        {
          label: '2. Role read from the database',
          value: `User.findOne({ _id: "${auth?.userId ?? '?'}", status: "active" }) → role "${auth?.role ?? '?'}"`,
          note: 'The role is re-read on every request. Whatever role a token claims is ignored, so editing it gains nothing.',
        },
        {
          label: '3. Decision',
          value: `Required role "${role}" → 403 Forbidden, audited as ACCESS_DENIED (reason ROLE)`,
        },
      ],
    },
    req,
  );
}

/** Lists the key paths that contain "$" or "." (never the values), at most `max` of them. */
export function operatorKeyPaths(value: unknown, prefix: string, max = 8, depth = 0): string[] {
  const found: string[] = [];
  const walk = (v: unknown, path: string, d: number) => {
    if (found.length >= max || d > 20 || v === null || typeof v !== 'object') return;
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
      const p = Array.isArray(v) ? `${path}[${k}]` : `${path}.${k}`;
      if (/[$.]/.test(k)) found.push(clip(p, 80));
      walk(child, p, d + 1);
      if (found.length >= max) return;
    }
  };
  walk(value, prefix, depth);
  return found;
}

/** Trace for a request refused because it carried MongoDB operator keys (NoSQL injection). */
export async function traceInputRejected(req: Request) {
  const paths = [
    ...operatorKeyPaths(req.body, 'body'),
    ...operatorKeyPaths(req.query, 'query'),
    ...operatorKeyPaths(req.params, 'params'),
  ];
  await recordTrace(
    {
      kind: 'INPUT_REJECTED',
      title: `NoSQL injection attempt blocked on ${req.method} ${clip(req.originalUrl, 120)}`,
      steps: [
        {
          label: '1. Operator keys found',
          value: paths.length ? paths.join(', ') : 'nesting deeper than the allowed limit',
          note: 'In MongoDB, {"$ne": ""} means “not equal to empty”. Sent as a password, a naive query would match any user.',
        },
        {
          label: '2. Decision',
          value: '400 "Request contains forbidden keys", before any route or database query ran',
          note: 'Every body, query string and URL parameter is checked for keys containing $ or . at any depth.',
        },
      ],
    },
    req,
  );
}
