import type { Response } from 'express';
import type { Types } from 'mongoose';
import type { NotificationType } from '../config/constants';
import { Notification } from '../models/Notification';

type Id = string | Types.ObjectId;

/** In-process fan-out of live events to each user's open Server-Sent Events streams. */
export class NotificationHub {
  private readonly streams = new Map<string, Set<Response>>();

  subscribe(userId: string, res: Response): () => void {
    let set = this.streams.get(userId);
    if (!set) {
      set = new Set();
      this.streams.set(userId, set);
    }
    set.add(res);
    return () => {
      set.delete(res);
      if (set.size === 0) this.streams.delete(userId);
    };
  }

  publish(userId: string, event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.streams.get(userId) ?? []) res.write(payload);
  }

  /** Ends every stream of a user (account disabled, sessions revoked). */
  disconnect(userId: string): void {
    for (const res of this.streams.get(userId) ?? []) {
      res.write('event: signed-out\ndata: {}\n\n');
      res.end();
    }
    this.streams.delete(userId);
  }

  connectionCount(userId: string): number {
    return this.streams.get(userId)?.size ?? 0;
  }

  closeAll(): void {
    for (const set of this.streams.values()) for (const res of set) res.end();
    this.streams.clear();
  }
}

export interface NotifyInput {
  recipient: Id;
  type: NotificationType;
  message: string;
  file?: Id | null;
  actor?: Id | null;
}

/** Stores a notification for the recipient and pushes it live if they are connected. */
export async function notify(hub: NotificationHub, input: NotifyInput): Promise<void> {
  const doc = await Notification.create({
    recipient: input.recipient,
    type: input.type,
    message: input.message.slice(0, 500),
    file: input.file ?? null,
    actor: input.actor ?? null,
  });
  hub.publish(String(input.recipient), 'notification', doc.toJSON());
}
