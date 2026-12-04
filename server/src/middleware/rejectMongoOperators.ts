import type { RequestHandler } from 'express';
import { AppError } from '../utils/AppError';
import { traceInputRejected } from '../services/cryptoTrace';

const MAX_DEPTH = 20;

/** True if any key at any depth contains "$" or "." (NoSQL operator injection). */
export function hasMongoOperatorKeys(value: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return true;
  if (Array.isArray(value)) return value.some((v) => hasMongoOperatorKeys(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key.includes('$') || key.includes('.')) return true;
      if (hasMongoOperatorKeys(child, depth + 1)) return true;
    }
  }
  return false;
}

export const rejectMongoOperators: RequestHandler = (req, _res, next) => {
  if (
    hasMongoOperatorKeys(req.body) ||
    hasMongoOperatorKeys(req.query) ||
    hasMongoOperatorKeys(req.params)
  ) {
    // traceInputRejected never throws; the 400 is sent once the trace is written.
    void traceInputRejected(req).then(() =>
      next(AppError.badRequest('Request contains forbidden keys')),
    );
    return;
  }
  next();
};
