import type { z } from 'zod';
import { Types } from 'mongoose';
import { AppError } from '../utils/AppError';

/** Parses untrusted input with a zod schema; ZodError becomes a 400 in the error handler. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

/** Every :id must be an ObjectId. Anything else is a 404, like an id the user cannot access. */
export function objectIdOr404(value: unknown, message = 'Not found'): string {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-fA-F]{24}$/.test(value) ||
    !Types.ObjectId.isValid(value)
  ) {
    throw AppError.notFound(message);
  }
  return value;
}
