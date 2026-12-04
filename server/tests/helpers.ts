import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import type { Express } from 'express';
import type { AppConfig } from '../src/config/env';
import { loadConfig, withOverrides } from '../src/config/env';
import { createLogger } from '../src/utils/logger';
import { createApp } from '../src/app';
import { createContext } from '../src/context';
import type { AppContext } from '../src/context';
import { SECURITY } from '../src/config/constants';
import { User } from '../src/models/User';

export const PASSWORD = 'correct-horse-battery-staple';

/** Connects this test file to its own database and empties it between files. */
export function useTestDatabase(): void {
  beforeAll(async () => {
    const base = readFileSync(path.join(__dirname, '.mongo-uri'), 'utf8').trim();
    const dbName = `t_${randomBytes(6).toString('hex')}`;
    await mongoose.connect(base.replace(/\/?(\?|$)/, `/${dbName}$1`));
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

export async function clearDatabase(): Promise<void> {
  // AuditLog blocks deleteMany by design, so tests drop the collection directly.
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export interface TestApp {
  app: Express;
  ctx: AppContext;
  cleanup: () => void;
}

/** Builds the real app with a fresh temporary storage folder. */
export async function buildTestApp(
  options: {
    production?: boolean;
    config?: Partial<AppConfig>;
    pingDb?: () => Promise<boolean>;
  } = {},
): Promise<TestApp> {
  const storageDir = mkdtempSync(path.join(tmpdir(), 'sfs-test-'));
  const base = loadConfig({
    ...process.env,
    NODE_ENV: options.production ? 'production' : 'test',
    STORAGE_DIR: storageDir,
  });
  const config = options.config ? withOverrides(base, options.config) : base;
  const ctx = await createContext(config, createLogger({ level: 'silent' }), {
    pingDb: options.pingDb ?? (() => Promise.resolve(true)),
  });
  return {
    app: createApp(ctx),
    ctx,
    cleanup: () => rmSync(storageDir, { recursive: true, force: true }),
  };
}

export interface Session {
  email: string;
  userId: string;
  accessToken: string;
  /** Raw "name=value" refresh cookie. */
  cookie: string;
  auth: { Authorization: string };
}

export function refreshCookieFrom(res: request.Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${SECURITY.refreshCookieName}=`));
  return line?.split(';')[0];
}

export async function registerUser(
  app: Express,
  email: string,
  password = PASSWORD,
): Promise<void> {
  const res = await request(app).post('/api/auth/register').send({ email, password });
  if (res.status !== 201)
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function login(app: Express, email: string, password = PASSWORD): Promise<Session> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200)
    throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const body = res.body as { accessToken: string; user: { id: string } };
  return {
    email,
    userId: body.user.id,
    accessToken: body.accessToken,
    cookie: refreshCookieFrom(res)!,
    auth: { Authorization: `Bearer ${body.accessToken}` },
  };
}

export async function createUser(
  app: Express,
  email: string,
  opts: { admin?: boolean } = {},
): Promise<Session> {
  await registerUser(app, email);
  if (opts.admin) await User.updateOne({ email }, { $set: { role: 'admin' } });
  return login(app, email);
}
