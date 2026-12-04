import 'express-serve-static-core';
import type { Role } from './config/constants';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by pino-http from genRequestId. */
    id: string | number | object;
    /** Set by requireAuth. */
    auth?: { userId: string; email: string; role: Role; sessionId: string };
  }
}
