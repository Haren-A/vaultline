import { Schema, model } from 'mongoose';
import type { InferSchemaType, HydratedDocument } from 'mongoose';
import { NOTIFICATION_TYPES, SECURITY } from '../config/constants';

const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    file: { type: Schema.Types.ObjectId, ref: 'File', default: null },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    message: { type: String, required: true, maxlength: 500 },
    readAt: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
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

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: SECURITY.notificationTtlDays * 24 * 60 * 60 },
);

export type NotificationAttrs = InferSchemaType<typeof notificationSchema>;
export type NotificationDocument = HydratedDocument<NotificationAttrs>;
export const Notification = model('Notification', notificationSchema);
