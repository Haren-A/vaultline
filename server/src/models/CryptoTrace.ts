import { Schema, model } from 'mongoose';
import type { InferSchemaType } from 'mongoose';

export const TRACE_KINDS = [
  'PASSWORD_HASHED',
  'SIGNED_IN',
  'SESSION_ROTATED',
  'TOKEN_REUSE_DETECTED',
  'FILE_ENCRYPTED',
  'FILE_DECRYPTED',
  'INTEGRITY_FAILED',
  'ACCESS_CHECK_FAILED',
  'SIGN_IN_FAILED',
  'UPLOAD_REJECTED',
  'SHARE_GRANTED',
  'SHARE_CHANGED',
  'SHARE_REVOKED',
  'TOKEN_REJECTED',
  'ROLE_CHECK_FAILED',
  'INPUT_REJECTED',
] as const;
export type TraceKind = (typeof TRACE_KINDS)[number];

/**
 * Low-level record of what the cryptography did, for the Security Lab "Crypto log".
 * Only values that are safe to publish are stored: algorithms, parameters, IVs, salts, auth tags,
 * wrapped (encrypted) keys and truncated SHA-256 fingerprints. Never a key, password, token or
 * file content. Entries expire after 7 days.
 */
const traceSchema = new Schema(
  {
    kind: { type: String, enum: TRACE_KINDS, required: true },
    title: { type: String, required: true, maxlength: 200 },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorEmail: { type: String, default: null },
    file: { type: Schema.Types.ObjectId, ref: 'File', default: null },
    fileName: { type: String, default: null },
    fileOwner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    steps: [
      {
        _id: false,
        label: { type: String, required: true, maxlength: 120 },
        value: { type: String, required: true, maxlength: 600 },
        note: { type: String, default: null, maxlength: 300 },
      },
    ],
    durationMs: { type: Number, default: null },
    requestId: { type: String, default: null },
    ip: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' },
);

traceSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });
traceSchema.index({ actor: 1, createdAt: -1 });
traceSchema.index({ fileOwner: 1, createdAt: -1 });
traceSchema.index({ file: 1, createdAt: -1 });

export type CryptoTraceAttrs = InferSchemaType<typeof traceSchema>;
export const CryptoTrace = model('CryptoTrace', traceSchema);
