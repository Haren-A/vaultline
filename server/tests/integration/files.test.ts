import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { AuditLog } from '../../src/models/AuditLog';
import { FileModel } from '../../src/models/File';
import { Permission } from '../../src/models/Permission';
import { User } from '../../src/models/User';
import { createApp } from '../../src/app';
import { createContext } from '../../src/context';
import { withOverrides } from '../../src/config/env';
import { createKeyRing } from '../../src/crypto/envelope';
import { rotateMasterKey } from '../../src/crypto/keyRotation';
import { createLogger } from '../../src/utils/logger';
import { buildTestApp, clearDatabase, createUser, useTestDatabase } from '../helpers';
import type { Session, TestApp } from '../helpers';
import { samples } from '../fixtures';

useTestDatabase();
let t: TestApp;
beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(() => t.cleanup());
beforeEach(clearDatabase);

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const examPdf = samples.pdf('Exam Results 2026', ['Alice: A', 'Bob: B+']);

async function upload(s: Session, name: string, data: Buffer, app = t.app) {
  return request(app).post('/api/files').set(s.auth).attach('file', data, { filename: name });
}

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const parts: Buffer[] = [];
  res.on('data', (c: Buffer) => parts.push(c));
  res.on('end', () => cb(null, Buffer.concat(parts)));
}

async function download(s: Session, id: string, app = t.app) {
  return request(app).get(`/api/files/${id}/download`).set(s.auth).buffer(true).parse(binary);
}

const storedPath = async (ctx: TestApp['ctx'], id: string) => {
  const f = await FileModel.findById(id).select('+storedName').lean();
  return path.join(ctx.storage.root, f!.storedName);
};

async function share(
  owner: Session,
  fileId: string,
  email: string,
  level: 'VIEW' | 'DOWNLOAD',
  expiresAt?: Date,
) {
  return request(t.app)
    .post(`/api/files/${fileId}/permissions`)
    .set(owner.auth)
    .send({ email, level, expiresAt });
}

