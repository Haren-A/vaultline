import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { AuditLog } from '../../src/models/AuditLog';
import { Notification } from '../../src/models/Notification';
import { Permission } from '../../src/models/Permission';
import { notifyExpiringShares } from '../../src/services/expiry';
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

const pdf = samples.pdf('Exam Results 2026', ['Alice: A']);
const DAY = 24 * 3600 * 1000;

async function setup() {
  const alice = await createUser(t.app, 'alice@example.com');
  const bob = await createUser(t.app, 'bob@example.com');
  const up = await request(t.app)
    .post('/api/files')
    .set(alice.auth)
    .attach('file', pdf, 'Exam.pdf');
  return { alice, bob, fileId: up.body.file.id as string };
}

const grant = (owner: Session, fileId: string, body: Record<string, unknown>) =>
  request(t.app).post(`/api/files/${fileId}/permissions`).set(owner.auth).send(body);

describe('sharing', () => {
  it('grants, lists and shows the file in “Shared with me”', async () => {
    const { alice, bob, fileId } = await setup();
    const res = await grant(alice, fileId, { email: 'BOB@example.com ', level: 'VIEW' });
    expect(res.status).toBe(201);
    expect(res.body.permission).toMatchObject({
      level: 'VIEW',
      grantee: { email: 'bob@example.com' },
    });

    const list = await request(t.app).get(`/api/files/${fileId}/permissions`).set(alice.auth);
    expect(list.body.items).toHaveLength(1);
    const shared = await request(t.app).get('/api/files/shared').set(bob.auth);
    expect(shared.body.items.map((f: { originalName: string }) => f.originalName)).toEqual([
      'Exam.pdf',
    ]);
    expect(shared.body.items[0].ownerEmail ?? shared.body.items[0].owner?.email).toBe(
      'alice@example.com',
    );
    // Bob does not see Alice's files in his own list.
    expect((await request(t.app).get('/api/files').set(bob.auth)).body.total).toBe(0);
  });

  it('rejects sharing with yourself, unknown accounts, duplicates and past expiry dates', async () => {
    const { alice, fileId } = await setup();
    expect((await grant(alice, fileId, { email: 'alice@example.com', level: 'VIEW' })).status).toBe(
      400,
    );
    expect(
      (await grant(alice, fileId, { email: 'nobody@example.com', level: 'VIEW' })).status,
    ).toBe(404);
    expect((await grant(alice, fileId, { email: 'bob@example.com', level: 'ADMIN' })).status).toBe(
      400,
    );
    const past = new Date(Date.now() - DAY).toISOString();
    expect(
      (await grant(alice, fileId, { email: 'bob@example.com', level: 'VIEW', expiresAt: past }))
        .status,
    ).toBe(400);
    expect((await grant(alice, fileId, { email: 'bob@example.com', level: 'VIEW' })).status).toBe(
      201,
    );
    expect(
      (await grant(alice, fileId, { email: 'bob@example.com', level: 'DOWNLOAD' })).status,
    ).toBe(409);
  });

  it('T08: after Alice revokes, Bob’s very next request gets 404', async () => {
    const { alice, bob, fileId } = await setup();
    const g = await grant(alice, fileId, { email: 'bob@example.com', level: 'DOWNLOAD' });
    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      200,
    );

    const rev = await request(t.app)
      .delete(`/api/files/${fileId}/permissions/${g.body.permission.id}`)
      .set(alice.auth);
    expect(rev.status).toBe(204);
    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      404,
    );
    expect((await request(t.app).get(`/api/files/${fileId}`).set(bob.auth)).status).toBe(404);
    expect(await AuditLog.countDocuments({ action: 'SHARE_REVOKE' })).toBe(1);
  });

  it('T09: a share past its expiry date is denied and logged as SHARE_EXPIRED', async () => {
    const { alice, bob, fileId } = await setup();
    const g = await grant(alice, fileId, {
      email: 'bob@example.com',
      level: 'DOWNLOAD',
      expiresAt: new Date(Date.now() + DAY),
    });
    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      200,
    );
    await Permission.updateOne(
      { _id: g.body.permission.id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      404,
    );
    expect((await request(t.app).get('/api/files/shared').set(bob.auth)).body.items).toHaveLength(
      0,
    );
    const denied = await AuditLog.findOne({ action: 'ACCESS_DENIED' }).lean();
    expect((denied?.meta as { reason: string }).reason).toBe('SHARE_EXPIRED');
    // The owner sees it flagged as expired.
    const list = await request(t.app).get(`/api/files/${fileId}/permissions`).set(alice.auth);
    expect(list.body.items[0].expired).toBe(true);
  });

  it('T10: Bob (even with DOWNLOAD access) cannot list, grant, change or revoke shares on Alice’s file', async () => {
    const { alice, bob, fileId } = await setup();
    await createUser(t.app, 'carol@example.com');
    const g = await grant(alice, fileId, { email: 'bob@example.com', level: 'DOWNLOAD' });
    const pid = g.body.permission.id as string;
    const base = `/api/files/${fileId}/permissions`;
    const attempts = [
      request(t.app).get(base).set(bob.auth),
      request(t.app)
        .post(base)
        .set(bob.auth)
        .send({ email: 'carol@example.com', level: 'DOWNLOAD' }),
      request(t.app).patch(`${base}/${pid}`).set(bob.auth).send({ level: 'VIEW' }),
      request(t.app).delete(`${base}/${pid}`).set(bob.auth),
      request(t.app).delete(`/api/files/${fileId}`).set(bob.auth),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);
    expect(await Permission.countDocuments()).toBe(1);
    expect((await Permission.findById(pid).lean())?.level).toBe('DOWNLOAD');
    expect(await AuditLog.countDocuments({ action: 'ACCESS_DENIED', actor: bob.userId })).toBe(5);
  });

  it('changing VIEW to DOWNLOAD takes effect on the next request', async () => {
    const { alice, bob, fileId } = await setup();
    const g = await grant(alice, fileId, { email: 'bob@example.com', level: 'VIEW' });
    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      404,
    );
    const upd = await request(t.app)
      .patch(`/api/files/${fileId}/permissions/${g.body.permission.id}`)
      .set(alice.auth)
      .send({ level: 'DOWNLOAD' });
    expect(upd.status).toBe(200);
    expect((await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth)).status).toBe(
      200,
    );
  });
});

