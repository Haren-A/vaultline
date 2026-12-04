import type { Logger } from 'pino';
import type { AppConfig } from './config/env';
import type { KeyRing } from './crypto/envelope';
import type { StorageDirs } from './utils/storage';
import type { NotificationHub } from './services/notifications';

/** Everything a request handler needs, created once at startup (or per test). */
export interface AppContext {
  config: AppConfig;
  logger: Logger;
  keyRing: KeyRing;
  storage: StorageDirs;
  hub: NotificationHub;
  pingDb: () => Promise<boolean>;
}

import { createKeyRing } from './crypto/envelope';
import { ensureStorageDirs } from './utils/storage';
import { NotificationHub as Hub } from './services/notifications';
import { pingDb as defaultPingDb } from './db';

export async function createContext(
  config: AppConfig,
  logger: Logger,
  overrides: Partial<Pick<AppContext, 'pingDb' | 'hub'>> = {},
): Promise<AppContext> {
  return {
    config,
    logger,
    keyRing: createKeyRing(
      { version: config.masterKeyVersion, key: config.masterKey },
      config.masterKeyPrevious,
    ),
    storage: await ensureStorageDirs(config.storageDir),
    hub: overrides.hub ?? new Hub(),
    pingDb: overrides.pingDb ?? defaultPingDb,
  };
}
