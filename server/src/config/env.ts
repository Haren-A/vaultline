import { z } from 'zod';
import { CRYPTO } from './constants';

const UNIT_SECONDS = new Map([
  ['s', 1],
  ['m', 60],
  ['h', 3600],
  ['d', 86400],
]);

/** Parses durations such as "15m", "7d", "30s", "2h" into seconds. */
export function parseDuration(value: string): number {
  const match = /^(\d+)\s*(s|m|h|d)$/.exec(value.trim());
  if (!match) throw new Error(`Invalid duration "${value}" (use e.g. 30s, 15m, 2h, 7d)`);
  const amount = Number(match[1]);
  const factor = UNIT_SECONDS.get(match[2] ?? '') ?? 0;
  return amount * factor;
}

const duration = z.string().refine(
  (v) => {
    try {
      return parseDuration(v) > 0;
    } catch {
      return false;
    }
  },
  { message: 'must be a duration such as 15m or 7d' },
);

const positiveInt = z.coerce.number().int().positive();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z
      .string()
      .min(1, 'is required')
      .refine((v) => /^mongodb(\+srv)?:\/\//.test(v), { message: 'must be a mongodb:// URI' }),
    CORS_ORIGINS: z
      .string()
      .min(1, 'is required')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url({ message: 'each origin must be a URL' })).min(1)),
    MASTER_KEY: z
      .string({ message: 'is required' })
      .min(1, 'is required')
      .pipe(
        z
          .string()
          .regex(/^[A-Za-z0-9+/]+={0,2}$/, { message: 'must be base64' })
          .refine((v) => Buffer.from(v, 'base64').length === CRYPTO.keyBytes, {
            message: `must decode to exactly ${CRYPTO.keyBytes} bytes`,
          }),
      ),
    MASTER_KEY_VERSION: positiveInt.default(1),
    /** Optional: the previous KEK, kept only while a rotation is in progress. */
    MASTER_KEY_PREVIOUS: z
      .string()
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(
        z
          .string()
          .regex(/^[A-Za-z0-9+/]+={0,2}$/, { message: 'must be base64' })
          .refine((v) => Buffer.from(v, 'base64').length === CRYPTO.keyBytes, {
            message: `must decode to exactly ${CRYPTO.keyBytes} bytes`,
          })
          .optional(),
      ),
    JWT_ACCESS_SECRET: z
      .string({ message: 'is required' })
      .min(64, 'must be at least 64 characters'),
    JWT_REFRESH_SECRET: z
      .string({ message: 'is required' })
      .min(64, 'must be at least 64 characters'),
    ACCESS_TOKEN_TTL: duration.default('15m'),
    REFRESH_TOKEN_TTL: duration.default('7d'),
    STORAGE_DIR: z.string().min(1).default('./storage'),
    MAX_FILE_SIZE_MB: positiveInt.max(1024).default(50),
    USER_QUOTA_MB: positiveInt.default(1024),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    RATE_LIMIT_GLOBAL_MAX: positiveInt.default(300),
    RATE_LIMIT_AUTH_MAX: positiveInt.default(5),
    RATE_LIMIT_REGISTER_MAX: positiveInt.default(10),
    RATE_LIMIT_UPLOAD_MAX: positiveInt.default(30),
    RATE_LIMIT_LOOKUP_MAX: positiveInt.default(30),
    /** The Security Lab attack simulator. Default: on, except in production. */
    ATTACK_LAB: z.enum(['on', 'off']).optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    message: 'must differ from JWT_ACCESS_SECRET',
    path: ['JWT_REFRESH_SECRET'],
  });

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  mongodbUri: string;
  corsOrigins: string[];
  masterKeyVersion: number;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  storageDir: string;
  maxFileSizeBytes: number;
  userQuotaBytes: number;
  trustProxy: number;
  cookieSecure: boolean;
  rateLimits: { global: number; auth: number; register: number; upload: number; lookup: number };
  logLevel: string;
  /** Whether POST /api/lab/attacks may run the attack simulator. */
  attackLab: boolean;
  /** Non-enumerable: never appears in JSON.stringify, spread or logs. */
  readonly masterKey: Buffer;
  /** Previous KEK (version masterKeyVersion - 1) during a rotation, if configured. */
  readonly masterKeyPrevious: Buffer | undefined;
  readonly jwtAccessSecret: string;
  readonly jwtRefreshSecret: string;
}

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvValidationError';
  }
}

/**
 * Validates the environment. Error messages name the variable and the rule,
 * never the value, so secrets cannot leak into startup logs.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'} ${i.message}`);
    throw new EnvValidationError(issues);
  }
  const e = parsed.data;
  const config = {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    mongodbUri: e.MONGODB_URI,
    corsOrigins: e.CORS_ORIGINS,
    masterKeyVersion: e.MASTER_KEY_VERSION,
    accessTokenTtlSeconds: parseDuration(e.ACCESS_TOKEN_TTL),
    refreshTokenTtlSeconds: parseDuration(e.REFRESH_TOKEN_TTL),
    storageDir: e.STORAGE_DIR,
    maxFileSizeBytes: e.MAX_FILE_SIZE_MB * 1024 * 1024,
    userQuotaBytes: e.USER_QUOTA_MB * 1024 * 1024,
    trustProxy: e.TRUST_PROXY,
    cookieSecure: e.COOKIE_SECURE,
    rateLimits: {
      global: e.RATE_LIMIT_GLOBAL_MAX,
      auth: e.RATE_LIMIT_AUTH_MAX,
      register: e.RATE_LIMIT_REGISTER_MAX,
      upload: e.RATE_LIMIT_UPLOAD_MAX,
      lookup: e.RATE_LIMIT_LOOKUP_MAX,
    },
    logLevel: e.LOG_LEVEL,
    attackLab: e.ATTACK_LAB ? e.ATTACK_LAB === 'on' : e.NODE_ENV !== 'production',
  } as AppConfig;

  const hidden = (value: unknown): PropertyDescriptor => ({
    value,
    enumerable: false,
    writable: false,
    configurable: false,
  });
  Object.defineProperties(config, {
    masterKey: hidden(Buffer.from(e.MASTER_KEY, 'base64')),
    masterKeyPrevious: hidden(
      e.MASTER_KEY_PREVIOUS ? Buffer.from(e.MASTER_KEY_PREVIOUS, 'base64') : undefined,
    ),
    jwtAccessSecret: hidden(e.JWT_ACCESS_SECRET),
    jwtRefreshSecret: hidden(e.JWT_REFRESH_SECRET),
  });
  return Object.freeze(config);
}

/** Builds a config with selected fields replaced (tests, scripts). Keeps secrets hidden. */
export function withOverrides(base: AppConfig, overrides: Partial<AppConfig>): AppConfig {
  const copy = { ...base, ...overrides };
  const hidden = (value: unknown): PropertyDescriptor => ({ value, enumerable: false });
  Object.defineProperties(copy, {
    masterKey: hidden(overrides.masterKey ?? base.masterKey),
    masterKeyPrevious: hidden(
      'masterKeyPrevious' in overrides ? overrides.masterKeyPrevious : base.masterKeyPrevious,
    ),
    jwtAccessSecret: hidden(base.jwtAccessSecret),
    jwtRefreshSecret: hidden(base.jwtRefreshSecret),
  });
  return Object.freeze(copy);
}