describe('notifications', () => {
  it('T33: share, permission change and revoke each create exactly one notification for the grantee', async () => {
    const { alice, bob, fileId } = await setup();
    const g = await grant(alice, fileId, { email: 'bob@example.com', level: 'VIEW' });
    await request(t.app)
      .patch(`/api/files/${fileId}/permissions/${g.body.permission.id}`)
      .set(alice.auth)
      .send({ level: 'DOWNLOAD' });
    await request(t.app)
      .delete(`/api/files/${fileId}/permissions/${g.body.permission.id}`)
      .set(alice.auth);

    const mine = await request(t.app).get('/api/notifications').set(bob.auth);
    const types = mine.body.items.map((n: { type: string }) => n.type).sort();
    expect(types).toEqual(['ACCESS_REVOKED', 'PERMISSION_CHANGED', 'SHARE_RECEIVED']);
    expect(mine.body.unreadCount).toBe(3);
    expect(
      await Notification.countDocuments({ recipient: alice.userId, type: { $in: types } }),
    ).toBe(0);
  });

  it('owners are alerted when someone is denied access to their file, and when it is downloaded', async () => {
    const { alice, bob, fileId } = await setup();
    await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth);
    await grant(alice, fileId, { email: 'bob@example.com', level: 'DOWNLOAD' });
    await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth);
    const types = (await Notification.find({ recipient: alice.userId }).lean())
      .map((n) => n.type)
      .sort();
    expect(types).toEqual(['FILE_DOWNLOADED', 'SECURITY_ALERT']);
  });

  it('T31: Bob cannot read or mark Alice’s notification', async () => {
    const { alice, bob, fileId } = await setup();
    await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth); // gives Alice a SECURITY_ALERT
    const aliceNote = await Notification.findOne({ recipient: alice.userId }).lean();
    expect(aliceNote).toBeTruthy();
    const res = await request(t.app)
      .patch(`/api/notifications/${String(aliceNote!._id)}/read`)
      .set(bob.auth);
    expect(res.status).toBe(404);
    expect((await Notification.findById(aliceNote!._id).lean())?.readAt).toBeNull();
    expect((await request(t.app).get('/api/notifications').set(bob.auth)).body.items).toHaveLength(
      0,
    );
    await request(t.app).post('/api/notifications/read-all').set(bob.auth);
    expect((await Notification.findById(aliceNote!._id).lean())?.readAt).toBeNull();

    const own = await request(t.app)
      .patch(`/api/notifications/${String(aliceNote!._id)}/read`)
      .set(alice.auth);
    expect(own.status).toBe(200);
    expect(own.body.notification.readAt).toBeTruthy();
  });

  it('T32: the notification stream needs a valid token', async () => {
    expect((await request(t.app).get('/api/notifications/stream')).status).toBe(401);
    expect(
      (await request(t.app).get('/api/notifications/stream').set('Authorization', 'Bearer nope'))
        .status,
    ).toBe(401);
    expect((await request(t.app).get('/api/notifications/stream?access_token=nope')).status).toBe(
      401,
    );
  });

  it('delivers a share to Bob’s open stream in real time, and only to Bob', async () => {
    const { alice, bob, fileId } = await setup();
    const carol = await createUser(t.app, 'carol@example.com');
    const server = createServer(t.app).listen(0);
    const { port } = server.address() as AddressInfo;
    const open = async (s: Session) => {
      const ac = new AbortController();
      const res = await fetch(`http://127.0.0.1:${port}/api/notifications/stream`, {
        headers: s.auth,
        signal: ac.signal,
      });
      expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
      const reader = res.body!.getReader();
      let text = '';
      const until = async (needle: string, ms = 3000) => {
        const end = Date.now() + ms;
        while (!text.includes(needle)) {
          if (Date.now() > end) return false;
          const chunk = await Promise.race([
            reader.read(),
            new Promise<null>((r) => setTimeout(() => r(null), 200)),
          ]);
          if (chunk && !chunk.done) text += Buffer.from(chunk.value).toString();
        }
        return true;
      };
      return {
        until,
        close: () => ac.abort(),
        get text() {
          return text;
        },
      };
    };
    try {
      const bobStream = await open(bob);
      const carolStream = await open(carol);
      expect(await bobStream.until('event: ready')).toBe(true);
      expect(await carolStream.until('event: ready')).toBe(true);
      await grant(alice, fileId, { email: 'bob@example.com', level: 'VIEW' });
      expect(await bobStream.until('event: notification')).toBe(true);
      expect(bobStream.text).toContain('SHARE_RECEIVED');
      expect(bobStream.text).toContain('Exam.pdf');
      expect(await carolStream.until('event: notification', 500)).toBe(false);
      bobStream.close();
      carolStream.close();
    } finally {
      t.ctx.hub.closeAll();
      await new Promise((r) => server.close(r));
    }
  });

  it('the expiry job warns once about shares expiring within 24 hours', async () => {
    const { alice, bob, fileId } = await setup();
    await grant(alice, fileId, {
      email: 'bob@example.com',
      level: 'VIEW',
      expiresAt: new Date(Date.now() + 2 * 3600 * 1000),
    });
    expect(await notifyExpiringShares(t.ctx)).toBe(1);
    expect(await notifyExpiringShares(t.ctx)).toBe(0);
    const notes = await Notification.find({ recipient: bob.userId, type: 'SHARE_EXPIRING' }).lean();
    expect(notes).toHaveLength(1);
  });
});

