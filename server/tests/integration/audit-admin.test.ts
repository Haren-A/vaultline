import request from 'supertest';
import { AuditLog } from '../../src/models/AuditLog';
import { RefreshToken } from '../../src/models/RefreshToken';
import { recordAudit } from '../../src/services/audit';
import { buildTestApp, clearDatabase, createUser, login, useTestDatabase } from '../helpers';
import type { TestApp } from '../helpers';
import { samples } from '../fixtures';

useTestDatabase();
let t: TestApp;
beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(() => t.cleanup());
beforeEach(clearDatabase);

const pdf = samples.pdf('Exam', ['x']);

describe('T15: the audit log is append-only', () => {
  it('blocks every update and delete path at the model layer', async () => {
    await recordAudit({ action: 'LOGIN_SUCCESS', result: 'ALLOWED', actor: null });
    const entry = await AuditLog.findOne();
    expect(entry).toBeTruthy();
    const id = entry!._id;
    const attempts: (() => Promise<unknown>)[] = [
      () => AuditLog.updateOne({ _id: id }, { $set: { result: 'DENIED' } }),
      () => AuditLog.updateMany({}, { $set: { result: 'DENIED' } }),
      () => AuditLog.findOneAndUpdate({ _id: id }, { $set: { result: 'DENIED' } }),
      () => AuditLog.findByIdAndUpdate(id, { $set: { result: 'DENIED' } }),
      () => AuditLog.replaceOne({ _id: id }, { action: 'X' }),
      () => AuditLog.deleteOne({ _id: id }),
      () => AuditLog.deleteMany({}),
      () => AuditLog.findOneAndDelete({ _id: id }),
      () => AuditLog.findByIdAndDelete(id),
      () => entry!.deleteOne(),
      () => {
        entry!.set('result', 'DENIED');
        return entry!.save();
      },
      () => AuditLog.bulkWrite([{ deleteOne: { filter: { _id: id } } }]),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(/append-only/i);
    const after = await AuditLog.findById(id).lean();
    expect(after?.result).toBe('ALLOWED');
  });

  it('offers no HTTP route that writes to the audit log', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    await recordAudit({ action: 'LOGIN_SUCCESS', result: 'ALLOWED', actor: null });
    const id = String((await AuditLog.findOne().lean())!._id);
    for (const method of ['put', 'patch', 'delete'] as const) {
      for (const path of [
        `/api/audit/${id}`,
        `/api/admin/audit/${id}`,
        '/api/audit',
        '/api/admin/audit',
      ]) {
        const res = await request(t.app)[method](path).set(admin.auth).send({ result: 'DENIED' });
        expect([404, 405]).toContain(res.status);
      }
    }
  });

  it('never stores secrets in meta', async () => {
    await recordAudit({
      action: 'LOGIN_SUCCESS',
      result: 'ALLOWED',
      meta: {
        password: 'x',
        refreshToken: 'y',
        apiKey: 'z',
        passwordHash: 'h',
        Cookie: 'c',
        reason: 'ok',
      },
    });
    expect((await AuditLog.findOne().lean())?.meta).toEqual({ reason: 'ok' });
  });
});

describe('activity scoping', () => {
  it('users see their own actions and events on their files, never anyone else’s', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const carol = await createUser(t.app, 'carol@example.com');
    const up = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', pdf, 'Exam.pdf');
    await request(t.app).get(`/api/files/${up.body.file.id}/download`).set(bob.auth); // denied
    await request(t.app).post('/api/files').set(carol.auth).attach('file', pdf, 'Carol.pdf');

    const aliceView = await request(t.app).get('/api/audit').set(alice.auth);
    const actions = aliceView.body.items.map((i: { action: string }) => i.action);
    expect(actions).toEqual(expect.arrayContaining(['FILE_UPLOAD', 'ACCESS_DENIED']));
    expect(aliceView.body.items.some((i: { fileName: string }) => i.fileName === 'Carol.pdf')).toBe(
      false,
    );

    const carolView = await request(t.app).get('/api/audit').set(carol.auth);
    expect(carolView.body.items.some((i: { fileName: string }) => i.fileName === 'Exam.pdf')).toBe(
      false,
    );

    const filtered = await request(t.app).get('/api/audit?result=DENIED').set(alice.auth);
    expect(filtered.body.items.every((i: { result: string }) => i.result === 'DENIED')).toBe(true);
    expect(filtered.body.total).toBe(1);
    // A user's ?user= filter is ignored: it cannot widen the scope.
    const widened = await request(t.app).get('/api/audit?user=carol@example.com').set(alice.auth);
    expect(widened.body.items.some((i: { fileName: string }) => i.fileName === 'Carol.pdf')).toBe(
      false,
    );
  });

  it('per-file activity is owner-only', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const up = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', pdf, 'Exam.pdf');
    expect(
      (await request(t.app).get(`/api/files/${up.body.file.id}/activity`).set(alice.auth)).status,
    ).toBe(200);
    expect(
      (await request(t.app).get(`/api/files/${up.body.file.id}/activity`).set(bob.auth)).status,
    ).toBe(404);
  });
});

