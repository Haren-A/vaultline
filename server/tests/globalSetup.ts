import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * One in-memory MongoDB for the whole run; each test file uses its own database on it.
 * If a mongod binary was extracted from the mongo:7 image (.mongo-bin/mongod), it is used so
 * tests run where the MongoDB download CDN is unreachable.
 * MONGODB_URI_TEST (e.g. a CI service container, server root without a database) skips both.
 */
export default async function globalSetup(): Promise<void> {
  const external = process.env.MONGODB_URI_TEST;
  if (external) {
    const root = new URL(external);
    root.pathname = '/';
    writeFileSync(path.join(__dirname, '.mongo-uri'), root.toString());
    return;
  }
  const local = path.resolve(__dirname, '../../.mongo-bin/mongod');
  if (!process.env.MONGOMS_SYSTEM_BINARY && existsSync(local))
    process.env.MONGOMS_SYSTEM_BINARY = local;
  const server = await MongoMemoryServer.create();
  (globalThis as { __MONGO__?: MongoMemoryServer }).__MONGO__ = server;
  writeFileSync(path.join(__dirname, '.mongo-uri'), server.getUri());
}
