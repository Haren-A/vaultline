import { rmSync } from 'node:fs';
import path from 'node:path';
import type { MongoMemoryServer } from 'mongodb-memory-server';

export default async function globalTeardown(): Promise<void> {
  await (globalThis as { __MONGO__?: MongoMemoryServer }).__MONGO__?.stop();
  rmSync(path.join(__dirname, '.mongo-uri'), { force: true });
}
