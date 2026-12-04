/* Shared helpers for the operational and demo scripts (run with tsx from the server folder). */
import 'dotenv/config';
import mongoose from 'mongoose';
import { loadConfig } from '../src/config/env';
import type { AppConfig } from '../src/config/env';
import { createContext } from '../src/context';
import type { AppContext } from '../src/context';
import { connectDb, disconnectDb } from '../src/db';
import { createLogger } from '../src/utils/logger';
import type * as SamplesModule from '../../scripts/lib/samples.cjs';

/** Dependency-free generators for genuine PDF, DOCX, XLSX, ZIP and EXE files (shared with tests). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const samples = require('../../scripts/lib/samples.cjs') as typeof SamplesModule;

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const c = {
  bold: paint(1),
  dim: paint(2),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  blue: paint(34),
  cyan: paint(36),
};

export const out = (line = ''): void => {
  process.stdout.write(`${line}\n`);
};
export const fail = (message: string): never => {
  process.stderr.write(`${c.red('✖')} ${message}\n`);
  process.exit(1);
};

/** Length without ANSI colour sequences (ESC [ ... m). */
function visibleLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s.charCodeAt(i) === 27) {
      while (i < s.length && s.charAt(i) !== 'm') i += 1;
    } else n += 1;
  }
  return n;
}

/** Pads by visible width, ignoring ANSI colour codes. */
export function pad(s: string, width: number): string {
  return s + ' '.repeat(Math.max(0, width - visibleLength(s)));
}

export function table(headers: string[], rows: string[][]): void {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => visibleLength(r.at(i) ?? ''))),
  );
  const line = (cells: string[]) => cells.map((cell, i) => pad(cell, widths.at(i) ?? 0)).join('  ');
  out(c.bold(line(headers)));
  out(c.dim(widths.map((w) => '─'.repeat(w)).join('  ')));
  for (const r of rows) out(line(r));
}

export function hexDump(buf: Buffer, rows = 4): string[] {
  const lines: string[] = [];
  for (let i = 0; i < Math.min(buf.length, rows * 16); i += 16) {
    const slice = buf.subarray(i, i + 16);
    const hex = [...slice].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    const ascii = [...slice]
      .map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'))
      .join('');
    lines.push(`${i.toString(16).padStart(4, '0')}  ${hex.padEnd(47)}  ${ascii}`);
  }
  return lines;
}

/** Loads server/.env, connects to MongoDB and builds the same context the API uses. */
export async function withContext<T>(
  fn: (ctx: AppContext, config: AppConfig) => Promise<T>,
): Promise<T> {
  const config = loadConfig();
  await connectDb(config.mongodbUri);
  try {
    const ctx = await createContext(config, createLogger({ level: 'silent' }));
    return await fn(ctx, config);
  } finally {
    await disconnectDb();
  }
}

export const isObjectId = (s: string | undefined): s is string =>
  !!s && mongoose.isValidObjectId(s) && /^[0-9a-f]{24}$/i.test(s);

/** The demo cast (Section 9.1). Demo-only passwords for a local database. */
export const CAST = {
  alice: { email: 'alice@demo.test', password: 'Alice-Demo-Pass-2026', role: 'Owner / sender' },
  bob: { email: 'bob@demo.test', password: 'Bob-Demo-Pass-2026', role: 'Recipient' },
  charlie: {
    email: 'charlie@demo.test',
    password: 'Charlie-Demo-Pass-2026',
    role: 'Unauthorized user',
  },
  admin: { email: 'admin@demo.test', password: 'Admin-Demo-Pass-2026', role: 'Security auditor' },
} as const;

export interface ApiResponse<T = Record<string, unknown>> {
  status: number;
  headers: Headers;
  body: T;
  text: string;
}

/** A tiny API client that keeps the refresh cookie and access token, like the browser does. */
export class ApiClient {
  token: string | null = null;
  private cookie: string | null = null;

  constructor(readonly baseUrl: string) {}

  async request<T = Record<string, unknown>>(
    method: string,
    path: string,
    options: {
      json?: unknown;
      form?: FormData;
      token?: string | null;
      headers?: Record<string, string>;
    } = {},
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {
      'User-Agent': 'vaultline-demo-script',
      ...options.headers,
    };
    const token = options.token === undefined ? this.token : options.token;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (this.cookie) headers.Cookie = this.cookie;
    let body: string | FormData | undefined;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    } else if (options.form) body = options.form;
    const res = await fetch(new URL(path, this.baseUrl), { method, headers, body });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0] ?? null;
    const text = await res.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = {};
    }
    return { status: res.status, headers: res.headers, body: parsed as T, text };
  }

  async login(
    email: string,
    password: string,
  ): Promise<ApiResponse<{ accessToken: string; user: { id: string; role: string } }>> {
    const res = await this.request<{ accessToken: string; user: { id: string; role: string } }>(
      'POST',
      '/api/auth/login',
      {
        json: { email, password },
        token: null,
      },
    );
    if (res.status === 200) this.token = res.body.accessToken;
    return res;
  }

  upload(name: string, data: Buffer, mimeType = 'application/octet-stream') {
    const form = new FormData();
    form.append('file', new Blob([data], { type: mimeType }), name);
    return this.request<{ file: { id: string; originalName: string } }>('POST', '/api/files', {
      form,
    });
  }
}

export function apiBase(): string {
  const arg = process.argv.find((a) => a.startsWith('--url='));
  return arg?.slice(6) ?? process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;
}
