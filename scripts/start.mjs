// npm start (or double-click START.bat on Windows): does everything needed to run Vaultline.
//  1. makes sure MongoDB is running (starts the Docker container if needed),
//  2. creates server/.env the first time,
//  3. installs packages when they're missing or out of date,
//  4. starts the API and the website, and opens the browser.
// Every step explains itself in plain words, and says exactly what to do if something is missing.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = 'http://localhost:5173';
const API_HEALTH = 'http://localhost:4000/api/health';
const isWindows = process.platform === 'win32';

const say = (msg = '') => process.stdout.write(`${msg}\n`);
const step = (n, msg) => say(`\n[${n}/5] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stopWith(lines) {
  say('');
  say('------------------------------------------------------------');
  for (const line of lines) say(`  ${line}`);
  say('------------------------------------------------------------');
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: root, shell: true, stdio: 'inherit', ...opts });
}

function quiet(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, shell: true, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(1500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  const [cmd, args] = isWindows
    ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, shell: false }).on('error', () => {});
}

/** True when node_modules is missing or doesn't match package-lock.json. */
function needsInstall(dir) {
  const lockFile = path.join(root, dir, 'package-lock.json');
  const installed = path.join(root, dir, 'node_modules', '.package-lock.json');
  if (!existsSync(installed)) return true;
  try {
    const want = JSON.parse(readFileSync(lockFile, 'utf8')).packages ?? {};
    const have = JSON.parse(readFileSync(installed, 'utf8')).packages ?? {};
    return Object.entries(want).some(
      ([key, meta]) =>
        key !== '' && !meta.optional && !meta.peer && have[key]?.version !== meta.version,
    );
  } catch {
    return true;
  }
}

async function main() {
  say('Starting Vaultline…');

  // 0. Node version
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) {
    stopWith([
      `Your Node.js is version ${process.versions.node}. Vaultline needs version 20 or newer.`,
      'Install the "LTS" version from https://nodejs.org, then run START again.',
    ]);
  }

  // Already running? Just open it.
  if ((await reachable(API_HEALTH)) && (await reachable(WEB))) {
    say(`\nVaultline is already running. Opening ${WEB}`);
    openBrowser(WEB);
    return;
  }

  // 1. MongoDB
  step(1, 'Checking the database (MongoDB)…');
  if (await portOpen(27017)) {
    say('      MongoDB is running.');
  } else {
    if (!quiet('docker', ['info']).ok) {
      stopWith([
        'The database is not running, and Docker Desktop is not open.',
        '',
        '  1. Open Docker Desktop (from the Start menu).',
        '  2. Wait until it says "Engine running" (bottom-left).',
        '  3. Run START again.',
      ]);
    }
    say('      Starting the database container…');
    let started = quiet('docker', ['start', 'securefiles-mongo']).ok;
    if (!started) {
      say('      First run: creating the database container (downloads MongoDB once)…');
      started = run('docker', ['compose', 'up', '-d', 'mongo']).status === 0;
    }
    if (!started) {
      stopWith([
        'Docker could not start the database container.',
        'Send a screenshot of the lines above and it can be fixed.',
      ]);
    }
    for (let i = 0; i < 60 && !(await portOpen(27017)); i += 1) await sleep(1000);
    if (!(await portOpen(27017))) {
      stopWith(['The database container started but is not answering on port 27017.']);
    }
    await sleep(4000); // MongoDB accepts connections a moment after the port opens
    say('      MongoDB is running.');
  }

  // 2. Settings
  step(2, 'Checking the settings file (server/.env)…');
  if (existsSync(path.join(root, 'server', '.env'))) say('      Found it.');
  else if (run('node', ['scripts/setup-env.mjs']).status !== 0) {
    stopWith(['Could not create server/.env.']);
  }

  // 3. Packages
  step(3, 'Checking installed packages…');
  for (const dir of ['server', 'client']) {
    if (!needsInstall(dir)) {
      say(`      ${dir}: up to date.`);
      continue;
    }
    say(
      `      ${dir}: installing (first time takes a few minutes; yellow "warn" lines are normal)…`,
    );
    if (run('npm', ['ci', '--no-audit', '--no-fund', '--prefix', dir]).status !== 0) {
      stopWith([
        `Installing the ${dir} packages failed (see the red "ERR!" lines above).`,
        'If the folder is inside OneDrive, move it somewhere like C:\\Projects and try again.',
      ]);
    }
  }

  // 4. Start
  step(4, 'Starting the API and the website…');
  if (await portOpen(4000)) {
    stopWith([
      'Port 4000 is already used by another program (maybe an old copy of Vaultline).',
      'Close the other terminal/VS Code window that is running it, then run START again.',
    ]);
  }
  const children = ['server', 'client'].map((dir) =>
    spawn('npm', ['run', 'dev', '--prefix', dir], { cwd: root, stdio: 'inherit', shell: true }),
  );
  const stopAll = () => children.forEach((c) => c.kill());
  process.on('SIGINT', stopAll);
  process.on('SIGTERM', stopAll);
  children.forEach((c) =>
    c.on('exit', (code) => {
      if (code) process.exitCode = code;
      stopAll();
    }),
  );

  // 5. Open the browser when both answer
  step(5, 'Waiting for it to be ready…');
  for (let i = 0; i < 120; i += 1) {
    if ((await reachable(API_HEALTH)) && (await reachable(WEB))) {
      say('');
      say('============================================================');
      say(`  Vaultline is running:  ${WEB}`);
      say('  Your browser should open by itself.');
      say('  Keep this window open while you use it. Close it to stop.');
      say('============================================================');
      openBrowser(WEB);
      return;
    }
    await sleep(1000);
  }
  say('\nIt is taking longer than usual. Check the messages above for a red error.');
}

void main();
