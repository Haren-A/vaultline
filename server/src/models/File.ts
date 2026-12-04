import { Schema, model } from 'mongoose';
import type { InferSchemaType, HydratedDocument } from 'mongoose';

/** Fields that hold key material or cipher parameters. Never sent to the client. */
export const FILE_CRYPTO_FIELDS = [
  'iv',
  'authTag',
  'wrappedKey',
  'wrapIv',
  'wrapTag',
  'storedName',
] as const;

const fileSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    originalName: { type: String, required: true, maxlength: 255 },
    /** "<uuid>.enc" inside STORAGE_DIR. Never derived from user input. */
    storedName: { type: String, required: true, unique: true, select: false },
    mimeType: { type: String, required: true },
    /** Plaintext size in bytes. */
    size: { type: Number, required: true, min: 0 },
    /** Ciphertext size on disk in bytes. */
    encryptedSize: { type: Number, required: true, min: 0 },
    /** SHA-256 of the plaintext, used by tests and the demo to prove byte-identical downloads. */
    sha256: { type: String, required: true, select: false },
    iv: { type: Buffer, required: true, select: false },
    authTag: { type: Buffer, required: true, select: false },
    wrappedKey: { type: Buffer, required: true, select: false },
    wrapIv: { type: Buffer, required: true, select: false },
    wrapTag: { type: Buffer, required: true, select: false },
    keyVersion: { type: Number, required: true, min: 1 },
    /** Plaintext bytes per encrypted chunk (see crypto/fileCipher.ts). */
    chunkSize: { type: Number, required: true, min: 1024 },
    lastIntegrityCheckAt: { type: Date, default: null },
    integrityStatus: { type: String, enum: ['OK', 'FAILED', 'UNCHECKED'], default: 'UNCHECKED' },
  },
  {
    timestamps: true,
    strict: 'throw',
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        delete ret.sha256;
        for (const field of FILE_CRYPTO_FIELDS) Reflect.deleteProperty(ret, field);
        return ret;
      },
    },
  },
);

fileSchema.index({ owner: 1, createdAt: -1 });
fileSchema.index({ owner: 1, originalName: 1 });

export type FileAttrs = InferSchemaType<typeof fileSchema>;
export type FileDocument = HydratedDocument<FileAttrs>;
export const FileModel = model('File', fileSchema);