describe('admin', () => {
  it('non-admins get 403 on every admin route and the attempt is logged', async () => {
    const alice = await createUser(t.app, 'alice@example.com');
    const routes = [
      request(t.app).get('/api/admin/users').set(alice.auth),
      request(t.app).get('/api/admin/security').set(alice.auth),
      request(t.app).get('/api/admin/audit').set(alice.auth),
      request(t.app).post('/api/admin/integrity-scan').set(alice.auth),
      request(t.app)
        .patch(`/api/admin/users/${alice.userId}`)
        .set(alice.auth)
        .send({ status: 'disabled' }),
    ];
    for (const res of await Promise.all(routes)) expect(res.status).toBe(403);
    expect(await AuditLog.countDocuments({ action: 'ACCESS_DENIED', actor: alice.userId })).toBe(5);
    expect((await request(t.app).get('/api/admin/users')).status).toBe(401);
  });

  it('lists users without secrets, with file counts and lock state', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    await request(t.app).post('/api/files').set(alice.auth).attach('file', pdf, 'Exam.pdf');
    const res = await request(t.app).get('/api/admin/users').set(admin.auth);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$argon2/);
    const a = res.body.items.find((u: { email: string }) => u.email === 'alice@example.com');
    expect(a).toMatchObject({ role: 'user', status: 'active', fileCount: 1, locked: false });
    const search = await request(t.app).get('/api/admin/users?q=ali').set(admin.auth);
    expect(search.body.total).toBe(1);
  });

  it('disabling a user ends their sessions immediately; enabling restores sign-in', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    const dis = await request(t.app)
      .patch(`/api/admin/users/${alice.userId}`)
      .set(admin.auth)
      .send({ status: 'disabled' });
    expect(dis.status).toBe(200);
    expect((await request(t.app).get('/api/files').set(alice.auth)).status).toBe(401);
    expect(await RefreshToken.countDocuments({ user: alice.userId, revokedAt: null })).toBe(0);
    expect(
      (await request(t.app).post('/api/auth/refresh').set('Cookie', alice.cookie)).status,
    ).toBe(401);
    const blocked = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'Correct-Horse-Battery-9' });
    expect(blocked.status).not.toBe(200);

    await request(t.app)
      .patch(`/api/admin/users/${alice.userId}`)
      .set(admin.auth)
      .send({ status: 'active' });
    const again = await login(t.app, 'alice@example.com');
    expect(again.accessToken).toBeTruthy();
    const actions = (await AuditLog.find({ targetUser: alice.userId }).lean()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['USER_DISABLED', 'USER_ENABLED']));
    // Admins cannot disable themselves.
    expect(
      (
        await request(t.app)
          .patch(`/api/admin/users/${admin.userId}`)
          .set(admin.auth)
          .send({ status: 'disabled' })
      ).status,
    ).toBe(400);
  });

  it('the Security Center reports real counts', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    const bob = await createUser(t.app, 'bob@example.com');
    const up = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', pdf, 'Exam.pdf');
    for (let i = 0; i < 3; i += 1)
      await request(t.app).get(`/api/files/${up.body.file.id}/download`).set(bob.auth);
    await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'wrong-password-123' });

    const res = await request(t.app).get('/api/admin/security').set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.tiles).toMatchObject({
      blockedToday: 3,
      failedLoginsToday: 1,
      totalFiles: 1,
      users: 3,
      failedIntegrity: 0,
    });
    expect(res.body.deniedSeries).toHaveLength(14);
    expect(res.body.deniedSeries.at(-1)).toMatchObject({ denied: 3, failedLogins: 1 });
    expect(res.body.mostTargeted[0]).toMatchObject({
      fileName: 'Exam.pdf',
      count: 3,
      ownerEmail: 'alice@example.com',
    });
  });

  it('filters the full audit log and exports CSV with formula injection neutralised', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const alice = await createUser(t.app, 'alice@example.com');
    await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', pdf, '=SUM(1+1)+cmd.pdf');

    const byUser = await request(t.app)
      .get('/api/admin/audit?user=alice@example.com&action=FILE_UPLOAD')
      .set(admin.auth);
    expect(byUser.body.total).toBe(1);
    const csv = await request(t.app).get('/api/admin/audit?format=csv').set(admin.auth);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(
      /^attachment; filename="audit-log-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const lines = csv.text.trim().split('\n');
    expect(lines[0]).toBe(
      'createdAt,action,result,actorEmail,fileName,targetEmail,ip,userAgent,requestId,meta',
    );
    const upload = lines.find((l) => l.includes('FILE_UPLOAD'))!;
    expect(upload).toContain(`"'=SUM(1+1)+cmd.pdf"`);
    expect(csv.text).not.toMatch(/,"=/);
  });
});

describe('GET /api/stats (overview)', () => {
  it('counts real records and keeps routine sign-ins out of the recent activity feed', async () => {
    const alice = await createUser(t.app, 'alice@stats.test');
    await createUser(t.app, 'bob@stats.test');
    for (let i = 0; i < 3; i += 1) await login(t.app, 'alice@stats.test');
    const up = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', pdf, 'Exam.pdf');
    expect(up.status).toBe(201);
    await request(t.app)
      .post(`/api/files/${up.body.file.id}/permissions`)
      .set(alice.auth)
      .send({ email: 'bob@stats.test', level: 'VIEW' })
      .expect(201);

    const res = await request(t.app).get('/api/stats').set(alice.auth).expect(200);
    expect(res.body.files.count).toBe(1);
    expect(res.body.outgoingShares.count).toBe(1);
    const actions = (res.body.recentActivity as { action: string }[]).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['FILE_UPLOAD', 'SHARE_GRANT']));
    expect(actions).not.toContain('LOGIN_SUCCESS');
    // The full Activity log still has every sign-in.
    const audit = await request(t.app)
      .get('/api/audit?action=LOGIN_SUCCESS')
      .set(alice.auth)
      .expect(200);
    expect(audit.body.total).toBe(4);
  });
});
