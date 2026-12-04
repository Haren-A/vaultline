import { randomBytes } from 'node:crypto';
import { EnvValidationError, loadConfig, parseDuration } from '../../src/config/env';

const valid = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://localhost:27017/test',
  CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
  MASTER_KEY: randomBytes(32).toString('base64'),
  JWT_ACCESS_SECRET: randomBytes(64).toString('base64url'),
  JWT_REFRESH_SECRET: randomBytes(64).toString('base64url'),
});

function issuesFor(env: NodeJS.ProcessEnv): string[] {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof EnvValidationError) return err.issues;
    throw err;
  }
  return [];
}

describe('loadConfig', () => {
  it('accepts a valid environment and applies defaults', () => {
    const config = loadConfig(valid());
    expect(config.port).toBe(4000);
    expect(config.corsOrigins).toEqual(['http://localhost:5173', 'https://app.example.com']);
    expect(config.accessTokenTtlSeconds).toBe(900);
    expect(config.refreshTokenTtlSeconds).toBe(7 * 86400);
    expect(config.maxFileSizeBytes).toBe(50 * 1024 * 1024);
    expect(config.userQuotaBytes).toBe(1024 * 1024 * 1024);
    expect(config.masterKey).toHaveLength(32);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('refuses to start without a master key', () => {
    const env = valid();
    delete env.MASTER_KEY;
    expect(issuesFor(env).join()).toMatch(/MASTER_KEY/);
  });

  it.each([
    ['16 bytes', randomBytes(16).toString('base64')],
    ['33 bytes', randomBytes(33).toString('base64')],
    ['not base64', '!!!not-base64!!!'],
  ])('rejects a master key that is %s', (_label, key) => {
    expect(issuesFor({ ...valid(), MASTER_KEY: key }).join()).toMatch(/MASTER_KEY/);
  });

  it('rejects short JWT secrets and identical access/refresh secrets', () => {
    expect(issuesFor({ ...valid(), JWT_ACCESS_SECRET: 'short' }).join()).toMatch(
      /JWT_ACCESS_SECRET must be at least 64/,
    );
    const same = randomBytes(64).toString('base64url');
    expect(
      issuesFor({ ...valid(), JWT_ACCESS_SECRET: same, JWT_REFRESH_SECRET: same }).join(),
    ).toMatch(/JWT_REFRESH_SECRET must differ/);
  });

  it('rejects malformed URIs, origins and durations', () => {
    const issues = issuesFor({
      ...valid(),
      MONGODB_URI: 'http://nope',
      CORS_ORIGINS: 'not a url',
      ACCESS_TOKEN_TTL: 'forever',
    }).join('\n');
    expect(issues).toMatch(/MONGODB_URI/);
    expect(issues).toMatch(/CORS_ORIGINS/);
    expect(issues).toMatch(/ACCESS_TOKEN_TTL/);
  });

  it('never includes secret values in error messages', () => {
    const secret = 'S3cr3t-value-that-must-not-leak';
    const issues = issuesFor({ ...valid(), MASTER_KEY: secret, JWT_ACCESS_SECRET: secret });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.join()).not.toContain(secret);
  });

  it('keeps secrets non-enumerable so they never serialize', () => {
    const env = valid();
    const config = loadConfig(env);
    const serialized = JSON.stringify(config);
    expect(serialized).not.toContain(env.MASTER_KEY);
    expect(serialized).not.toContain(env.JWT_ACCESS_SECRET);
    expect(Object.keys({ ...config })).not.toContain('masterKey');
    expect(config.jwtAccessSecret).toBe(env.JWT_ACCESS_SECRET);
  });
});

describe('parseDuration', () => {
  it.each([
    ['30s', 30],
    ['15m', 900],
    ['2h', 7200],
    ['7d', 604800],
  ])('parses %s', (input, seconds) => {
    expect(parseDuration(input)).toBe(seconds);
  });

  it('throws on invalid input', () => {
    expect(() => parseDuration('15')).toThrow(/Invalid duration/);
    expect(() => parseDuration('1w')).toThrow(/Invalid duration/);
  });
});
