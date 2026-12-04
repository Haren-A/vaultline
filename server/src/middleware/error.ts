import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('Route not found'));
};

interface ErrorBody {
  error: { code: string; message: string; requestId?: string; details?: unknown; stack?: string };
}

/**
 * Central error handler. Every error leaves as {error:{code,message}}. Unknown errors become a
 * generic 500; stack traces are only included outside production.
 */
export function createErrorHandler(options: { isProduction: boolean }): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    let status = 500;
    let body: ErrorBody;
    const requestId = typeof req.id === 'string' ? req.id : undefined;

    if (err instanceof AppError) {
      status = err.status;
      body = { error: { code: err.code, message: err.message, requestId } };
      if (err.details !== undefined) body.error.details = err.details;
    } else if (err instanceof ZodError) {
      status = 400;
      body = {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Some fields are invalid',
          requestId,
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      };
    } else if (isBodyParserError(err)) {
      status = err.status;
      body = {
        error: {
          code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
          message: status === 413 ? 'Request body is too large' : 'Malformed request body',
          requestId,
        },
      };
    } else {
      body = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId } };
    }

    if (status >= 500) {
      req.log?.error({ err }, 'request failed');
      if (!options.isProduction && err instanceof Error) body.error.stack = err.stack;
    }
    res.status(status).json(body);
  };
}

function isBodyParserError(err: unknown): err is { status: number; type: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number' &&
    (err as { status: number }).status < 500
  );
}
