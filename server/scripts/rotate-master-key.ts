/*
 * npm run key:rotate — re-wraps every file's data key under a new master key. File contents are not
 * re-encrypted. Safe to re-run: files already on the new version are skipped.
 *
 *   --write-env   update server/.env (MASTER_KEY, MASTER_KEY_VERSION, MASTER_KEY_PREVIOUS)
 *   NEW_MASTER_KEY=<base64> to supply the new key instead of generating one.
 */
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rotateMasterKey } from '../src/crypto/keyRotation';
import { c, fail, out, withContext } from './lib';

async function main() {
  const writeEnv = process.argv.includes('--write-env');
  const supplied = process.env.NEW_MASTER_KEY;
  const newKey = supplied ? Buffer.from(supplied, 'base64') : randomBytes(32);
  if (newKey.length !== 32) fail('NEW_MASTER_KEY must be 32 bytes, base64-encoded.');

  await withContext(async (ctx, config) => {
    const newVersion = config.masterKeyVersion + 1;
    out(`Rotating master key v${config.masterKeyVersion} → v${newVersion} …`);
    const report = await rotateMasterKey({ oldRing: ctx.keyRing, newKey, newVersion });
    out(
      `${c.green('✔')} re-wrapped ${report.rewrapped}, already current ${report.alreadyCurrent}, failed ${report.failed.length}`,
    );
    for (const f of report.failed) out(`  ${c.red('✖')} ${f.id}: ${f.reason}`);
    if (report.failed.length) process.exitCode = 1;

    const lines = {
      MASTER_KEY: newKey.toString('base64'),
      MASTER_KEY_VERSION: String(newVersion),
      MASTER_KEY_PREVIOUS: config.masterKey.toString('base64'),
    };
    if (writeEnv) {
      const envPath = path.resolve('.env');
      const pending = new Map(Object.entries(lines));
      const kept = (await readFile(envPath, 'utf8')).split('\n').map((line) => {
        const name = line.split('=')[0] ?? '';
        const value = pending.get(name);
        if (value === undefined) return line;
        pending.delete(name);
        return `${name}=${value}`;
      });
      while (kept.at(-1) === '') kept.pop();
      for (const [k, v] of pending) kept.push(`${k}=${v}`);
      await writeFile(envPath, `${kept.join('\n')}\n`, { mode: 0o600 });
      out(`${c.green('✔')} Updated ${envPath}. Restart the API to use key v${newVersion}.`);
    } else {
      out();
      out(c.yellow('Put these in server/.env (keep them secret), then restart the API:'));
      for (const [k, v] of Object.entries(lines)) out(`  ${k}=${v}`);
    }
    out(c.dim('MASTER_KEY_PREVIOUS can be removed once every file reports the new version.'));
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
