// G11: no secrets in the repository.
// 1. .env files are ignored by git and none is tracked.
// 2. gitleaks scans the working tree when it is installed (CI always has it).
// 3. Without gitleaks, a built-in scan checks every file git would commit for key-shaped values.
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const problems = [];

// 1. .env handling
const ignored = git('check-ignore', '-q', 'server/.env');
if (ignored.status !== 0)
  problems.push('server/.env is not ignored by git (.gitignore must list .env).');
const tracked = git('ls-files').stdout.split('\n').filter(Boolean);
for (const f of tracked) {
  if (/(^|\/)\.env(\..+)?$/.test(f) && !f.endsWith('.env.example'))
    problems.push(`${f} is tracked by git.`);
}

// 2. gitleaks, if available
const version = spawnSync('gitleaks', ['version'], { encoding: 'utf8' });
let scanner = 'built-in pattern scan (gitleaks not installed locally; CI runs gitleaks)';
if (version.status === 0) {
  scanner = `gitleaks ${version.stdout.trim()}`;
  const run = spawnSync('gitleaks', ['dir', '.', '--no-banner', '--redact', '--exit-code', '1'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (run.status !== 0) problems.push('gitleaks reported findings (see above).');
} else {
  // 3. Fallback: files git would commit (tracked + untracked, minus ignored).
  const candidates = git('ls-files', '--cached', '--others', '--exclude-standard')
    .stdout.split('\n')
    .filter(Boolean);
  const rules = [
    ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
    ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
    ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
    ['Slack token', /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/],
    ['Stripe key', /\bsk_live_[A-Za-z0-9]{20,}\b/],
    ['MongoDB URI with password', /mongodb(?:\+srv)?:\/\/[^\s:/@]+:[^\s@/]{6,}@/],
    // A secret-looking variable assigned a long literal (base64/hex), e.g. MASTER_KEY=… or jwtSecret: '…'
    [
      'secret assignment',
      /\b(?:MASTER_KEY|JWT_[A-Z_]*SECRET|SECRET|API_KEY|PASSWORD|TOKEN)\s*[=:]\s*['"]?[A-Za-z0-9+/=_-]{32,}['"]?/,
    ],
  ];
  for (const file of candidates) {
    if (
      /\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip|lock)$/i.test(file) ||
      file.endsWith('package-lock.json')
    )
      continue;
    const full = path.join(root, file);
    let text;
    try {
      if (statSync(full).size > 2_000_000) continue;
      text = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    text.split('\n').forEach((line, i) => {
      for (const [name, re] of rules)
        if (re.test(line)) problems.push(`${file}:${i + 1} looks like a ${name}.`);
    });
  }
}

process.stdout.write(`Secret scan: ${scanner}\n`);
if (problems.length) {
  process.stdout.write(
    `\n${problems.map((p) => `  ✖ ${p}`).join('\n')}\n\n${problems.length} problem(s) found.\n`,
  );
  process.exit(1);
}
process.stdout.write('No secrets found. .env is ignored and untracked.\n');
