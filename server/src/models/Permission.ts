import { Schema, model } from 'mongoose';
import type { InferSchemaType, HydratedDocument } from 'mongoose';
import { PERMISSION_LEVELS } from '../config/constants';

const permissionSchema = new Schema(
  {
    file: { type: Schema.Types.ObjectId, ref: 'File', required: true },
    grantee: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    grantedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    level: { type: String, enum: PERMISSION_LEVELS, required: true },
    expiresAt: { type: Date, default: null },
    /** Set once the "share is about to expire" notification has been sent. */
    expiryNotifiedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: 'throw',
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

permissionSchema.index({ file: 1, grantee: 1 }, { unique: true });
permissionSchema.index({ grantee: 1, createdAt: -1 });
permissionSchema.index({ expiresAt: 1 }, { sparse: true });

export type PermissionAttrs = InferSchemaType<typeof permissionSchema>;
export type PermissionDocument = HydratedDocument<PermissionAttrs>;
export const Permission = model('Permission', permissionSchema);
