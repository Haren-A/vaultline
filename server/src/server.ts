import 'dotenv/config';
import type { Server } from 'node:http';
import { loadConfig, EnvValidationError } from './config/env';
import { createLogger } from './utils/logger';
import { createApp } from './app';
import { createContext } from './context';
import { connectDb, disconnectDb } from './db';
import { FileModel } from './models/File';
import { cleanupOrphans } from './utils/storage';
import { startExpiryJob } from './services/expiry';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof EnvValidationError) {
      process.stderr.write(
        `${err.message}\n\nCopy server/.env.example to server/.env and fill it in.\n`,
      );
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger({ level: config.logLevel, pretty: config.nodeEnv === 'development' });
  await connectDb(config.mongodbUri);
  logger.info('connected to MongoDB');
  const ctx = await createContext(config, logger);

  const cleanup = await cleanupOrphans(ctx.storage, async (names) => {
    const known = await FileModel.find({ storedName: { $in: names } })
      .select('+storedName')
      .lean();
    return new Set(known.map((f) => f.storedName));
  });
  if (cleanup.tmpRemoved || cleanup.orphansRemoved)
    logger.warn(cleanup, 'removed orphaned upload files');

  const stopExpiryJob = startExpiryJob(ctx);
  const app = createApp(ctx);
  const server: Server = app.listen(config.port, () => {
    logger.info({ port: config.port }, 'API listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    stopExpiryJob();
    ctx.hub.closeAll();
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => {
      disconnectDb()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  process.stderr.write(
    `Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
