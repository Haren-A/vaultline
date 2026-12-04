// Runs the quality gates in order and stops at the first failure.
// G1 (npm ci) is the install step before this; set VERIFY_SKIP_E2E=1 to skip the browser gates.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const browserGates =
  process.env.VERIFY_SKIP_E2E === '1'
    ? []
    : [
        {
          id: 'G7',
          name: 'End-to-end E1–E13',
          cwd: 'e2e',
          cmd: [
            'npx',
            'playwright',
            'test',
            '--project=chromium',
            '--project=rehearse',
            '--grep-invert',
            'T30',
          ],
        },
        { id: 'G8', name: 'Accessibility', cwd: 'e2e', cmd: ['npm', 'run', 'test:a11y'] },
      ];

const gates = [
  { id: 'G2', name: 'Token contrast', cwd: '.', cmd: ['node', 'scripts/check-contrast.mjs'] },
  { id: 'G2', name: 'Lint (server)', cwd: 'server', cmd: ['npm', 'run', 'lint'] },
  { id: 'G2', name: 'Lint (client)', cwd: 'client', cmd: ['npm', 'run', 'lint'] },
  { id: 'G2', name: 'Formatting (Prettier)', cwd: '.', cmd: ['npx', 'prettier', '--check', '.'] },
  { id: 'G3', name: 'Types (server)', cwd: 'server', cmd: ['npm', 'run', 'typecheck'] },
  { id: 'G3', name: 'Types (client)', cwd: 'client', cmd: ['npm', 'run', 'typecheck'] },
  { id: 'G3', name: 'Types (e2e)', cwd: 'e2e', cmd: ['npm', 'run', 'typecheck'] },
  { id: 'G4', name: 'Tests (server)', cwd: 'server', cmd: ['npm', 'test'] },
  { id: 'G4', name: 'Tests (client)', cwd: 'client', cmd: ['npm', 'test'] },
  {
    id: 'G5',
    name: 'Coverage (server)',
    cwd: 'server',
    cmd: ['npm', 'run', 'test:coverage', '--', '--silent'],
  },
  { id: 'G5', name: 'Coverage (client)', cwd: 'client', cmd: ['npm', 'run', 'test:coverage'] },
  { id: 'G6', name: 'Security T01–T34', cwd: 'server', cmd: ['npm', 'run', 'test:security'] },
  ...browserGates,
  { id: 'G9', name: 'Build (server)', cwd: 'server', cmd: ['npm', 'run', 'build'] },
  { id: 'G9', name: 'Build (client)', cwd: 'client', cmd: ['npm', 'run', 'build'] },
  {
    id: 'G10',
    name: 'Audit (server)',
    cwd: 'server',
    cmd: ['npm', 'audit', '--omit=dev', '--audit-level=high'],
  },
  {
    id: 'G10',
    name: 'Audit (client)',
    cwd: 'client',
    cmd: ['npm', 'audit', '--omit=dev', '--audit-level=high'],
  },
  { id: 'G11', name: 'Secrets', cwd: '.', cmd: ['node', 'scripts/check-secrets.mjs'] },
];

const results = [];
for (const gate of gates) {
  process.stdout.write(`\n▶ ${gate.id} ${gate.name}\n`);
  const started = Date.now();
  const run = spawnSync(gate.cmd[0], gate.cmd.slice(1), {
    cwd: path.join(root, gate.cwd),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const ok = run.status === 0;
  results.push({ ...gate, ok, seconds });
  if (!ok) break;
}

process.stdout.write('\nGate summary\n');
for (const r of results) {
  process.stdout.write(
    `  ${r.ok ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name.padEnd(22)} ${r.seconds}s\n`,
  );
}
const failed = results.find((r) => !r.ok);
if (failed) {
  process.stdout.write(`\nStopped at ${failed.id} ${failed.name}.\n`);
  process.exit(1);
}
process.stdout.write(`\nAll ${results.length} gate steps passed.\n`);
