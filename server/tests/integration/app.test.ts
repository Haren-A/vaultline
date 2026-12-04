import request from 'supertest';
import { buildTestApp } from '../helpers';
import type { TestApp } from '../helpers';

const built: TestApp[] = [];
async function make(opts: Parameters<typeof buildTestApp>[0] = {}) {
  const t = await buildTestApp(opts);
  built.push(t);
  return t.app;
}
afterAll(() => built.forEach((t) => t.cleanup()));

describe('GET /api/health', () => {
  it('returns 200 when the database answers', async () => {
    const res = await request(await make()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('returns 503 when the database is down', async () => {
    const app = await make({ pingDb: () => Promise.resolve(false) });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'down' });
  });
});

describe('API hardening baseline', () => {
  let app: Awaited<ReturnType<typeof make>>;
  beforeAll(async () => {
    app = await make();
  });

  it('sets strict security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('issues a request id, and only echoes a safe incoming one', async () => {
    const generated = await request(app).get('/api/health');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const safe = await request(app).get('/api/health').set('X-Request-Id', 'trace-12345678');
    expect(safe.headers['x-request-id']).toBe('trace-12345678');

    const hostile = await request(app)
      .get('/api/health')
      .set('X-Request-Id', '"><script>alert(1)</script> INJECTED');
    expect(hostile.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns the standard error shape for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found', requestId: expect.any(String) },
    });
  });

  it('rejects NoSQL operator keys in the body and query with 400', async () => {
    const body = await request(app)
      .post('/api/anything')
      .send({ email: 'a@b.c', password: { $ne: '' } });
    expect(body.status).toBe(400);
    expect(body.body.error.code).toBe('VALIDATION_ERROR');

    const query = await request(app).get('/api/files?filter[$gt]=1');
    expect(query.status).toBe(400);
  });

  it('rejects malformed and oversized JSON without leaking parser details', async () => {
    const malformed = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Malformed request body',
    });

    const big = await request(app)
      .post('/api/anything')
      .send({ blob: 'x'.repeat(200 * 1024) });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('allows configured origins with credentials and refuses others', async () => {
    const ok = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');

    const evil = await request(app).get('/api/files').set('Origin', 'https://evil.example');
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('FORBIDDEN');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('error handler', () => {
  it('T27 hides stack traces in production', async () => {
    const app = await make({
      production: true,
      pingDb: () => Promise.reject(new Error('boom: internal detail')),
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
      requestId: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain('boom');
  });

  it('includes the stack outside production for debugging', async () => {
    const app = await make({ pingDb: () => Promise.reject(new Error('boom')) });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(500);
    expect(res.body.error.stack).toContain('boom');
  });
});
