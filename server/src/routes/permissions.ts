import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { PERMISSION_LEVELS } from '../config/constants';
import { Permission } from '../models/Permission';
import { User } from '../models/User';
import { fileLocals, loadOwnedFile } from '../middleware/fileAccess';
import type { FileLocals } from '../middleware/fileAccess';
import { objectIdOr404, parse } from '../middleware/validate';
import { actorOf, recordAudit } from '../services/audit';
import { recordTrace } from '../services/cryptoTrace';
import { notify } from '../services/notifications';
import { AppError } from '../utils/AppError';

const futureDate = z.coerce
  .date({ message: 'Choose a valid date' })
  .refine((d) => d.getTime() > Date.now() + 60_000, { message: 'The expiry must be in the future' })
  .refine((d) => d.getTime() < Date.now() + 366 * 24 * 3600 * 1000, {
    message: 'Choose a date within a year',
  });

const grantSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: 'Enter a valid email address' })),
  level: z.enum(PERMISSION_LEVELS),
  expiresAt: futureDate.nullable().optional(),
});
const updateSchema = z
  .object({
    level: z.enum(PERMISSION_LEVELS).optional(),
    expiresAt: futureDate.nullable().optional(),
  })
  .refine((v) => v.level !== undefined || v.expiresAt !== undefined, {
    message: 'Nothing to update',
  });

const levelText = (level: string) => (level === 'DOWNLOAD' ? 'can download' : 'can view');

type ShareTraceKind = 'SHARE_GRANTED' | 'SHARE_CHANGED' | 'SHARE_REVOKED';

/** Trace for a sharing change: what the permission record now says, and why no key moves. */
async function traceShare(
  req: Request,
  file: FileLocals['file'],
  kind: ShareTraceKind,
  grantee: { email: string },
  perm: { level: string; expiresAt?: Date | null } | null,
): Promise<void> {
  const fileId = String(file._id);
  const record = perm
    ? `{ file: "${fileId}", grantee: "${grantee.email}", level: "${perm.level}", expiresAt: ${perm.expiresAt ? `"${perm.expiresAt.toISOString()}"` : 'null'} }`
    : `{ file: "${fileId}", grantee: "${grantee.email}" } deleted`;
  const title =
    kind === 'SHARE_GRANTED'
      ? `Shared ${file.originalName} with ${grantee.email} (${perm?.level})`
      : kind === 'SHARE_CHANGED'
        ? `Changed ${grantee.email}’s access to ${file.originalName} (${perm?.level})`
        : `Revoked ${grantee.email}’s access to ${file.originalName}`;
  await recordTrace(
    {
      kind,
      title,
      actor: actorOf(req),
      file: { id: file._id, name: file.originalName, owner: file.owner },
      steps: [
        {
          label: '1. Ownership checked',
          value: `FileModel.findOne({ _id: "${fileId}", owner: "${req.auth!.userId}" }) → match`,
          note: 'Only the owner can share, change or revoke. Anyone else gets the same 404 as a missing file.',
        },
        {
          label: kind === 'SHARE_REVOKED' ? '2. Permission removed' : '2. Permission record',
          value: record,
        },
        {
          label: '3. Encryption unchanged',
          value: `No key is copied or re-encrypted. The file stays under its own data key, wrapped only by master key v${file.keyVersion}.`,
          note: 'Access is a database row, not a key handed to the other person, so it can be taken away at any moment.',
        },
        {
          label: '4. Takes effect',
          value:
            kind === 'SHARE_REVOKED'
              ? `On ${grantee.email}’s very next request: the permission lookup finds nothing → 404`
              : `${grantee.email} ${levelText(perm!.level)}${perm!.expiresAt ? ` until ${perm!.expiresAt.toISOString().slice(0, 10)}` : ''}; checked again on every request`,
          note: 'Permissions are never stored in the access token, so there is nothing to wait for.',
        },
      ],
    },
    req,
  );
}

function serialize(
  p: { _id: unknown; level: string; expiresAt?: Date | null; createdAt?: Date; updatedAt?: Date },
  grantee: { _id: unknown; email: string },
) {
  return {
    id: String(p._id),
    level: p.level,
    expiresAt: p.expiresAt ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    expired: Boolean(p.expiresAt && p.expiresAt.getTime() <= Date.now()),
    grantee: { id: String(grantee._id), email: grantee.email },
  };
}