describe('VIEW access shows the file in the app without allowing a download', () => {
  async function share(alice: Session, fileId: string, email: string, level: 'VIEW' | 'DOWNLOAD') {
    await request(t.app)
      .post(`/api/files/${fileId}/permissions`)
      .set(alice.auth)
      .send({ email, level })
      .expect(201);
  }

  it('a VIEW grantee gets the bytes inline from /preview, but /download stays 404', async () => {
    const { alice, bob, fileId } = await setup();
    await share(alice, fileId, bob.email, 'VIEW');

    const res = await request(t.app)
      .get(`/api/files/${fileId}/preview`)
      .set(bob.auth)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((res.body as Buffer).equals(pdf)).toBe(true);
    expect(res.headers['content-disposition']).toBe('inline');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(await AuditLog.countDocuments({ action: 'FILE_VIEW', actorEmail: bob.email })).toBe(1);

    await request(t.app).get(`/api/files/${fileId}/download`).set(bob.auth).expect(404);
  });

  it('someone without a share gets 404 from /preview, and it is logged', async () => {
    const { fileId } = await setup();
    const carol = await createUser(t.app, 'carol@example.com');
    await request(t.app).get(`/api/files/${fileId}/preview`).set(carol.auth).expect(404);
    expect(
      await AuditLog.countDocuments({ action: 'ACCESS_DENIED', actorEmail: carol.email }),
    ).toBe(1);
  });

  it('types that can’t be shown in the browser answer 415', async () => {
    const { alice, bob } = await setup();
    const docx = samples.docx('Draft', ['text']);
    const up = await request(t.app)
      .post('/api/files')
      .set(alice.auth)
      .attach('file', docx, 'Draft.docx')
      .expect(201);
    await share(alice, up.body.file.id, bob.email, 'VIEW');
    const res = await request(t.app)
      .get(`/api/files/${up.body.file.id}/preview`)
      .set(bob.auth)
      .expect(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});
