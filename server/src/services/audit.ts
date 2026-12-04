import type { Request } from 'express';
import type { Types } from 'mongoose';
import type { AuditAction, AuditResult } from '../config/constants';
import { AuditLog } from '../models/AuditLog';
import { requestIdOf } from '../utils/requestId';

type Id = string | Types.ObjectId;

export interface AuditEntry {
  action: AuditAction;
  result: AuditResult;
  actor?: { id: Id; email: string } | null;
  file?: { id: Id; name: string; owner: Id } | null;
  target?: { id: Id; email: string } | null;
  meta?: Record<string, string | number | boolean | null>;
}

/** Keys that must never be written to the audit log, whatever a caller passes in meta. */
const FORBIDDEN_META = /pass|token|secret|key|hash|cookie|authorization/i;

function cleanMeta(meta: AuditEntry['meta']): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(meta ?? {})
      .filter(([k]) => !FORBIDDEN_META.test(k))
      .map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 300) : v]),
  );
}

/**
 * Appends one security event. Never throws into the request: a logging failure is reported to
 * the application log instead of turning a denied request into a 500.
 */
export async function recordAudit(entry: AuditEntry, req?: Request): Promise<void> {
  try {
    await AuditLog.create({
      action: entry.action,
      result: entry.result,
      actor: entry.actor?.id ?? null,
      actorEmail: entry.actor?.email ?? null,
      file: entry.file?.id ?? null,
      fileName: entry.file?.name ?? null,
      fileOwner: entry.file?.owner ?? null,
      targetUser: entry.target?.id ?? null,
      targetEmail: entry.target?.email ?? null,
      ip: req?.ip ?? null,
      userAgent: req?.get('user-agent')?.slice(0, 512) ?? null,
      requestId: req ? requestIdOf(req) : null,
      meta: cleanMeta(entry.meta),
    });
  } catch (err) {
    req?.log?.error({ err, action: entry.action }, 'failed to write audit entry');
  }
}

/** The authenticated user as an audit actor. */
export function actorOf(req: Request): AuditEntry['actor'] {
  return req.auth ? { id: req.auth.userId, email: req.auth.email } : null;
}
