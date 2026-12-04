import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { SECURITY } from '../../src/config/constants';
import { CryptoTrace } from '../../src/models/CryptoTrace';
import { FileModel } from '../../src/models/File';
import { unwrapForFile } from '../../src/crypto/envelope';
import { CRYPTO_SELECT } from '../../src/services/files';
import { PASSWORD, buildTestApp, clearDatabase, createUser, useTestDatabase } from '../helpers';
import type { Session, TestApp } from '../helpers';
import { samples } from '../fixtures';

useTestDatabase();
let t: TestApp;
beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(() => t.cleanup());
beforeEach(clearDatabase);

const pdf = samples.pdf('Exam Results 2026', ['Alice: A']);

interface TraceJson {
  kind: string;
  title: string;
  actorEmail: string | null;
  file: string | null;
  steps: { label: string; value: string; note: string | null }[];
}

const all = (s: Session, query: Record<string, string> = {}) =>
  request(t.app).get('/api/admin/traces').query(query).set(s.auth);
const kinds = (res: request.Response) => (res.body.items as TraceJson[]).map((i) => i.kind);

async function cast() {
  const alice = await createUser(t.app, 'alice@example.com');
  const bob = await createUser(t.app, 'bob@example.com');
  const charlie = await createUser(t.app, 'charlie@example.com');
  const admin = await createUser(t.app, 'admin@example.com', { admin: true });
  const up = await request(t.app)
    .post('/api/files')
    .set(alice.auth)
    .attach('file', pdf, 'Exam.pdf');
  expect(up.status).toBe(201);
  return { alice, bob, charlie, admin, fileId: up.body.file.id as string };
}

