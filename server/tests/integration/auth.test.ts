import request from 'supertest';
import { AuditLog } from '../../src/models/AuditLog';
import { RefreshToken } from '../../src/models/RefreshToken';
import { User } from '../../src/models/User';
import { SECURITY } from '../../src/config/constants';
import {
  PASSWORD,
  buildTestApp,
  clearDatabase,
  createUser,
  login,
  refreshCookieFrom,
  registerUser,
  useTestDatabase,
} from '../helpers';
import type { TestApp } from '../helpers';

useTestDatabase();
let t: TestApp;
beforeAll(async () => {
  t = await buildTestApp();
});
afterAll(() => t.cleanup());
beforeEach(clearDatabase);

const audits = (action: string) => AuditLog.find({ action }).lean();

describe('registration', () => {
  it('creates a user with an argon2id hash and audits REGISTER', async () => {
    const res = await request(t.app)
      .post('/api/auth/register')
      .send({ email: 'Alice@Example.com', password: PASSWORD });
    expect(res.status).toBe(201);
    const user = await User.findOne({ email: 'alice@example.com' }).select('+passwordHash').lean();
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user?.passwordHash).not.toContain(PASSWORD);
    expect(await audits('REGISTER')).toHaveLength(1);
  });

  it('T18: ignores "role":"admin" and other server-controlled fields in the body', async () => {
    const res = await request(t.app).post('/api/auth/register').send({
      email: 'mallory@example.com',
      password: PASSWORD,
      role: 'admin',
      status: 'active',
      storageUsed: -999,
    });
    expect(res.status).toBe(201);
    const user = await User.findOne({ email: 'mallory@example.com' }).lean();
    expect(user).toMatchObject({ role: 'user', status: 'active', storageUsed: 0 });
  });

  it('rejects short passwords and invalid emails with field details', async () => {
    const res = await request(t.app)
      .post('/api/auth/register')
      .send({ email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it('does not reveal whether an email is already registered', async () => {
    const first = await request(t.app)
      .post('/api/auth/register')
      .send({ email: 'dup@example.com', password: PASSWORD });
    const second = await request(t.app)
      .post('/api/auth/register')
      .send({ email: 'dup@example.com', password: 'another-password-123' });
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
    expect(await User.countDocuments({ email: 'dup@example.com' })).toBe(1);
  });
});

describe('login, /me, refresh rotation', () => {
  it('T01: logs in, calls /me, and rotates the refresh token', async () => {
    await registerUser(t.app, 'alice@example.com');
    const res = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api/);

    const me = await request(t.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('alice@example.com');

    const cookie = refreshCookieFrom(res)!;
    const refreshed = await request(t.app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(refreshed.status).toBe(200);
    const newCookie = refreshCookieFrom(refreshed)!;
    expect(newCookie).toBeDefined();
    expect(newCookie).not.toBe(cookie);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));

    // Only hashes are stored.
    const stored = await RefreshToken.find().lean();
    expect(stored.every((r) => /^[0-9a-f]{64}$/.test(r.tokenHash))).toBe(true);
    expect(stored.some((r) => cookie.includes(r.tokenHash))).toBe(false);
    expect(await audits('LOGIN_SUCCESS')).toHaveLength(1);
  });

  it('T16: reusing an old refresh token revokes the whole family and logs TOKEN_REUSE', async () => {
    const s = await createUser(t.app, 'alice@example.com');
    const rotated = await request(t.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    const current = refreshCookieFrom(rotated)!;

    const reuse = await request(t.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    expect(reuse.status).toBe(401);
    expect(await audits('TOKEN_REUSE')).toHaveLength(1);

    // The legitimate latest token is now dead too, and so is the access token's session.
    expect((await request(t.app).post('/api/auth/refresh').set('Cookie', current)).status).toBe(
      401,
    );
    expect((await request(t.app).get('/api/auth/me').set(s.auth)).status).toBe(401);
  });

  it('logout revokes the session: the refresh cookie and access token stop working', async () => {
    const s = await createUser(t.app, 'alice@example.com');
    const out = await request(t.app).post('/api/auth/logout').set('Cookie', s.cookie);
    expect(out.status).toBe(204);
    expect((await request(t.app).post('/api/auth/refresh').set('Cookie', s.cookie)).status).toBe(
      401,
    );
    expect((await request(t.app).get('/api/auth/me').set(s.auth)).status).toBe(401);
    expect(await audits('LOGOUT')).toHaveLength(1);
  });

  it('rejects missing, malformed, forged and wrong-algorithm tokens', async () => {
    const s = await createUser(t.app, 'alice@example.com');
    expect((await request(t.app).get('/api/auth/me')).status).toBe(401);
    expect(
      (await request(t.app).get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt')).status,
    ).toBe(401);
    const [h, p] = s.accessToken.split('.');
    const forged = `${h}.${p}.${Buffer.from('forged').toString('base64url')}`;
    expect(
      (await request(t.app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status,
    ).toBe(401);
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${p}.`;
    expect(
      (await request(t.app).get('/api/auth/me').set('Authorization', `Bearer ${none}`)).status,
    ).toBe(401);
  });
});

describe('brute-force protection', () => {
  it('T02: the sixth wrong password within the window is refused with 429 and the lockout is logged', async () => {
    await registerUser(t.app, 'charlie@example.com');
    for (let i = 0; i < SECURITY.maxFailedLogins; i += 1) {
      const res = await request(t.app)
        .post('/api/auth/login')
        .send({ email: 'charlie@example.com', password: 'wrong-password-123' });
      expect(res.status).toBe(401);
    }
    const sixth = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'charlie@example.com', password: 'wrong-password-123' });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(sixth.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    expect(await audits('ACCOUNT_LOCKED')).toHaveLength(1);

    // Even the right password is refused while locked.
    const right = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'charlie@example.com', password: PASSWORD });
    expect(right.status).toBe(429);
  });

  it('the per-IP+email limiter answers with 429 and Retry-After, and logs RATE_LIMITED', async () => {
    const limited = await buildTestApp({
      config: { rateLimits: { global: 1000, auth: 3, register: 100, upload: 100, lookup: 100 } },
    });
    try {
      for (let i = 0; i < 3; i += 1) {
        await request(limited.app)
          .post('/api/auth/login')
          .send({ email: 'ghost@example.com', password: 'x' });
      }
      const res = await request(limited.app)
        .post('/api/auth/login')
        .send({ email: 'ghost@example.com', password: 'x' });
      expect(res.status).toBe(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      // A different email from the same IP is unaffected.
      const other = await request(limited.app)
        .post('/api/auth/login')
        .send({ email: 'other@example.com', password: 'x' });
      expect(other.status).toBe(401);
      await new Promise((r) => setTimeout(r, 50));
      expect((await audits('RATE_LIMITED')).length).toBeGreaterThanOrEqual(1);
    } finally {
      limited.cleanup();
    }
  });

  it('the global limiter returns 429 with Retry-After', async () => {
    const limited = await buildTestApp({
      config: { rateLimits: { global: 2, auth: 100, register: 100, upload: 100, lookup: 100 } },
    });
    try {
      await request(limited.app).get('/api/auth/me');
      await request(limited.app).get('/api/auth/me');
      const res = await request(limited.app).get('/api/auth/me');
      expect(res.status).toBe(429);
      expect(res.headers['retry-after']).toBeDefined();
      expect(res.body.error.code).toBe('RATE_LIMITED');
    } finally {
      limited.cleanup();
    }
  });

  it('T25: unknown email and wrong password give identical responses', async () => {
    await registerUser(t.app, 'alice@example.com');
    const unknown = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password-123' });
    const wrong = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'wrong-password-123' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    const strip = (b: { error: Record<string, unknown> }) => ({ ...b.error, requestId: undefined });
    expect(strip(unknown.body as { error: Record<string, unknown> })).toEqual(
      strip(wrong.body as { error: Record<string, unknown> }),
    );
    expect(Object.keys(unknown.headers).sort()).toEqual(Object.keys(wrong.headers).sort());
  });

  it('T13: a NoSQL operator in the login body is rejected with 400', async () => {
    await registerUser(t.app, 'alice@example.com');
    const res = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: { $ne: '' } });
    expect(res.status).toBe(400);
    const typed = await request(t.app)
      .post('/api/auth/login')
      .send({ email: { $gt: '' }, password: 'x' });
    expect(typed.status).toBe(400);
  });
});

describe('account state changes take effect immediately', () => {
  it('T19: a disabled user with a still-valid access token gets 401, and login is denied', async () => {
    const admin = await createUser(t.app, 'admin@example.com', { admin: true });
    const bob = await createUser(t.app, 'bob@example.com');
    expect((await request(t.app).get('/api/auth/me').set(bob.auth)).status).toBe(200);

    const disable = await request(t.app)
      .patch(`/api/admin/users/${bob.userId}`)
      .set(admin.auth)
      .send({ status: 'disabled' });
    expect(disable.status).toBe(200);

    expect((await request(t.app).get('/api/auth/me').set(bob.auth)).status).toBe(401);
    expect((await request(t.app).post('/api/auth/refresh').set('Cookie', bob.cookie)).status).toBe(
      401,
    );
    const relog = await request(t.app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: PASSWORD });
    expect(relog.status).toBe(401);
    expect(await audits('USER_DISABLED')).toHaveLength(1);
  });

  it('T20: changing the password needs the current one and kills other sessions', async () => {
    await registerUser(t.app, 'alice@example.com');
    const laptop = await login(t.app, 'alice@example.com');
    const phone = await login(t.app, 'alice@example.com');

    const wrong = await request(t.app)
      .post('/api/auth/change-password')
      .set(laptop.auth)
      .send({ currentPassword: 'nope-nope-nope', newPassword: 'a-brand-new-password' });
    expect(wrong.status).toBe(400);

    const ok = await request(t.app)
      .post('/api/auth/change-password')
      .set(laptop.auth)
      .send({ currentPassword: PASSWORD, newPassword: 'a-brand-new-password' });
    expect(ok.status).toBe(200);
    expect(refreshCookieFrom(ok)).toBeDefined();

    expect(
      (await request(t.app).post('/api/auth/refresh').set('Cookie', phone.cookie)).status,
    ).toBe(401);
    expect((await request(t.app).get('/api/auth/me').set(phone.auth)).status).toBe(401);
    expect(
      (
        await request(t.app)
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${ok.body.accessToken}`)
      ).status,
    ).toBe(200);
    await login(t.app, 'alice@example.com', 'a-brand-new-password');
  });

  it('lists sessions and revokes one', async () => {
    await registerUser(t.app, 'alice@example.com');
    const a = await login(t.app, 'alice@example.com');
    const b = await login(t.app, 'alice@example.com');
    const list = await request(t.app).get('/api/sessions').set(a.auth);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    const other = (list.body.items as { id: string; current: boolean }[]).find((s) => !s.current)!;
    expect((await request(t.app).delete(`/api/sessions/${other.id}`).set(a.auth)).status).toBe(204);
    expect((await request(t.app).get('/api/auth/me').set(b.auth)).status).toBe(401);
    expect((await request(t.app).get('/api/auth/me').set(a.auth)).status).toBe(200);
  });
});

describe('roles', () => {
  it('non-admins get 403 on admin routes and the attempt is audited', async () => {
    const bob = await createUser(t.app, 'bob@example.com');
    for (const path of ['/api/admin/users', '/api/admin/audit', '/api/admin/security']) {
      const res = await request(t.app).get(path).set(bob.auth);
      expect(res.status).toBe(403);
    }
    expect((await audits('ACCESS_DENIED')).length).toBe(3);
  });
});

describe('secrets never reach the audit log', () => {
  it('stores no passwords, hashes or tokens in audit entries', async () => {
    const s = await createUser(t.app, 'alice@example.com');
    await request(t.app).post('/api/auth/refresh').set('Cookie', s.cookie);
    const dump = JSON.stringify(await AuditLog.find().lean());
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain('$argon2');
    expect(dump).not.toContain(s.accessToken);
    expect(dump).not.toContain(s.cookie.split('=')[1]);
  });
});
