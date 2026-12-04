import type { Request, RequestHandler, Response } from 'express';
import type { AppContext } from '../context';
import type { PermissionLevel } from '../config/constants';
import { FileModel } from '../models/File';
import type { FileDocument } from '../models/File';
import { Permission } from '../models/Permission';
import { User } from '../models/User';
import { CRYPTO_SELECT } from '../services/files';
import { actorOf, recordAudit } from '../services/audit';
import { recordTrace } from '../services/cryptoTrace';
import { notify } from '../services/notifications';
import { AppError } from '../utils/AppError';
import { objectIdOr404 } from './validate';

export type FileAccess = 'OWNER' | PermissionLevel;

export interface FileLocals {
  file: FileDocument;
  access: FileAccess;
}

export function fileLocals(res: Response): FileLocals {
  return res.locals as FileLocals;
}

const NOT_FOUND = 'This file doesn’t exist or you don’t have access to it.';

/**
 * Records ACCESS_DENIED and, if the file exists, alerts its owner. Always ends in the same 404 the
 * caller would get for a file that does not exist.
 */
async function deny(ctx: AppContext, req: Request, fileId: string, reason: string): Promise<never> {
  const target = await FileModel.findById(fileId).select('owner originalName').lean();
  await recordAudit(
    {
      action: 'ACCESS_DENIED',
      result: 'DENIED',
      actor: actorOf(req),
      file: target ? { id: target._id, name: target.originalName, owner: target.owner } : null,
      meta: { reason, method: req.method, path: req.baseUrl + req.path },
    },
    req,
  );
  await recordTrace(
    {
      kind: 'ACCESS_CHECK_FAILED',
      title: `Access refused: ${req.method} ${req.baseUrl + req.path}`,
      actor: actorOf(req),
      file: target ? { id: target._id, name: target.originalName, owner: target.owner } : null,
      steps: [
        {
          label: '1. Owner query',
          value: `FileModel.findOne({ _id: "${fileId}", owner: "${req.auth?.userId ?? '?'}" }) → no match`,
        },
        {
          label: '2. Share query',
          value: `Permission.findOne({ file, grantee: me, level ∈ allowed, not expired }) → no match`,
          note: 'The permission is part of the database query itself, so there is no gap between checking and using.',
        },
        {
          label: '3. Answer',
          value: `404 Not Found (reason in the audit log: ${reason})`,
          note: 'Never 403: the response is identical to a file that doesn’t exist, so ids can’t be probed.',
        },
      ],
    },
    req,
  );
  if (target && String(target.owner) !== req.auth?.userId) {
    const ownerExists = await User.exists({ _id: target.owner });
    if (ownerExists) {
      await notify(ctx.hub, {
        recipient: target.owner,
        type: 'SECURITY_ALERT',
        file: target._id,
        actor: req.auth?.userId ?? null,
        message: `Blocked: ${req.auth?.email ?? 'someone'} tried to ${reason === 'VIEW_ONLY' ? 'download' : 'open'} ${target.originalName}`,
      });
    }
  }
  throw AppError.notFound(NOT_FOUND);
}

/**
 * Loads a file only if the caller may access it at `level`. The access condition is part of the
 * database query: {_id, owner: me}, or a permission lookup on {file, grantee: me} that excludes
 * expired shares. Admins get no bypass.
 */
export function loadFileWithAccess(ctx: AppContext, level: PermissionLevel): RequestHandler {
  return async (req, res, next) => {
    const fileId = objectIdOr404(req.params.id, NOT_FOUND);
    const userId = req.auth!.userId;

    const owned = await FileModel.findOne({ _id: fileId, owner: userId }).select(CRYPTO_SELECT);
    if (owned) {
      Object.assign(res.locals, { file: owned, access: 'OWNER' } satisfies FileLocals);
      return next();
    }

    const now = new Date();
    const levels: PermissionLevel[] = level === 'DOWNLOAD' ? ['DOWNLOAD'] : ['VIEW', 'DOWNLOAD'];
    const permission = await Permission.findOne({
      file: fileId,
      grantee: userId,
      level: { $in: levels },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    }).lean();

    if (!permission) {
      // Distinguish "has VIEW but asked for DOWNLOAD" only in the audit trail, never in the response.
      const viewOnly =
        level === 'DOWNLOAD' &&
        (await Permission.exists({
          file: fileId,
          grantee: userId,
          level: 'VIEW',
          $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        }));
      const expired = await Permission.exists({
        file: fileId,
        grantee: userId,
        expiresAt: { $lte: now },
      });
      return deny(
        ctx,
        req,
        fileId,
        viewOnly ? 'VIEW_ONLY' : expired ? 'SHARE_EXPIRED' : 'NO_PERMISSION',
      );
    }

    const file = await FileModel.findById(permission.file).select(CRYPTO_SELECT);
    if (!file) throw AppError.notFound(NOT_FOUND);
    Object.assign(res.locals, { file, access: permission.level } satisfies FileLocals);
    next();
  };
}

/** Owner-only operations: the query itself requires {owner: me}. */
export function loadOwnedFile(ctx: AppContext): RequestHandler {
  return async (req, res, next) => {
    const fileId = objectIdOr404(req.params.id, NOT_FOUND);
    const file = await FileModel.findOne({ _id: fileId, owner: req.auth!.userId }).select(
      CRYPTO_SELECT,
    );
    if (!file) return deny(ctx, req, fileId, 'NOT_OWNER');
    Object.assign(res.locals, { file, access: 'OWNER' } satisfies FileLocals);
    next();
  };
}
