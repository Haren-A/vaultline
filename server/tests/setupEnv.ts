import { randomBytes } from 'node:crypto';

/** Deterministic, test-only configuration. Never points at a real database or storage folder. */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/never-used';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.MASTER_KEY = randomBytes(32).toString('base64');
process.env.MASTER_KEY_VERSION = '1';
delete process.env.MASTER_KEY_PREVIOUS;
process.env.JWT_ACCESS_SECRET = randomBytes(64).toString('base64url');
process.env.JWT_REFRESH_SECRET = randomBytes(64).toString('base64url');
process.env.LOG_LEVEL = 'silent';
process.env.COOKIE_SECURE = 'true';
// High limits by default so functional tests are not throttled; rate-limit tests lower them.
process.env.RATE_LIMIT_GLOBAL_MAX = '100000';
process.env.RATE_LIMIT_AUTH_MAX = '1000';
process.env.RATE_LIMIT_REGISTER_MAX = '1000';
process.env.RATE_LIMIT_UPLOAD_MAX = '1000';
process.env.RATE_LIMIT_LOOKUP_MAX = '1000';
