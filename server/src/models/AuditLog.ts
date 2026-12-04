import { Schema, model } from 'mongoose';
import type { InferSchemaType, HydratedDocument } from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_RESULTS } from '../config/constants';

export class AppendOnlyViolationError extends Error {
  constructor(operation: string) {
    super(`Audit log is append-only: "${operation}" is not allowed`);
    this.name = 'AppendOnlyViolationError';
  }
}

const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    /** Email at the time of the event, so entries stay readable after account changes. */
    actorEmail: { type: String, default: null },
    action: { type: String, enum: AUDIT_ACTIONS, required: true },
    file: { type: Schema.Types.ObjectId, ref: 'File', default: null },
    /** File name at the time of the event; kept after the file is deleted. */
    fileName: { type: String, default: null },
    /** Owner of the file at the time of the event, so owners see events on their files after deletion. */
    fileOwner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    targetUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    targetEmail: { type: String, default: null },
    result: { type: String, enum: AUDIT_RESULTS, required: true },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null, maxlength: 512 },
    /** Small structured context. Never tokens, keys, passwords or file contents. */
    meta: { type: Schema.Types.Mixed, default: {} },
    requestId: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' },
);

auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ file: 1, createdAt: -1 });
auditLogSchema.index({ fileOwner: 1, createdAt: -1 });
auditLogSchema.index({ targetUser: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, result: 1, createdAt: -1 });

/* Append-only enforcement at the model layer: block every update/delete path. */
const blockedQueryOps = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;

for (const op of blockedQueryOps) {
  auditLogSchema.pre(op, { document: false, query: true }, function () {
    throw new AppendOnlyViolationError(op);
  });
}
auditLogSchema.pre('deleteOne', { document: true, query: false }, function () {
  throw new AppendOnlyViolationError('deleteOne');
});
auditLogSchema.pre('save', function () {
  if (!this.isNew) throw new AppendOnlyViolationError('save (update)');
});
auditLogSchema.pre('bulkWrite', function () {
  throw new AppendOnlyViolationError('bulkWrite');
});

export type AuditLogAttrs = InferSchemaType<typeof auditLogSchema>;
export type AuditLogDocument = HydratedDocument<AuditLogAttrs>;
export const AuditLog = model('AuditLog', auditLogSchema);