/** Mounted at /api/files/:id/permissions. Every route is owner-only (loadOwnedFile). */
export function permissionsRouter(ctx: AppContext): Router {
  const router = Router({ mergeParams: true });
  router.use(loadOwnedFile(ctx));

  router.get('/', async (_req, res) => {
    const { file } = fileLocals(res);
    const perms = await Permission.find({ file: file._id })
      .sort({ createdAt: 1 })
      .populate<{ grantee: { _id: unknown; email: string } | null }>('grantee', 'email')
      .lean();
    res.json({ items: perms.filter((p) => p.grantee).map((p) => serialize(p, p.grantee!)) });
  });

  router.post('/', async (req, res) => {
    const { file } = fileLocals(res);
    const input = parse(grantSchema, req.body);
    const grantee = await User.findOne({ email: input.email, status: 'active' })
      .select('email')
      .lean();
    if (!grantee)
      throw new AppError(404, 'NOT_FOUND', 'No active account uses that email.', [
        { path: 'email', message: 'No active account uses that email.' },
      ]);
    if (String(grantee._id) === req.auth!.userId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'You already own this file.', [
        { path: 'email', message: 'You already own this file.' },
      ]);
    }
    const existing = await Permission.findOne({ file: file._id, grantee: grantee._id }).lean();
    if (existing) {
      throw new AppError(
        409,
        'CONFLICT',
        `${grantee.email} already has access. Change their permission instead.`,
      );
    }
    const perm = await Permission.create({
      file: file._id,
      grantee: grantee._id,
      grantedBy: req.auth!.userId,
      level: input.level,
      expiresAt: input.expiresAt ?? null,
    });
    const auditFile = { id: file._id, name: file.originalName, owner: file.owner };
    await recordAudit(
      {
        action: 'SHARE_GRANT',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: auditFile,
        target: { id: grantee._id, email: grantee.email },
        meta: { level: input.level, expiresAt: input.expiresAt?.toISOString() ?? null },
      },
      req,
    );
    await traceShare(req, file, 'SHARE_GRANTED', grantee, perm);
    await notify(ctx.hub, {
      recipient: grantee._id,
      type: 'SHARE_RECEIVED',
      file: file._id,
      actor: req.auth!.userId,
      message: `${req.auth!.email} shared ${file.originalName} with you (${levelText(input.level)})`,
    });
    res.status(201).json({ permission: serialize(perm.toObject(), grantee) });
  });

  router.patch('/:pid', async (req, res) => {
    const { file } = fileLocals(res);
    const pid = objectIdOr404(req.params.pid, 'Permission not found');
    const input = parse(updateSchema, req.body);
    const update: Record<string, unknown> = {};
    if (input.level) update.level = input.level;
    if (input.expiresAt !== undefined) {
      update.expiresAt = input.expiresAt;
      update.expiryNotifiedAt = null;
    }
    const perm = await Permission.findOneAndUpdate(
      { _id: pid, file: file._id },
      { $set: update },
      { new: true },
    )
      .populate<{ grantee: { _id: unknown; email: string } }>('grantee', 'email')
      .lean();
    if (!perm) throw AppError.notFound('Permission not found');
    await recordAudit(
      {
        action: 'SHARE_UPDATE',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: file._id, name: file.originalName, owner: file.owner },
        target: { id: perm.grantee._id as string, email: perm.grantee.email },
        meta: { level: perm.level, expiresAt: perm.expiresAt?.toISOString() ?? null },
      },
      req,
    );
    await traceShare(req, file, 'SHARE_CHANGED', perm.grantee, perm);
    await notify(ctx.hub, {
      recipient: perm.grantee._id as string,
      type: 'PERMISSION_CHANGED',
      file: file._id,
      actor: req.auth!.userId,
      message: `${req.auth!.email} changed your access to ${file.originalName}: you ${levelText(perm.level)}${perm.expiresAt ? ` until ${perm.expiresAt.toISOString().slice(0, 10)}` : ''}`,
    });
    res.json({ permission: serialize(perm, perm.grantee) });
  });

  router.delete('/:pid', async (req, res) => {
    const { file } = fileLocals(res);
    const pid = objectIdOr404(req.params.pid, 'Permission not found');
    const perm = await Permission.findOneAndDelete({ _id: pid, file: file._id })
      .populate<{ grantee: { _id: unknown; email: string } }>('grantee', 'email')
      .lean();
    if (!perm) throw AppError.notFound('Permission not found');
    await recordAudit(
      {
        action: 'SHARE_REVOKE',
        result: 'ALLOWED',
        actor: actorOf(req),
        file: { id: file._id, name: file.originalName, owner: file.owner },
        target: { id: perm.grantee._id as string, email: perm.grantee.email },
      },
      req,
    );
    await traceShare(req, file, 'SHARE_REVOKED', perm.grantee, null);
    await notify(ctx.hub, {
      recipient: perm.grantee._id as string,
      type: 'ACCESS_REVOKED',
      file: file._id,
      actor: req.auth!.userId,
      message: `${req.auth!.email} revoked your access to ${file.originalName}`,
    });
    res.status(204).end();
  });

  return router;
}
