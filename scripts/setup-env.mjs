// npm run setup: creates server/.env from server/.env.example with freshly generated secrets.
// Safe to re-run: an existing server/.env is never overwritten.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'server', '.env');
if (existsSync(target)) {
  process.stdout.write('server/.env already exists; leaving it unchanged.\n');
  process.exit(0);
}
const secrets = {
  MASTER_KEY: randomBytes(32).toString('base64'),
  JWT_ACCESS_SECRET: randomBytes(64).toString('base64url'),
  JWT_REFRESH_SECRET: randomBytes(64).toString('base64url'),
};
let env = readFileSync(path.join(root, 'server', '.env.example'), 'utf8');
for (const [key, value] of Object.entries(secrets)) {
  env = env.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
}
writeFileSync(target, env, { mode: 0o600 });
process.stdout.write(
  'Created server/.env with a new master key and JWT secrets. Never commit it.\n',
);
