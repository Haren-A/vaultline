import type { Request } from 'express';

/** The request id assigned by pino-http (always a string from genRequestId). */
export function requestIdOf(req: Request): string | null {
  return typeof req.id === 'string' ? req.id : null;
}
