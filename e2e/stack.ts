import { createHash } from 'node:crypto';
import path from 'node:path';

/**
 * The isolated stack the end-to-end suite runs against: its own API port, client port, database
 * and storage folder, so a test run never touches the development data.
 *
 * E2E_EXTERNAL=1 skips starting servers and targets an already running stack instead
 * (E2E_BASE_URL / E2E_API_URL, default the normal dev ports). demo:rehearse uses that mode.
 */
export const ROOT = path.resolve(import.meta.dirname, '..');
export const SERVER_DIR = path.join(ROOT, 'server');
export const CLIENT_DIR = path.join(ROOT, 'client');

export const external = process.env.E2E_EXTERNAL === '1';
export const production = process.env.E2E_PROD === '1';

const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const CLIENT_PORT = Number(process.env.E2E_CLIENT_PORT ?? 5174);

export const baseURL =
  process.env.E2E_BASE_URL ??
  (external ? 'http://localhost:5173' : `http://localhost:${CLIENT_PORT}`);
export const apiURL =
  process.env.E2E_API_URL ?? (external ? 'http://localhost:4000' : `http://localhost:${API_PORT}`);

/** Deterministic, test-only secrets derived at runtime (never valid anywhere else). */
const derive = (label: string, encoding: 'base64' | 'base64url', bytes = 32) =>
  createHash('sha512')
    .update(`vaultline-e2e-only:${label}`)
    .digest()
    .subarray(0, bytes)
    .toString(encoding);

/** Environment for the API server and for demo:reset in isolated mode. */
export function serverEnv(): Record<string, string> {
  if (external) return {};
  return {
    NODE_ENV: production ? 'production' : 'development',
    PORT: String(API_PORT),
    MONGODB_URI: process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/vaultline_e2e',
    CORS_ORIGINS: baseURL,
    MASTER_KEY: process.env.E2E_MASTER_KEY ?? derive('master', 'base64'),
    MASTER_KEY_VERSION: '1',
    JWT_ACCESS_SECRET: derive('access', 'base64url', 64),
    JWT_REFRESH_SECRET: derive('refresh', 'base64url', 64),
    STORAGE_DIR: './storage-e2e',
    // Every browser context shares 127.0.0.1; the auth limiter (per IP + email) keeps its real value.
    RATE_LIMIT_GLOBAL_MAX: '100000',
    RATE_LIMIT_UPLOAD_MAX: '1000',
    RATE_LIMIT_LOOKUP_MAX: '1000',
    RATE_LIMIT_REGISTER_MAX: '1000',
    LOG_LEVEL: 'warn',
  };
}
