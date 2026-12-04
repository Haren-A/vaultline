import { mkdir, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';

const STORED_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.enc$/;

export interface StorageDirs {
  root: string;
  tmp: string;
}

/** Creates STORAGE_DIR and STORAGE_DIR/tmp with owner-only permissions. */
export async function ensureStorageDirs(storageDir: string): Promise<StorageDirs> {
  const root = path.resolve(storageDir);
  const tmp = path.join(root, 'tmp');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- path comes from validated config
  await mkdir(tmp, { recursive: true, mode: 0o700 });
  return { root, tmp };
}

export class UnsafePathError extends Error {
  constructor() {
    super('Resolved path escapes the storage directory');
    this.name = 'UnsafePathError';
  }
}

/**
 * Resolves a server-generated stored name ("<uuid>.enc") inside a directory and asserts the
 * result cannot escape it. User-supplied names never reach this function.
 */
export function safeStoragePath(dir: string, storedName: string): string {
  if (!STORED_NAME.test(storedName)) throw new UnsafePathError();
  const base = path.resolve(dir);
  const resolved = path.resolve(base, storedName);
  if (path.dirname(resolved) !== base) throw new UnsafePathError();
  return resolved;
}

export function isStoredName(name: string): boolean {
  return STORED_NAME.test(name);
}

/**
 * Startup cleanup: removes partial uploads in tmp/ and ciphertext files without a database
 * record (left behind by a crash between rename and commit). Returns what was removed.
 */
export async function cleanupOrphans(
  dirs: StorageDirs,
  knownStoredNames: (names: string[]) => Promise<Set<string>>,
): Promise<{ tmpRemoved: number; orphansRemoved: number }> {
  let tmpRemoved = 0;
  let orphansRemoved = 0;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- validated config path
  for (const name of await readdir(dirs.tmp)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- entries of our own tmp dir
    await unlink(path.join(dirs.tmp, path.basename(name))).catch(() => undefined);
    tmpRemoved += 1;
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- validated config path
  const candidates = (await readdir(dirs.root)).filter(isStoredName);
  const known = await knownStoredNames(candidates);
  for (const name of candidates) {
    if (!known.has(name)) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- validated stored name
      await unlink(safeStoragePath(dirs.root, name)).catch(() => undefined);
      orphansRemoved += 1;
    }
  }
  return { tmpRemoved, orphansRemoved };
}