describe('upload and encryption at rest', () => {
  it('T03: the stored file is not the plaintext and differs on every upload', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const a = await upload(alice, 'Exam-Results-2026.pdf', examPdf);
    const b = await upload(alice, 'Exam-Results-2026.pdf', examPdf);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.file).toMatchObject({
      originalName: 'Exam-Results-2026.pdf',
      mimeType: 'application/pdf',
      size: examPdf.length,
    });

    const ca = readFileSync(await storedPath(t.ctx, a.body.file.id));
    const cb = readFileSync(await storedPath(t.ctx, b.body.file.id));
    expect(ca.equals(examPdf)).toBe(false);
    expect(ca.includes(Buffer.from('%PDF'))).toBe(false);
    expect(ca.includes(Buffer.from('Exam Results'))).toBe(false);
    expect(ca.equals(cb)).toBe(false);

    // Files on disk are named <uuid>.enc, never by the user's file name.
    const names = readdirSync(t.ctx.storage.root).filter((n) => n !== 'tmp');
    expect(names.every((n) => /^[0-9a-f-]{36}\.enc$/.test(n))).toBe(true);
    expect((await AuditLog.find({ action: 'FILE_UPLOAD' })).length).toBe(2);
  });

  it('never returns key material or cipher parameters to the client', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const up = await upload(alice, 'a.pdf', examPdf);
    const detail = await request(t.app).get(`/api/files/${up.body.file.id}`).set(alice.auth);
    const list = await request(t.app).get('/api/files').set(alice.auth);
    for (const body of [up.body, detail.body, list.body]) {
      const json = JSON.stringify(body);
      for (const field of [
        'wrappedKey',
        'wrapIv',
        'wrapTag',
        'authTag',
        '"iv"',
        'storedName',
        'sha256',
      ]) {
        expect(json).not.toContain(field);
      }
    }
    expect(detail.body.file.encryption).toMatchObject({ algorithm: 'AES-256-GCM', keyVersion: 1 });
  });

  it('accepts every allowlisted type', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const cases: [string, Buffer, string][] = [
      ['a.pdf', examPdf, 'application/pdf'],
      ['b.png', samples.png(4, 4), 'image/png'],
      ['c.txt', Buffer.from('plain notes\nline two\n'), 'text/plain'],
      [
        'd.docx',
        samples.docx('Draft', ['Hello']),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      [
        'e.xlsx',
        samples.xlsx([
          ['Item', 'Cost'],
          ['Laptop', 1200],
        ]),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      [
        'f.pptx',
        samples.pptx('Deck'),
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
      ['g.zip', samples.zip([{ name: 'x.txt', data: 'x' }]), 'application/zip'],
    ];
    for (const [name, data, mime] of cases) {
      const res = await upload(alice, name, data);
      expect([name, res.status]).toEqual([name, 201]);
      expect(res.body.file.mimeType).toBe(mime);
    }
  });

  it('T12: rejects an .exe renamed to .pdf (415) and a file over the size limit (413), and logs both', async () => {
    const small = await buildTestApp({ config: { maxFileSizeBytes: 1024 } });
    try {
      const alice = await createUser(small.app, 'alice@example.com');
      const exe = await upload(alice, 'invoice.pdf', samples.exe(), small.app);
      expect(exe.status).toBe(415);
      expect(exe.body.error.message).toMatch(/isn’t allowed/);
      const big = await upload(alice, 'big.txt', Buffer.alloc(4096, 'a'), small.app);
      expect(big.status).toBe(413);
      const docAsPdf = await upload(alice, 'x.pdf', samples.docx('t', ['x']), small.app);
      expect(docAsPdf.status).toBe(415);
      const exeName = await upload(alice, 'setup.exe', samples.exe(), small.app);
      expect(exeName.status).toBe(415);
      const binaryTxt = await upload(
        alice,
        'notes.txt',
        Buffer.from([0, 1, 2, 3, 0, 0]),
        small.app,
      );
      expect(binaryTxt.status).toBe(415);
      const rejected = await AuditLog.find({ action: 'UPLOAD_REJECTED' }).lean();
      expect(rejected.map((r) => (r.meta as { reason: string }).reason).sort()).toEqual(
        [
          'CONTENT_NOT_ALLOWED',
          'EXTENSION_NOT_ALLOWED',
          'MISMATCH',
          'MISMATCH',
          'TOO_LARGE',
        ].sort(),
      );
      expect(await FileModel.countDocuments()).toBe(0);
    } finally {
      small.cleanup();
    }
  });

  it('T11: a path-traversal filename is sanitised and never used on disk', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const res = await upload(alice, '../../etc/passwd.txt', Buffer.from('root:x:0:0'));
    expect(res.status).toBe(201);
    expect(res.body.file.originalName).toBe('passwd.txt');
    const win = await upload(
      alice,
      `..\\..\\windows\\evil${String.fromCharCode(0x202e)}txt.pdf`,
      examPdf,
    );
    expect(win.body.file.originalName).toBe('eviltxt.pdf');
    expect(existsSync(path.resolve(t.ctx.storage.root, '../../etc/passwd.txt'))).toBe(false);
  });

  it('T24: uploads past the storage quota get 413 and UPLOAD_REJECTED', async () => {
    const small = await buildTestApp({ config: { userQuotaBytes: examPdf.length + 10 } });
    try {
      const alice = await createUser(small.app, 'alice@example.com');
      expect((await upload(alice, 'a.pdf', examPdf, small.app)).status).toBe(201);
      const res = await upload(alice, 'b.pdf', examPdf, small.app);
      expect(res.status).toBe(413);
      expect(res.body.error.message).toMatch(/storage limit/);
      const audit = await AuditLog.findOne({ action: 'UPLOAD_REJECTED' }).lean();
      expect((audit?.meta as { reason: string }).reason).toBe('QUOTA_EXCEEDED');
      expect((await User.findOne({ email: 'alice@example.com' }).lean())?.storageUsed).toBe(
        examPdf.length,
      );
    } finally {
      small.cleanup();
    }
  });

  it('T23: an upload that fails halfway (database error) leaves no file, record or used quota', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const before = readdirSync(t.ctx.storage.root).sort();
    const spy = jest
      .spyOn(FileModel, 'create')
      .mockRejectedValueOnce(new Error('simulated database failure'));
    const res = await upload(alice, 'a.pdf', examPdf);
    expect(res.status).toBe(500);
    expect(spy).toHaveBeenCalled();
    expect(await FileModel.countDocuments()).toBe(0);
    expect(readdirSync(t.ctx.storage.root).sort()).toEqual(before);
    expect(readdirSync(t.ctx.storage.tmp)).toEqual([]);
    expect((await User.findOne({ email: 'alice@example.com' }).lean())?.storageUsed).toBe(0);
  });

  it('requires authentication and a file field', async () => {
    expect((await request(t.app).post('/api/files').attach('file', examPdf, 'a.pdf')).status).toBe(
      401,
    );
    const alice = await createUser(t.app, 'alice@example.com');
    expect((await request(t.app).post('/api/files').set(alice.auth).field('x', 'y')).status).toBe(
      400,
    );
  });
});

