/*
 * npm run demo:reset — wipes the demo database and storage, then creates the demo cast and uploads
 * three realistic files for Alice through the real API (registration, argon2, upload validation,
 * AES-256-GCM encryption). Nothing is inserted directly, except promoting the admin account,
 * which has no API by design.
 */
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { ApiClient, CAST, c, fail, out, table, withContext, samples } from './lib';

const started = Date.now();

function demoFiles() {
  const exam = samples.pdf('Exam Results 2026 - Department of Computer Science', [
    'Module: CS301 Secure Systems   Semester: Spring 2026',
    'Student ID      Coursework   Exam   Final   Grade',
    'S2026-0141      78           81     80      A-',
    'S2026-0187      65           59     61      C+',
    'S2026-0203      92           88     90      A',
    'S2026-0219      71           74     73      B',
    'S2026-0256      55           62     59      C',
    'Moderated by the exam board on 12 June 2026. Confidential until release.',
  ]);
  const draft = samples.docx('Research Draft: Envelope Encryption for Shared Storage', [
    'Abstract. We evaluate per-file data keys wrapped by a master key for multi-user file sharing.',
    '1. Introduction. Shared storage must protect confidentiality and integrity at rest.',
    '2. Method. Each file is encrypted with AES-256-GCM in 64 KiB authenticated chunks.',
    '3. Results. Tampering with any byte is detected before plaintext leaves the server.',
    '4. Discussion. Key rotation re-wraps data keys without re-encrypting file contents.',
  ]);
  const budget = samples.xlsx([
    ['Budget Q4 2026', '', '', ''],
    ['Category', 'October', 'November', 'December'],
    ['Cloud hosting', 1840, 1910, 2050],
    ['Security audit', 0, 4500, 0],
    ['Laptops', 3600, 0, 1200],
    ['Training', 450, 450, 900],
    ['Total', 5890, 6860, 4150],
  ]);
  return [
    { name: 'Exam-Results-2026.pdf', data: exam, mime: 'application/pdf' },
    {
      name: 'Research-Draft.docx',
      data: draft,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    {
      name: 'Budget-Q4.xlsx',
      data: budget,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  ];
}

async function main() {
  await withContext(async (ctx, config) => {
    if (config.isProduction && !process.argv.includes('--force')) {
      fail('Refusing to wipe a production database. Pass --force if you really mean it.');
    }
    const db = mongoose.connection.db!;
    out(
      `${c.cyan('●')} Wiping database ${c.bold(db.databaseName)} and ${c.bold(path.resolve(config.storageDir))}`,
    );
    await db.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
    for (const dir of [ctx.storage.tmp, ctx.storage.root]) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- configured storage dir
      for (const name of await readdir(dir)) {
        if (dir === ctx.storage.tmp || name.endsWith('.enc')) {
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- entries of the storage dir
          await unlink(path.join(dir, path.basename(name))).catch(() => undefined);
        }
      }
    }

    // A private in-process instance of the real API on a random local port.
    const server = createApp(ctx).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const member of Object.values(CAST)) {
        const res = await new ApiClient(base).request('POST', '/api/auth/register', {
          json: { email: member.email, password: member.password },
        });
        if (res.status !== 201)
          fail(`Could not register ${member.email}: ${res.status} ${res.text}`);
      }
      await User.updateOne({ email: CAST.admin.email }, { $set: { role: 'admin' } });
      out(
        `${c.green('✔')} Registered 4 accounts (passwords hashed with argon2id); promoted the admin`,
      );

      const alice = new ApiClient(base);
      if ((await alice.login(CAST.alice.email, CAST.alice.password)).status !== 200)
        fail('Alice could not sign in');
      const uploaded: { id: string; name: string; size: number }[] = [];
      for (const f of demoFiles()) {
        const res = await alice.upload(f.name, f.data, f.mime);
        if (res.status !== 201) fail(`Upload of ${f.name} failed: ${res.status} ${res.text}`);
        uploaded.push({ id: res.body.file.id, name: f.name, size: f.data.length });
      }
      out(`${c.green('✔')} Uploaded and encrypted ${uploaded.length} files for Alice`);

      // Bob starts with VIEW on the research draft (used by demo:attack’s “VIEW user downloads” row).
      const draft = uploaded.find((u) => u.name === 'Research-Draft.docx')!;
      const share = await alice.request('POST', `/api/files/${draft.id}/permissions`, {
        json: { email: CAST.bob.email, level: 'VIEW' },
      });
      if (share.status !== 201) fail(`Seeding the VIEW share failed: ${share.status}`);
      const bob = new ApiClient(base);
      await bob.login(CAST.bob.email, CAST.bob.password);
      await bob.request('POST', '/api/notifications/read-all');
      for (const client of [alice, bob]) await client.request('POST', '/api/auth/logout');
      out(`${c.green('✔')} Shared Research-Draft.docx with Bob (VIEW)`);

      out();
      table(
        ['Account', 'Email', 'Password', 'Plays'],
        Object.entries(CAST).map(([k, v]) => [
          c.bold(k[0]!.toUpperCase() + k.slice(1)),
          v.email,
          v.password,
          v.role,
        ]),
      );
      out();
      table(
        ['Alice’s file', 'File id', 'Size'],
        uploaded.map((u) => [u.name, c.cyan(u.id), `${(u.size / 1024).toFixed(1)} KB`]),
      );
      out();
      // A fresh file for the presenter to drag in during Act 2 (git-ignored).
      const dragDir = path.resolve(__dirname, '../../demo-files');
      await mkdir(dragDir, { recursive: true });
      await writeFile(
        path.join(dragDir, 'Thesis-Final-2026.pdf'),
        samples.pdf('Thesis (final): Access Control for Encrypted File Sharing', [
          'Submitted for the degree of BSc Computer Science, 2026.',
          'Chapter 1. Threat model: a stolen database must reveal no file contents.',
          'Chapter 2. Design: per-file AES-256-GCM keys wrapped by a master key.',
          'Chapter 3. Evaluation: 34 security tests and 13 end-to-end flows.',
        ]),
      );
      out(`Drag in for Act 2: ${c.bold(path.join(dragDir, 'Thesis-Final-2026.pdf'))}`);
      out(`Try: ${c.bold(`npm run demo:show-encrypted ${uploaded[0]!.id}`)}`);
      out(
        c.dim(
          `Demo state ready in ${((Date.now() - started) / 1000).toFixed(1)} s. Sign in at http://localhost:5173`,
        ),
      );
    } finally {
      ctx.hub.closeAll();
      await new Promise((r) => server.close(r));
    }
  });
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
