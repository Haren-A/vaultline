/*
 * npm run perf:check — the Section 6.3 performance sanity check, against a private in-process
 * instance of the real API (real HTTP over loopback, real encryption and storage):
 *   1. a 50 MB upload + download round trip finishes in under 10 seconds, bytes identical;
 *   2. 20 simultaneous downloads of that file all finish with no errors;
 *   3. memory (RSS of this process, which hosts the server AND the 21 clients) stays under 512 MB.
 * The throwaway account and its file are removed afterwards.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { ApiClient, c, fail, out, table, withContext } from './lib';

const MB = 1024 * 1024;

/** Streams a download, hashing it without holding it in memory. */
async function download(
  base: string,
  token: string,
  id: string,
): Promise<{ status: number; sha: string; bytes: number }> {
  const res = await fetch(`${base}/api/files/${id}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const hash = createHash('sha256');
  let bytes = 0;
  if (res.body) {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      bytes += chunk.length;
    }
  }
  return { status: res.status, sha: hash.digest('hex'), bytes };
}

async function main() {
  await withContext(async (ctx, config) => {
    const size = Math.min(50 * MB, config.maxFileSizeBytes);
    const server = createApp(ctx).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const email = `perf-${Date.now()}@perf.test`;
    const password = `Perf-${randomBytes(9).toString('base64url')}`;

    let peakRss = process.memoryUsage().rss;
    const sampler = setInterval(() => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
    }, 50);

    const rows: string[][] = [];
    let failed = 0;
    const check = (name: string, target: string, actual: string, ok: boolean) => {
      rows.push([name, target, actual, ok ? c.green('PASS') : c.red('FAIL')]);
      if (!ok) failed += 1;
    };

    try {
      const client = new ApiClient(base);
      if (
        (await client.request('POST', '/api/auth/register', { json: { email, password } }))
          .status !== 201
      )
        fail('Could not register the perf account');
      if ((await client.login(email, password)).status !== 200) fail('Could not sign in');

      // Printable text (a valid .txt), random so nothing compresses or dedupes.
      const data = Buffer.from(
        randomBytes(Math.ceil((size * 3) / 4))
          .toString('base64')
          .slice(0, size),
        'latin1',
      );
      const expected = createHash('sha256').update(data).digest('hex');
      out(`${c.cyan('●')} Round trip with a ${(data.length / MB).toFixed(1)} MB file`);

      const t0 = performance.now();
      const up = await client.upload('perf-50mb.txt', data, 'text/plain');
      const t1 = performance.now();
      if (up.status !== 201) fail(`Upload failed: ${up.status} ${up.text}`);
      const id = up.body.file.id;
      const down = await download(base, client.token!, id);
      const t2 = performance.now();
      const roundTrip = (t2 - t0) / 1000;
      check(
        '50 MB upload + download',
        '< 10 s, identical bytes',
        `${roundTrip.toFixed(2)} s (up ${((t1 - t0) / 1000).toFixed(2)} s, down ${((t2 - t1) / 1000).toFixed(2)} s)`,
        roundTrip < 10 && down.status === 200 && down.sha === expected,
      );

      out(`${c.cyan('●')} 20 simultaneous downloads`);
      const t3 = performance.now();
      const results = await Promise.all(
        Array.from({ length: 20 }, () => download(base, client.token!, id)),
      );
      const t4 = performance.now();
      const bad = results.filter((r) => r.status !== 200 || r.sha !== expected).length;
      check(
        '20 concurrent downloads',
        '0 errors, identical bytes',
        `${20 - bad}/20 ok in ${((t4 - t3) / 1000).toFixed(2)} s`,
        bad === 0,
      );

      await client.request('DELETE', `/api/files/${id}`);
    } finally {
      clearInterval(sampler);
      await User.deleteOne({ email });
      ctx.hub.closeAll();
      await new Promise((r) => server.close(r));
    }

    check(
      'Peak memory (server + clients)',
      '< 512 MB',
      `${(peakRss / MB).toFixed(0)} MB RSS`,
      peakRss < 512 * MB,
    );
    out();
    table(['Check', 'Target', 'Actual', 'Result'], rows);
    out();
    if (failed) fail(`${failed} performance check(s) failed.`);
    out(`${c.green('✔')} Performance sanity check passed.`);
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
