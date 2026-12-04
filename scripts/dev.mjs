// npm run dev: starts the API (port 4000) and the web client (port 5173) together, on any OS.
// Ctrl+C stops both.
import { spawn } from 'node:child_process';

const children = ['server', 'client'].map((dir) =>
  spawn('npm', ['run', 'dev', '--prefix', dir], { stdio: 'inherit', shell: true }),
);
const stop = () => children.forEach((child) => child.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach((child) =>
  child.on('exit', (code) => {
    if (code) process.exitCode = code;
    stop();
  }),
);
