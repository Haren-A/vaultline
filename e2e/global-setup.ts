import { execFileSync } from 'node:child_process';
import { production, SERVER_DIR, serverEnv } from './stack';

/** Every run starts from the documented demo state, created through the real upload path. */
export default function globalSetup(): void {
  if (process.env.E2E_SKIP_RESET === '1') return;
  const args = ['tsx', 'scripts/demo-reset.ts'];
  if (production) args.push('--force');
  execFileSync('npx', args, {
    cwd: SERVER_DIR,
    env: { ...process.env, ...serverEnv() },
    stdio: process.env.E2E_VERBOSE ? 'inherit' : 'pipe',
  });
}
