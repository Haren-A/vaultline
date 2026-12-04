import express from 'express';
import type { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import cookieParser from 'cookie-parser';
import type { AppContext } from './context';
import { genRequestId } from './middleware/requestId';
import { rejectMongoOperators } from './middleware/rejectMongoOperators';
import { createErrorHandler, notFoundHandler } from './middleware/error';
import { healthRouter } from './routes/health';
import { AppError } from './utils/AppError';
import { createLimiter, keys } from './middleware/rateLimit';
import { authRouter } from './routes/auth';
import { sessionsRouter } from './routes/sessions';
import { filesRouter } from './routes/files';
import { usersRouter } from './routes/users';
import { notificationsRouter } from './routes/notifications';
import { auditRouter } from './routes/audit';
import { adminRouter } from './routes/admin';
import { statsRouter } from './routes/stats';

export function createApp(ctx: AppContext): Express {
  const { config, logger, pingDb } = ctx;
  const app = express();

  app.disable('x-powered-by');
  // Number of trusted reverse-proxy hops; 0 means req.ip is the socket address.
  app.set('trust proxy', config.trustProxy);
  // Flat query strings only: ?a[b]=1 stays the string key "a[b]", never a nested object.
  app.set('query parser', 'simple');

  app.use(
    pinoHttp({
      logger,
      genReqId: genRequestId,
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
      },
    }),
  );

  // The API only serves JSON and file downloads, so its CSP denies everything.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
      strictTransportSecurity: config.isProduction,
    }),
  );

  const allowed = new Set(config.corsOrigins);
  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin and non-browser requests send no Origin header.
        if (!origin || allowed.has(origin)) return callback(null, true);
        return callback(new AppError(403, 'FORBIDDEN', 'Origin not allowed'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'Retry-After', 'Content-Disposition'],
      maxAge: 600,
    }),
  );

  app.use('/api/health', healthRouter({ pingDb }));

  app.use(
    '/api',
    createLimiter({
      name: 'global',
      windowMs: 15 * 60 * 1000,
      limit: config.rateLimits.global,
      key: keys.ip,
      message: 'Too many requests. Slow down and try again shortly.',
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(rejectMongoOperators);

  app.use('/api/auth', authRouter(ctx));
  app.use('/api/sessions', sessionsRouter(ctx));
  app.use('/api/files', filesRouter(ctx));
  app.use('/api/users', usersRouter(ctx));
  app.use('/api/notifications', notificationsRouter(ctx));
  app.use('/api/audit', auditRouter(ctx));
  app.use('/api/admin', adminRouter(ctx));
  app.use('/api/stats', statsRouter(ctx));

  app.use(notFoundHandler);
  app.use(createErrorHandler({ isProduction: config.isProduction }));
  return app;
}