describe('download, integrity and headers', () => {
  it('T07 + T26: the owner and a DOWNLOAD grantee get identical bytes with safe headers', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const big = randomBytes(300 * 1024);
    const up = await upload(
      alice,
      'Research Draft – v2 (final).zip',
      samples.zip([{ name: 'data.bin', data: big }]),
    );
    expect(up.status).toBe(201);
    const original = samples.zip([{ name: 'data.bin', data: big }]);

    expect((await share(alice, up.body.file.id, 'bob@example.com', 'DOWNLOAD')).status).toBe(201);
    const res = await download(bob, up.body.file.id);
    expect(res.status).toBe(200);
    expect(sha(res.body as Buffer)).toBe(sha(original));
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="Research Draft _ v2 \(final\)\.zip"; filename\*=UTF-8''Research%20Draft%20%E2%80%93%20v2%20%28final%29\.zip$/,
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-type']).toBe('application/zip');
    expect(await AuditLog.countDocuments({ action: 'FILE_DOWNLOAD' })).toBe(1);
  });

  it('T04: flipping one byte of the stored ciphertext makes the download fail with INTEGRITY_FAILURE', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const up = await upload(alice, 'Exam.pdf', examPdf);
    const p = await storedPath(t.ctx, up.body.file.id);
    const buf = readFileSync(p);
    buf[10] = (buf[10] ?? 0) ^ 0x01;
    writeFileSync(p, buf);

    const res = await download(alice, up.body.file.id);
    expect(res.status).toBe(422);
    expect(JSON.parse((res.body as Buffer).toString()).error.code).toBe('INTEGRITY_FAILURE');
    expect((res.body as Buffer).includes(Buffer.from('%PDF'))).toBe(false);
    expect(await AuditLog.countDocuments({ action: 'INTEGRITY_FAILURE' })).toBe(1);
    expect((await FileModel.findById(up.body.file.id).lean())?.integrityStatus).toBe('FAILED');

    // Restoring the byte makes the file download again and clears the flag.
    buf[10] = (buf[10] ?? 0) ^ 0x01;
    writeFileSync(p, buf);
    const restored = await download(alice, up.body.file.id);
    expect(restored.status).toBe(200);
    expect(sha(restored.body as Buffer)).toBe(sha(examPdf));
    expect((await FileModel.findById(up.body.file.id).lean())?.integrityStatus).toBe('OK');
  });

  it('T34: the integrity scan flags exactly the tampered file', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    const ids: string[] = [];
    for (const n of ['a.pdf', 'b.pdf', 'c.pdf'])
      ids.push((await upload(alice, n, examPdf)).body.file.id as string);
    const p = await storedPath(t.ctx, ids[1]!);
    const buf = readFileSync(p);
    buf[buf.length - 1] = (buf[buf.length - 1] ?? 0) ^ 0xff;
    writeFileSync(p, buf);

    const res = await request(t.app)
      .post('/api/admin/integrity-scan')
      .set(admin.auth)
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    const lines = (res.body as Buffer)
      .toString()
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.filter((l) => l.type === 'progress').length).toBeGreaterThanOrEqual(3);
    const result = lines.at(-1) as {
      type: string;
      scanned: number;
      ok: number;
      failed: { id: string; name: string }[];
    };
    expect(result).toMatchObject({ type: 'result', scanned: 3, ok: 2 });
    expect(result.failed.map((f) => f.id)).toEqual([ids[1]]);
    const statuses = await FileModel.find().sort({ createdAt: 1 }).lean();
    expect(statuses.map((f) => f.integrityStatus)).toEqual(['OK', 'FAILED', 'OK']);
  });

  it('T28: after a restart (new app and context, same storage and key) earlier files still download', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const up = await upload(alice, 'a.pdf', examPdf);
    const restarted = createApp(
      await createContext(t.ctx.config, createLogger({ level: 'silent' }), {
        pingDb: () => Promise.resolve(true),
      }),
    );
    const res = await download(alice, up.body.file.id, restarted);
    expect(res.status).toBe(200);
    expect(sha(res.body as Buffer)).toBe(sha(examPdf));
  });

  it('T29: after master-key rotation every file still downloads, under the new key only', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const ids: string[] = [];
    for (const n of ['a.pdf', 'b.pdf'])
      ids.push((await upload(alice, n, examPdf)).body.file.id as string);
    const before = readFileSync(await storedPath(t.ctx, ids[0]!));

    const newKey = randomBytes(32);
    const report = await rotateMasterKey({ oldRing: t.ctx.keyRing, newKey, newVersion: 2 });
    expect(report).toEqual({ rewrapped: 2, alreadyCurrent: 0, failed: [] });
    expect(readFileSync(await storedPath(t.ctx, ids[0]!)).equals(before)).toBe(true); // contents untouched

    const rotatedConfig = withOverrides(t.ctx.config, {
      masterKey: newKey,
      masterKeyVersion: 2,
      masterKeyPrevious: undefined,
    });
    const rotatedCtx = await createContext(rotatedConfig, createLogger({ level: 'silent' }), {
      pingDb: () => Promise.resolve(true),
    });
    expect(rotatedCtx.keyRing.get(1)).toBeUndefined();
    const rotated = createApp(rotatedCtx);
    for (const id of ids) {
      const res = await download(alice, id, rotated);
      expect(res.status).toBe(200);
      expect(sha(res.body as Buffer)).toBe(sha(examPdf));
    }
    expect((await FileModel.find().lean()).every((f) => f.keyVersion === 2)).toBe(true);
    // Re-running is a no-op.
    const again = await rotateMasterKey({
      oldRing: createKeyRing({ version: 2, key: newKey }),
      newKey,
      newVersion: 2,
    });
    expect(again.alreadyCurrent).toBe(2);
  });
});

