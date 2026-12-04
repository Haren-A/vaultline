import { Router } from 'express';
import type { Types } from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { AppContext } from '../context';
import { FileModel } from '../models/File';
import { Permission } from '../models/Permission';
import { AuditLog } from '../models/AuditLog';
import { requireAuth } from '../middleware/auth';
import { fileLocals, loadFileWithAccess, loadOwnedFile } from '../middleware/fileAccess';
import type { FileLocals } from '../middleware/fileAccess';
import { createLimiter, keys } from '../middleware/rateLimit';
import { parse } from '../middleware/validate';
import { actorOf, recordAudit } from '../services/audit';
import { hex, recordTrace } from '../services/cryptoTrace';
import type { TraceStep } from '../services/cryptoTrace';
import { notify } from '../services/notifications';
import {
  QuotaExceededError,
  deleteStoredFile,
  openVerifiedPlaintext,
  storeEncryptedFile,
} from '../services/files';
import { IntegrityError } from '../crypto/aesGcm';
import { PREVIEWABLE_TYPES } from '../config/constants';
import { AppError } from '../utils/AppError';
import { contentDisposition, extensionOf, sanitizeFilename } from '../utils/filename';
import { detectAllowedType } from '../utils/fileType';
import { escapeRegex } from '../utils/text';
import { permissionsRouter } from './permissions';

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['name', '-name', 'size', '-size', 'createdAt', '-createdAt']).default('-createdAt'),
  type: z.enum(['pdf', 'image', 'text', 'office', 'zip']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const TYPE_FILTERS: Record<string, RegExp> = {
  pdf: /^application\/pdf$/,
  image: /^image\//,
  text: /^text\/plain$/,
  office: /^application\/vnd\.openxmlformats-officedocument\./,
  zip: /^application\/zip$/,
};

const renameSchema = z.object({ name: z.string().trim().min(1).max(255) });

const UPLOAD_HELP = 'Upload a PDF, image (PNG or JPEG), text, Word, Excel, PowerPoint or ZIP file.';

function sortSpec(sort: string): Record<string, 1 | -1> {
  const desc = sort.startsWith('-');
  const field = sort.replace(/^-/, '');
  const key = field === 'name' ? 'originalName' : field;
  return { [key]: desc ? -1 : 1, _id: -1 };
}

export function filesRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  const upload = multer({
    storage: multer.memoryStorage(), // plaintext never touches the disk
    limits: { fileSize: ctx.config.maxFileSizeBytes, files: 1, fields: 5, parts: 6 },
  });
  const uploadLimiter = createLimiter({
    name: 'upload',
    windowMs: 60 * 60 * 1000,
    limit: ctx.config.rateLimits.upload,
    key: keys.user,
    message: 'You’ve uploaded a lot of files in the last hour. Try again later.',
  });

  const reject = async (
    req: Request,
    status: number,
    reason: string,
    message: string,
    meta: Record<string, string | number | null> = {},
  ) => {
    await recordAudit(
      {
        action: 'UPLOAD_REJECTED',
        result: 'DENIED',
        actor: actorOf(req),
        meta: { reason, ...meta },
      },
      req,
    );
    throw new AppError(
      status,
      status === 413
        ? 'PAYLOAD_TOO_LARGE'
        : status === 415
          ? 'UNSUPPORTED_MEDIA_TYPE'
          : 'UPLOAD_REJECTED',
      message,
    );
  };

  const receiveFile = (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const mb = Math.round(ctx.config.maxFileSizeBytes / 1024 / 1024);
        if (err.code === 'LIMIT_FILE_SIZE') {
          void reject(
            req,
            413,
            'TOO_LARGE',
            `This file is larger than ${mb} MB. Upload a smaller file.`,
          ).catch(next);
          return;
        }
        void reject(req, 400, err.code, 'Upload one file at a time, in the “file” field.').catch(
          next,
        );
        return;
      }
      next(err);
    });
  };

  router.post('/', uploadLimiter, receiveFile, async (req, res) => {
    const auth = req.auth!;
    const incoming = req.file;
    if (!incoming) return reject(req, 400, 'NO_FILE', 'Choose a file to upload.');

    // Multer decodes the multipart filename as latin1; restore UTF-8 before sanitising.
    const rawName = Buffer.from(incoming.originalname, 'latin1').toString('utf8');
    const originalName = sanitizeFilename(rawName);
    if (incoming.size > ctx.config.maxFileSizeBytes) {
      return reject(req, 413, 'TOO_LARGE', 'This file is too large. Upload a smaller file.');
    }
    const detection = await detectAllowedType(originalName, incoming.buffer);
    if (!detection.ok) {
      const magic = incoming.buffer.subarray(0, 8);
      const ext = extensionOf(originalName);
      await recordTrace(
        {
          kind: 'UPLOAD_REJECTED',
          title: `Upload refused: ${originalName} is not what its name says`,
          actor: actorOf(req),
          steps: [
            {
              label: '1. Name claims',
              value: ext ? `.${ext}` : '(no extension)',
              note: 'The extension and the browser’s Content-Type are both chosen by the client, so neither is trusted.',
            },
            {
              label: '2. First bytes (magic number)',
              value: `${hex(magic)} ("${magic.toString('latin1').replace(/[^\x20-\x7e]/g, '.')}")`,
              note: 'File formats start with a fixed signature, e.g. %PDF for PDF, PK for Office files, MZ for Windows programs.',
            },
            {
              label: '3. Detected type',
              value: detection.detected ?? 'not an allowed format',
            },
            {
              label: '4. Decision',
              value: `415 ${detection.reason}: nothing was encrypted or stored`,
              note: 'The extension must be on the allow-list and must match the type found in the bytes.',
            },
          ],
        },
        req,
      );
      incoming.buffer.fill(0);
      return reject(req, 415, detection.reason, `This file type isn’t allowed. ${UPLOAD_HELP}`, {
        extension: extensionOf(originalName) || null,
        detected: detection.detected,
        fileName: originalName.slice(0, 120),
      });
    }

    let doc;
    let trace: { steps: TraceStep[]; durationMs: number } | undefined;
    try {
      doc = await storeEncryptedFile(
        ctx,
        {
          ownerId: auth.userId,
          originalName,
          mimeType: detection.mime,
          plaintext: incoming.buffer,
        },
        (steps, durationMs) => (trace = { steps, durationMs }),
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        const gb = (ctx.config.userQuotaBytes / 1024 ** 3).toFixed(
          ctx.config.userQuotaBytes % 1024 ** 3 ? 1 : 0,
        );
        return reject(
          req,
          413,
          'QUOTA_EXCEEDED',
          `You’ve reached your ${gb} GB storage limit. Delete files to free up space.`,
          { size: incoming.size },
        );
      }
      throw err;
    } finally {
      incoming.buffer.fill(0);
    }

    if (trace) {
      await recordTrace(
        {
          kind: 'FILE_ENCRYPTED',
          title: `Encrypted ${doc.originalName}`,
          actor: actorOf(req),
          file: { id: doc._id, name: doc.originalName, owner: doc.owner },
          steps: trace.steps,
          durationMs: trace.durationMs,
        },
        req,
      );
    }
    await recordAudit(
      {
        action: 'FILE_UPLOAD',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: doc._id, name: doc.originalName, owner: doc.owner },
        meta: { size: doc.size, mimeType: doc.mimeType, keyVersion: doc.keyVersion },
      },
      req,
    );
    res.status(201).json({ file: { ...doc.toJSON(), access: 'OWNER', sharedWith: [] } });
  });

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    const filter: Record<string, unknown> = { owner: req.auth!.userId };
    if (q.q) filter.originalName = { $regex: escapeRegex(q.q), $options: 'i' };
    if (q.type) filter.mimeType = { $regex: TYPE_FILTERS[q.type]?.source ?? '^$' };

    const [items, total] = await Promise.all([
      FileModel.find(filter)
        .sort(sortSpec(q.sort))
        .skip((q.page - 1) * q.limit)
        .limit(q.limit),
      FileModel.countDocuments(filter),
    ]);
    const perms = await Permission.find({ file: { $in: items.map((f) => f._id) } })
      .populate<{ grantee: { _id: unknown; email: string } | null }>('grantee', 'email')
      .lean();
    const now = Date.now();
    const sharedWith = new Map<
      string,
      { email: string; level: string; expiresAt: Date | null }[]
    >();
    for (const p of perms) {
      if (!p.grantee || (p.expiresAt && p.expiresAt.getTime() <= now)) continue;
      const list = sharedWith.get(String(p.file)) ?? [];
      list.push({ email: p.grantee.email, level: p.level, expiresAt: p.expiresAt ?? null });
      sharedWith.set(String(p.file), list);
    }
    res.json({
      items: items.map((f) => ({
        ...f.toJSON(),
        access: 'OWNER',
        sharedWith: sharedWith.get(String(f._id)) ?? [],
      })),
      total,
      page: q.page,
      limit: q.limit,
    });
  });

  router.get('/shared', async (req, res) => {
    const now = new Date();
    const perms = await Permission.find({
      grantee: req.auth!.userId,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .sort({ createdAt: -1 })
      .populate<{ file: InstanceType<typeof FileModel> | null }>({
        path: 'file',
        populate: { path: 'owner', select: 'email' },
      })
      .lean();
    res.json({
      items: perms
        .filter((p) => p.file)
        .map((p) => {
          const file = p.file as unknown as {
            _id: unknown;
            originalName: string;
            mimeType: string;
            size: number;
            createdAt: Date;
            updatedAt: Date;
            owner: { _id: unknown; email: string };
            integrityStatus: string;
          };
          return {
            id: String(file._id),
            originalName: file.originalName,
            mimeType: file.mimeType,
            size: file.size,
            createdAt: file.createdAt,
            integrityStatus: file.integrityStatus,
            owner: { id: String(file.owner._id), email: file.owner.email },
            permission: {
              id: String(p._id),
              level: p.level,
              expiresAt: p.expiresAt,
              sharedAt: p.createdAt,
            },
          };
        }),
    });
  });

  router.get('/:id', loadFileWithAccess(ctx, 'VIEW'), async (_req, res) => {
    const { file, access } = fileLocals(res);
    const ownerDoc = await FileModel.findById(file._id)
      .populate<{ owner: { _id: unknown; email: string } }>('owner', 'email')
      .lean();
    const base = {
      ...file.toJSON(),
      owner: { id: String(file.owner), email: ownerDoc?.owner.email ?? '' },
      access,
      encryption: {
        algorithm: 'AES-256-GCM',
        mode: 'envelope (per-file key wrapped by master key)',
        keyVersion: file.keyVersion,
        chunkSize: file.chunkSize,
        encryptedSize: file.encryptedSize,
        integrityStatus: file.integrityStatus,
        lastIntegrityCheckAt: file.lastIntegrityCheckAt,
      },
    };
    if (access !== 'OWNER') {
      const mine = await Permission.findOne({ file: file._id, grantee: _req.auth!.userId }).lean();
      res.json({
        file: {
          ...base,
          permission: mine ? { level: mine.level, expiresAt: mine.expiresAt } : null,
        },
      });
      return;
    }
    res.json({ file: base });
  });

  router.get('/:id/activity', loadFileWithAccess(ctx, 'VIEW'), async (req, res) => {
    const { file, access } = fileLocals(res);
    const filter: Record<string, unknown> = { file: file._id };
    // Grantees see only their own events on a shared file; owners see everything on it.
    if (access !== 'OWNER')
      filter.$or = [{ actor: req.auth!.userId }, { targetUser: req.auth!.userId }];
    const items = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ items: items.map(serializeAudit) });
  });

  router.patch('/:id', loadOwnedFile(ctx), async (req, res) => {
    const { file } = fileLocals(res);
    const input = parse(renameSchema, req.body);
    const name = sanitizeFilename(input.name);
    if (extensionOf(name) !== extensionOf(file.originalName)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Keep the .${extensionOf(file.originalName)} extension when renaming.`,
        [{ path: 'name', message: `Keep the .${extensionOf(file.originalName)} extension.` }],
      );
    }
    const previous = file.originalName;
    await FileModel.updateOne(
      { _id: file._id, owner: req.auth!.userId },
      { $set: { originalName: name } },
    );
    await recordAudit(
      {
        action: 'FILE_RENAME',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: file._id, name, owner: file.owner },
        meta: { from: previous.slice(0, 120) },
      },
      req,
    );
    res.json({ file: { ...file.toJSON(), originalName: name } });
  });

  router.delete('/:id', loadOwnedFile(ctx), async (req, res) => {
    const { file } = fileLocals(res);
    await deleteStoredFile(ctx, file);
    await recordAudit(
      {
        action: 'FILE_DELETE',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: file._id, name: file.originalName, owner: file.owner },
        meta: { size: file.size },
      },
      req,
    );
    res.status(204).end();
  });

  /**
   * Opens a file's verified plaintext for download or preview. On a failed integrity check the file
   * is flagged, the failure is audited, the owner is alerted and the request ends with 422.
   */
  async function openOrFail(
    req: Request,
    file: FileLocals['file'],
    source: 'download' | 'preview',
  ) {
    const auditFile = { id: file._id, name: file.originalName, owner: file.owner };
    let stream;
    let trace: { steps: TraceStep[]; durationMs: number } | undefined;
    try {
      stream = await openVerifiedPlaintext(
        ctx,
        file,
        (steps, durationMs) => (trace = { steps, durationMs }),
      );
    } catch (err) {
      const integrity = err instanceof IntegrityError;
      const missing = (err as NodeJS.ErrnoException).code === 'ENOENT';
      if (!integrity && !missing) throw err;
      await recordTrace(
        {
          kind: 'INTEGRITY_FAILED',
          title: `Integrity check failed: ${file.originalName} was not sent`,
          actor: actorOf(req),
          file: auditFile,
          steps: [
            {
              label: 'What failed',
              value: missing
                ? 'The ciphertext file is missing from storage'
                : (err as Error).message,
              note: missing
                ? undefined
                : 'AES-GCM authentication rejected the stored bytes: they were changed after upload.',
            },
            { label: 'Result', value: `422 for the ${source}; file flagged FAILED; owner alerted` },
          ],
        },
        req,
      );
      await FileModel.updateOne(
        { _id: file._id },
        { $set: { integrityStatus: 'FAILED', lastIntegrityCheckAt: new Date() } },
      );
      await recordAudit(
        {
          action: 'INTEGRITY_FAILURE',
          result: 'DENIED',
          actor: actorOf(req),
          file: auditFile,
          meta: { source, reason: missing ? 'MISSING' : 'TAG_MISMATCH' },
        },
        req,
      );
      await notify(ctx.hub, {
        recipient: file.owner,
        type: 'SECURITY_ALERT',
        file: file._id,
        actor: req.auth!.userId,
        message: `Integrity check failed for ${file.originalName}. The stored file was modified and was not sent.`,
      });
      throw new AppError(
        422,
        'INTEGRITY_FAILURE',
        source === 'download'
          ? 'This file failed its integrity check and can’t be downloaded. The owner has been alerted.'
          : 'This file failed its integrity check and can’t be shown. The owner has been alerted.',
      );
    }

    if (trace) {
      await recordTrace(
        {
          kind: 'FILE_DECRYPTED',
          title: `Decrypted ${file.originalName} for ${source === 'download' ? 'a download' : 'the viewer'}`,
          actor: actorOf(req),
          file: auditFile,
          steps: trace.steps,
          durationMs: trace.durationMs,
        },
        req,
      );
    }
    if (file.integrityStatus !== 'OK') {
      // Every chunk just authenticated, so a file restored after a failed check is healthy again.
      await FileModel.updateOne(
        { _id: file._id },
        { $set: { integrityStatus: 'OK', lastIntegrityCheckAt: new Date() } },
      );
    }
    return stream;
  }

  // View-level access: shows the file inside the app. Download stays a separate permission.
  router.get('/:id/preview', loadFileWithAccess(ctx, 'VIEW'), async (req, res) => {
    const { file, access } = fileLocals(res);
    if (!PREVIEWABLE_TYPES.has(file.mimeType)) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'This file type can’t be previewed. PDFs, images and text files can.',
      );
    }
    const stream = await openOrFail(req, file, 'preview');
    res.status(200);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    // Opened directly in a tab, the response can't run anything.
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    await recordAudit(
      {
        action: 'FILE_VIEW',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: file._id, name: file.originalName, owner: file.owner },
        meta: { access },
      },
      req,
    );
    await pipeline(stream, res);
  });

  router.get('/:id/download', loadFileWithAccess(ctx, 'DOWNLOAD'), async (req, res) => {
    const { file, access } = fileLocals(res);
    const auditFile = { id: file._id, name: file.originalName, owner: file.owner };
    const stream = await openOrFail(req, file, 'download');

    res.status(200);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('Content-Disposition', contentDisposition(file.originalName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    await recordAudit(
      {
        action: 'FILE_DOWNLOAD',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: auditFile,
        meta: { access },
      },
      req,
    );
    if (access !== 'OWNER') {
      await notify(ctx.hub, {
        recipient: file.owner,
        type: 'FILE_DOWNLOADED',
        file: file._id,
        actor: req.auth!.userId,
        message: `${req.auth!.email} downloaded ${file.originalName}`,
      });
    }
    await pipeline(stream, res);
  });

  router.use('/:id/permissions', permissionsRouter(ctx));
  return router;
}

export function serializeAudit(e: {
  _id: Types.ObjectId;
  action: string;
  result: string;
  actor?: Types.ObjectId | null;
  actorEmail?: string | null;
  file?: Types.ObjectId | null;
  fileName?: string | null;
  fileOwner?: Types.ObjectId | null;
  targetUser?: Types.ObjectId | null;
  targetEmail?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: unknown;
  requestId?: string | null;
  createdAt?: Date;
}) {
  return {
    id: e._id.toHexString(),
    action: e.action,
    result: e.result,
    actor: e.actor ? e.actor.toHexString() : null,
    actorEmail: e.actorEmail ?? null,
    file: e.file ? e.file.toHexString() : null,
    fileName: e.fileName ?? null,
    fileOwner: e.fileOwner ? e.fileOwner.toHexString() : null,
    targetUser: e.targetUser ? e.targetUser.toHexString() : null,
    targetEmail: e.targetEmail ?? null,
    ip: e.ip ?? null,
    userAgent: e.userAgent ?? null,
    meta: e.meta ?? {},
    requestId: e.requestId ?? null,
    createdAt: e.createdAt,
  };
}
