/*
 * npm run demo:attack — fires real HTTP attacks at the running API and prints
 * Attack / Expected / Actual / Result. Every row must read BLOCKED. Needs `npm run demo:reset`
 * (for the cast) and the API running (npm run dev). Use --url=http://host:port for another server.
 */
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { loadConfig } from '../src/config/env';
import { SECURITY } from '../src/config/constants';
import { connectDb, disconnectDb } from '../src/db';
import { FileModel } from '../src/models/File';
import { User } from '../src/models/User';
import { ApiClient, CAST, apiBase, c, fail, out, table, samples } from './lib';

interface Row {
  attack: string;
  expected: string;
  actual: string;
  blocked: boolean;
}

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function main() {
  const base = apiBase();
  const config = loadConfig();
  const health = await fetch(new URL('/api/health', base)).catch(() => null);
  if (!health?.ok) fail(`The API is not reachable at ${base}. Start it with npm run dev.`);

  // Look up targets the way an attacker would already know them (a shared link, a guessed id).
  await connectDb(config.mongodbUri);
  const alice = await User.findOne({ email: CAST.alice.email }).lean();
  const charlieUser = await User.findOne({ email: CAST.charlie.email }).lean();
  const exam = alice
    ? await FileModel.findOne({ owner: alice._id, originalName: /Exam/ }).lean()
    : null;
  const draft = alice
    ? await FileModel.findOne({ owner: alice._id, originalName: /Research/ }).lean()
    : null;
  await disconnectDb();
  if (!alice || !charlieUser || !exam || !draft)
    fail('Demo data missing. Run npm run demo:reset first.');
  const examId = String(exam!._id);
  const draftId = String(draft!._id);

  const charlie = new ApiClient(base);
  const login = await charlie.login(CAST.charlie.email, CAST.charlie.password);
  if (login.status !== 200)
    fail(
      `Charlie could not sign in (${login.status}). If the account is locked, wait 15 minutes or run demo:reset.`,
    );
  const bob = new ApiClient(base);
  if ((await bob.login(CAST.bob.email, CAST.bob.password)).status !== 200)
    fail('Bob could not sign in.');
  const anon = new ApiClient(base);
  const rows: Row[] = [];
  const add = (attack: string, expected: string, actual: string, blocked: boolean) =>
    rows.push({ attack, expected, actual, blocked });

  // 1. No token
  let r = await anon.request('GET', '/api/files');
  add('No access token', '401', String(r.status), r.status === 401);

  // 2. Forged JWT (signed with a guessed secret, claiming admin)
  const claims = {
    sub: String(charlieUser!._id),
    email: CAST.charlie.email,
    role: 'admin',
    sid: 'forged',
  };
  const forged = jwt.sign(claims, randomBytes(32).toString('hex'), {
    algorithm: 'HS256',
    expiresIn: '15m',
    issuer: SECURITY.jwtIssuer,
    audience: SECURITY.jwtAudience,
  });
  r = await anon.request('GET', '/api/admin/users', { token: forged });
  add('Forged JWT (wrong secret, role admin)', '401', String(r.status), r.status === 401);

  // 2b. alg:none token
  const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ ...claims, iss: SECURITY.jwtIssuer, aud: SECURITY.jwtAudience, exp: Math.floor(Date.now() / 1000) + 900 })}.`;
  r = await anon.request('GET', '/api/admin/users', { token: none });
  add('Unsigned JWT (alg: none)', '401', String(r.status), r.status === 401);

  // 3. Expired token, correctly signed
  const now = Math.floor(Date.now() / 1000);
  const expired = jwt.sign(
    { ...claims, role: 'user', iat: now - 3600, exp: now - 60 },
    config.jwtAccessSecret,
    {
      algorithm: 'HS256',
      issuer: SECURITY.jwtIssuer,
      audience: SECURITY.jwtAudience,
    },
  );
  r = await anon.request('GET', '/api/files', { token: expired });
  add('Expired access token', '401', String(r.status), r.status === 401);

  // 4. IDOR: Charlie requests Alice's file by id
  r = await charlie.request('GET', `/api/files/${examId}/download`);
  const leaked = r.text.includes('%PDF');
  add(
    'IDOR: Charlie downloads Alice’s file',
    '404, no bytes',
    `${r.status}${leaked ? ' + DATA' : ''}`,
    r.status === 404 && !leaked,
  );
  r = await charlie.request('GET', `/api/files/${examId}`);
  add('IDOR: Charlie reads Alice’s file details', '404', String(r.status), r.status === 404);
  r = await charlie.request('POST', `/api/files/${examId}/permissions`, {
    json: { email: CAST.charlie.email, level: 'DOWNLOAD' },
  });
  add('Charlie shares Alice’s file with himself', '404', String(r.status), r.status === 404);

  // 5. VIEW user downloading
  r = await bob.request('GET', `/api/files/${draftId}/download`);
  add('Bob (VIEW only) downloads Research-Draft', '404', String(r.status), r.status === 404);

  // 6. Path traversal file name
  r = await charlie.upload(
    '../../etc/passwd.txt',
    Buffer.from('root:x:0:0:root:/root:/bin/bash\n'),
    'text/plain',
  );
  const stored = (r.body as { file?: { id: string; originalName: string } }).file;
  const safe =
    r.status === 201 ? stored?.originalName === 'passwd.txt' : r.status >= 400 && r.status < 500;
  add(
    'Path traversal name ../../etc/passwd.txt',
    'sanitised',
    r.status === 201 ? `201 as "${stored?.originalName}"` : String(r.status),
    safe,
  );
  if (stored) await charlie.request('DELETE', `/api/files/${stored.id}`);

  // 7. Executable renamed to .pdf
  r = await charlie.upload('invoice.pdf', samples.exe(), 'application/pdf');
  add('.exe renamed to invoice.pdf', '415', String(r.status), r.status === 415);

  // 8. NoSQL injection in the login body
  r = await anon.request('POST', '/api/auth/login', {
    json: { email: { $ne: '' }, password: { $ne: '' } },
    token: null,
  });
  add('NoSQL injection login {"$ne": ""}', '400', String(r.status), r.status === 400);

  // 9. Mass assignment: register with "role": "admin"
  const attacker = { email: 'attacker@demo.test', password: 'Attacker-Demo-Pass-2026' };
  r = await anon.request('POST', '/api/auth/register', {
    json: { ...attacker, role: 'admin', status: 'active' },
    token: null,
  });
  const mallory = new ApiClient(base);
  const ml = await mallory.login(attacker.email, attacker.password);
  const role = ml.status === 200 ? ml.body.user.role : `login ${ml.status}`;
  const adminTry =
    ml.status === 200 ? (await mallory.request('GET', '/api/admin/users')).status : 0;
  add(
    'Register with "role": "admin"',
    'role user, 403',
    `${r.status}, role ${role}, ${adminTry || '-'}`,
    role !== 'admin' && adminTry !== 200,
  );
  if (ml.status === 200) await mallory.request('POST', '/api/auth/logout');

  // 10. Login burst (credential stuffing) against one account
  const victim = `burst-${randomBytes(3).toString('hex')}@demo.test`;
  const statuses: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const res = await anon.request('POST', '/api/auth/login', {
      json: { email: victim, password: `guess-${i}-password` },
      token: null,
    });
    statuses.push(res.status);
  }
  const first429 = statuses.indexOf(429);
  add(
    'Login burst: 8 wrong passwords',
    '429 by attempt 6',
    first429 >= 0 ? `429 at attempt ${first429 + 1}` : statuses.join(','),
    first429 >= 0 && first429 <= 5,
  );

  for (const client of [charlie, bob]) await client.request('POST', '/api/auth/logout');

  out();
  out(c.bold(`Attacks against ${base}`));
  out();
  table(
    ['#', 'Attack', 'Expected', 'Actual', 'Result'],
    rows.map((row, i) => [
      String(i + 1),
      row.attack,
      row.expected,
      row.actual,
      row.blocked ? c.green('BLOCKED') : c.red('NOT BLOCKED'),
    ]),
  );
  const failed = rows.filter((row) => !row.blocked).length;
  out();
  if (failed) fail(`${failed} attack(s) were not blocked.`);
  out(
    `${c.green('✔')} All ${rows.length} attacks BLOCKED. Each attempt is in the audit log; Alice got security alerts for the attempts on her files.`,
  );
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