describe('T35: the crypto log', () => {
  it('is admin only: regular users have no route to it and are refused on the admin one', async () => {
    const { alice, bob, admin, fileId } = await cast();
    // There is no per-user crypto log at all.
    expect((await request(t.app).get('/api/traces').set(alice.auth)).status).toBe(404);
    for (const s of [alice, bob]) expect((await all(s)).status).toBe(403);
    expect((await request(t.app).get('/api/admin/traces')).status).toBe(401);

    const res = await all(admin, { limit: '100' });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(kinds(res)).toEqual(
      expect.arrayContaining(['PASSWORD_HASHED', 'SIGNED_IN', 'FILE_ENCRYPTED']),
    );

    const enc = await all(admin, { kind: 'FILE_ENCRYPTED' });
    expect(kinds(enc)).toEqual(['FILE_ENCRYPTED']);
    const byFile = await all(admin, { file: fileId });
    expect((byFile.body.items as TraceJson[]).every((i) => i.file === fileId)).toBe(true);
    expect(byFile.body.total).toBeGreaterThan(0);
    expect((await all(admin, { kind: 'NOPE' })).status).toBe(400);
    expect((await all(admin, { file: '../etc' })).status).toBe(400);
  });

  it('gives admins every trace with a user filter, and traces a refused non-admin', async () => {
    const { alice, bob, charlie, admin, fileId } = await cast();
    await request(t.app)
      .post(`/api/files/${fileId}/permissions`)
      .set(alice.auth)
      .send({ email: 'bob@example.com', level: 'VIEW' });
    expect((await request(t.app).get(`/api/files/${fileId}/preview`).set(bob.auth)).status).toBe(
      200,
    );
    expect((await request(t.app).get(`/api/files/${fileId}`).set(charlie.auth)).status).toBe(404);
    const everything = await all(admin, { limit: '100' });
    expect(everything.status).toBe(200);
    const emails = new Set((everything.body.items as TraceJson[]).map((i) => i.actorEmail));
    for (const e of ['alice@example.com', 'bob@example.com', 'charlie@example.com'])
      expect(emails.has(e)).toBe(true);

    const onlyBob = (await all(admin, { user: 'bob@example.com' })).body.items as TraceJson[];
    expect(onlyBob.length).toBeGreaterThan(0);
    expect(onlyBob.every((i) => i.actorEmail === 'bob@example.com')).toBe(true);
    // Filtering by Alice also shows what others did to her file.
    const aliceAll = (await all(admin, { user: 'alice@example.com', limit: '100' })).body
      .items as TraceJson[];
    expect(new Set(aliceAll.map((i) => i.actorEmail))).toEqual(
      new Set(['alice@example.com', 'bob@example.com', 'charlie@example.com']),
    );
    expect(aliceAll.map((i) => i.kind)).toEqual(
      expect.arrayContaining(['SHARE_GRANTED', 'FILE_DECRYPTED', 'ACCESS_CHECK_FAILED']),
    );
    const byId = (await all(admin, { user: bob.userId })).body.items as TraceJson[];
    expect(byId.length).toBe(onlyBob.length);
    expect((await all(admin, { user: 'nobody@example.com' })).body.items).toEqual([]);

    const refused = await all(alice);
    expect(refused.status).toBe(403);
    const role = await all(admin, { kind: 'ROLE_CHECK_FAILED', user: 'alice@example.com' });
    expect(role.body.items).toHaveLength(1);
    expect((role.body.items[0] as TraceJson).steps[1]!.value).toContain('role "user"');
  });

  it('records forged tokens and NoSQL injection as admin-only traces, and ignores routine expiry', async () => {
    const { alice, admin } = await cast();
    const claims = { sub: alice.userId, role: 'admin', sid: 'x' };
    const opts = {
      algorithm: 'HS256' as const,
      issuer: SECURITY.jwtIssuer,
      audience: SECURITY.jwtAudience,
    };
    const forged = jwt.sign(claims, randomBytes(32).toString('hex'), { ...opts, expiresIn: '5m' });
    expect(
      (await request(t.app).get('/api/files').set('Authorization', `Bearer ${forged}`)).status,
    ).toBe(401);
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, iss: SECURITY.jwtIssuer, aud: SECURITY.jwtAudience })}.`;
    await request(t.app).get('/api/files').set('Authorization', `Bearer ${none}`);
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign(
      { ...claims, role: 'user', iat: now - 3600, exp: now - 60 },
      t.ctx.config.jwtAccessSecret,
      opts,
    );
    await request(t.app).get('/api/files').set('Authorization', `Bearer ${expired}`);

    const inj = await request(t.app)
      .post('/api/auth/login')
      .send({ email: { $ne: '' }, password: { $ne: '' } });
    expect(inj.status).toBe(400);

    const tokens = (await all(admin, { kind: 'TOKEN_REJECTED' })).body.items as TraceJson[];
    expect(tokens).toHaveLength(2); // forged + alg:none; the expired token left no trace
    const notes = tokens.map((i) => i.steps[1]!.note).join(' ');
    expect(notes).toMatch(/HMAC-SHA256 recomputed/);
    expect(notes).toMatch(/alg "none"/);
    expect(tokens.every((i) => i.actorEmail === null)).toBe(true);

    const input = (await all(admin, { kind: 'INPUT_REJECTED' })).body.items as TraceJson[];
    expect(input).toHaveLength(1);
    expect(input[0]!.steps[0]!.value).toBe('body.email.$ne, body.password.$ne');

    // Unverified identity is never attributed: the forged token is not filed under Alice.
    expect(kinds(await all(admin, { user: 'alice@example.com' }))).not.toContain('TOKEN_REJECTED');
  });

  it('traces wrong passwords, lockout, a renamed executable and a revoke', async () => {
    const { alice, admin, fileId } = await cast();
    for (let i = 0; i < SECURITY.maxFailedLogins; i += 1)
      await request(t.app)
        .post('/api/auth/login')
        .send({ email: 'bob@example.com', password: 'wrong-password-123' });
    const failed = await CryptoTrace.find({ kind: 'SIGN_IN_FAILED' }).sort({ createdAt: 1 }).lean();
    expect(failed).toHaveLength(SECURITY.maxFailedLogins);
    expect(failed.at(-1)!.title).toMatch(/account locked/);

    const exe = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', samples.exe(), 'invoice.pdf');
    expect(exe.status).toBe(415);
    const rejected = (await all(admin, { kind: 'UPLOAD_REJECTED' })).body.items as TraceJson[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.steps[1]!.value).toMatch(/^4d5a/); // "MZ"
    expect(rejected[0]!.steps[2]!.value).toBe('exe');

    const grant = await request(t.app)
      .post(`/api/files/${fileId}/permissions`)
      .set(alice.auth)
      .send({ email: 'bob@example.com', level: 'VIEW' });
    const pid = grant.body.permission.id as string;
    await request(t.app)
      .patch(`/api/files/${fileId}/permissions/${pid}`)
      .set(alice.auth)
      .send({ level: 'DOWNLOAD' });
    await request(t.app).delete(`/api/files/${fileId}/permissions/${pid}`).set(alice.auth);
    const shares = kinds(await all(admin, { file: fileId })).filter((k) => k.startsWith('SHARE'));
    expect(shares).toEqual(['SHARE_REVOKED', 'SHARE_CHANGED', 'SHARE_GRANTED']);
  });

  it('never contains a key, password or token', async () => {
    const { alice, bob, admin, fileId } = await cast();
    await request(t.app)
      .post(`/api/files/${fileId}/permissions`)
      .set(alice.auth)
      .send({ email: 'bob@example.com', level: 'DOWNLOAD' });
    await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth);
    await request(t.app).post('/api/auth/refresh').set('Cookie', alice.cookie);

    const body = JSON.stringify((await all(admin, { limit: '100' })).body);
    const kek = t.ctx.config.masterKey;
    const file = await FileModel.findById(fileId).select(CRYPTO_SELECT);
    const dek = unwrapForFile(
      {
        id: fileId,
        keyVersion: file!.keyVersion,
        wrappedKey: file!.wrappedKey,
        wrapIv: file!.wrapIv,
        wrapTag: file!.wrapTag,
      },
      t.ctx.keyRing,
    );
    const forbidden = [
      kek.toString('base64'),
      kek.toString('hex'),
      kek.toString('base64url'),
      dek.toString('hex'),
      dek.toString('base64'),
      dek
        .toString('hex')
        .replace(/(.{4})(?!$)/g, '$1 ')
        .slice(0, 39), // as hex() would print it
      PASSWORD,
      alice.accessToken,
      bob.accessToken,
      alice.accessToken.split('.')[2]!,
      alice.cookie.split('=')[1]!,
    ];
    for (const secret of forbidden) expect(body).not.toContain(secret);
  });
});