describe('master-key rotation failure handling', () => {
  it('reports files whose key version is unknown or whose wrap does not verify, and leaves them unchanged', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const a = (await upload(alice, 'a.pdf', examPdf)).body.file.id as string;
    const b = (await upload(alice, 'b.pdf', examPdf)).body.file.id as string;
    await FileModel.collection.updateOne(
      { _id: new Types.ObjectId(b) },
      { $set: { keyVersion: 7 } },
    );

    const wrongRing = createKeyRing({ version: 1, key: randomBytes(32) });
    const report = await rotateMasterKey({
      oldRing: wrongRing,
      newKey: randomBytes(32),
      newVersion: 2,
    });
    expect(report.rewrapped).toBe(0);
    expect(report.failed).toEqual(
      expect.arrayContaining([
        { id: a, reason: 'IntegrityError' },
        { id: b, reason: 'no key for version 7' },
      ]),
    );
    expect((await FileModel.findById(a).lean())?.keyVersion).toBe(1);
    expect((await download(alice, a)).status).toBe(200);
  });
});

describe('access control on files', () => {
  it('T05: Bob downloading Alice’s file without a share gets 404 and ACCESS_DENIED is logged', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const up = await upload(alice, 'Exam.pdf', examPdf);
    for (const path of [
      `/api/files/${up.body.file.id}`,
      `/api/files/${up.body.file.id}/download`,
    ]) {
      const res = await request(t.app).get(path).set(bob.auth);
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe(
        'This file doesn’t exist or you don’t have access to it.',
      );
    }
    const denied = await AuditLog.find({ action: 'ACCESS_DENIED' }).lean();
    expect(denied).toHaveLength(2);
    expect(String(denied[0]!.fileOwner)).toBe(alice.userId);
    // A missing id and a malformed id look exactly the same.
    const missing = await request(t.app).get('/api/files/64b7f0c2a1b2c3d4e5f60718').set(bob.auth);
    const malformed = await request(t.app).get('/api/files/not-an-id').set(bob.auth);
    expect(missing.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(missing.body.error.message).toBe(malformed.body.error.message);
  });

  it('T06: Bob with VIEW can see metadata but downloading gives 404 and is logged', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const up = await upload(alice, 'Exam.pdf', examPdf);
    await share(alice, up.body.file.id, 'bob@example.com', 'VIEW');
    const meta = await request(t.app).get(`/api/files/${up.body.file.id}`).set(bob.auth);
    expect(meta.status).toBe(200);
    expect(meta.body.file.access).toBe('VIEW');
    const dl = await download(bob, up.body.file.id);
    expect(dl.status).toBe(404);
    const denied = await AuditLog.findOne({ action: 'ACCESS_DENIED' }).lean();
    expect((denied?.meta as { reason: string }).reason).toBe('VIEW_ONLY');
  });

  it('T14: an admin trying to download a user’s file gets 404', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    const up = await upload(alice, 'Exam.pdf', examPdf);
    expect((await download(admin, up.body.file.id)).status).toBe(404);
    expect((await request(t.app).get(`/api/files/${up.body.file.id}`).set(admin.auth)).status).toBe(
      404,
    );
  });

  it('owners can list, search, sort and rename; renaming must keep the extension', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    await upload(alice, 'Budget-Q4.xlsx', samples.xlsx([['a', 1]]));
    const exam = await upload(alice, 'Exam.pdf', examPdf);
    await upload(bob, 'Bob-only.pdf', examPdf);

    const list = await request(t.app).get('/api/files?sort=name').set(alice.auth);
    expect(list.body.items.map((f: { originalName: string }) => f.originalName)).toEqual([
      'Budget-Q4.xlsx',
      'Exam.pdf',
    ]);
    const search = await request(t.app).get('/api/files?q=exa').set(alice.auth);
    expect(search.body.total).toBe(1);
    const regex = await request(t.app).get('/api/files?q=.*').set(alice.auth);
    expect(regex.body.total).toBe(0);
    const typed = await request(t.app).get('/api/files?type=office').set(alice.auth);
    expect(typed.body.items).toHaveLength(1);

    const bad = await request(t.app)
      .patch(`/api/files/${exam.body.file.id}`)
      .set(alice.auth)
      .send({ name: 'Exam.exe' });
    expect(bad.status).toBe(400);
    const ok = await request(t.app)
      .patch(`/api/files/${exam.body.file.id}`)
      .set(alice.auth)
      .send({ name: 'Final Exam.pdf' });
    expect(ok.status).toBe(200);
    expect(ok.body.file.originalName).toBe('Final Exam.pdf');
    expect(await AuditLog.countDocuments({ action: 'FILE_RENAME' })).toBe(1);
    const bobRename = await request(t.app)
      .patch(`/api/files/${exam.body.file.id}`)
      .set(bob.auth)
      .send({ name: 'pwned.pdf' });
    expect(bobRename.status).toBe(404);
  });

  it('T22: deleting a file removes ciphertext and permissions but keeps the audit trail', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    await createUser(t.app, 'bob@example.com');
    const up = await upload(alice, 'Exam.pdf', examPdf);
    await share(alice, up.body.file.id, 'bob@example.com', 'DOWNLOAD');
    const p = await storedPath(t.ctx, up.body.file.id);
    expect(existsSync(p)).toBe(true);

    const del = await request(t.app).delete(`/api/files/${up.body.file.id}`).set(alice.auth);
    expect(del.status).toBe(204);
    expect(existsSync(p)).toBe(false);
    expect(await FileModel.countDocuments()).toBe(0);
    expect(await Permission.countDocuments()).toBe(0);
    expect((await User.findOne({ email: 'alice@example.com' }).lean())?.storageUsed).toBe(0);
    const trail = await AuditLog.find({ file: up.body.file.id }).lean();
    expect(trail.map((a) => a.action)).toEqual(
      expect.arrayContaining(['FILE_UPLOAD', 'SHARE_GRANT', 'FILE_DELETE']),
    );
    // Alice still sees the history of the deleted file in her activity.
    const activity = await request(t.app).get('/api/audit?action=FILE_DELETE').set(alice.auth);
    expect(activity.body.items[0].fileName).toBe('Exam.pdf');
  });
});
