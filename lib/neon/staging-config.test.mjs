import assert from 'node:assert/strict';
import test from 'node:test';
import { validateNeonStagingConfig } from './staging-config.mjs';

const STAGING_ENV = {
  NEON_AUTH_BASE_URL: 'https://ep-example.aws-ap-southeast-1.aws.neon.tech/neondb/auth',
  NEON_AUTH_COOKIE_SECRET: 'x'.repeat(40),
  NEON_DATABASE_URL: 'postgres://sornio_neon_runtime:pw@ep-example.aws-ap-southeast-1.aws.neon.tech/sornio?sslmode=verify-full',
  DUKAANOS_SESSION_SECRET: 'y'.repeat(40),
  NEXT_PUBLIC_APP_URL: 'https://staging.example.com',
  NEXT_PUBLIC_SORNIO_HOSTED_MODE: 'neon',
};

const check = (result, name) => result.checks.find(candidate => candidate.name === name);

test('a complete staging shape passes with every flag reported off', () => {
  const result = validateNeonStagingConfig(STAGING_ENV, { requireStaging: true });
  assert.equal(result.ok, true);
  assert.ok(result.checks.every(candidate => candidate.ok));
  assert.deepEqual(result.flags, { writes: false, enrollment: false, team: false });
});

test('hosted-critical checks are enforced even without the staging requirement', () => {
  const result = validateNeonStagingConfig({}, { requireStaging: false });
  assert.equal(result.ok, false);
  assert.equal(check(result, 'auth-base-url').ok, false);
  assert.equal(check(result, 'cookie-secret').ok, false);
  assert.equal(check(result, 'database-url').ok, false);
  // Staging-only failures alone never fail the request-time verdict.
  const hostedOnly = validateNeonStagingConfig({
    NEON_AUTH_BASE_URL: STAGING_ENV.NEON_AUTH_BASE_URL,
    NEON_AUTH_COOKIE_SECRET: STAGING_ENV.NEON_AUTH_COOKIE_SECRET,
    NEON_DATABASE_URL: STAGING_ENV.NEON_DATABASE_URL,
  });
  assert.equal(hostedOnly.ok, true);
  assert.equal(check(hostedOnly, 'session-secret').ok, false);
});

test('strict staging requires a public HTTPS origin: HTTP and loopback are rejected', () => {
  const rejected = [
    'http://staging.example.com',
    'https://localhost',
    'http://localhost:3000',
    'https://api.localhost',
    'http://127.0.0.1:3000',
    'https://127.0.0.1',
    'https://127.5.0.9',
    'https://[::1]',
    'https://0.0.0.0',
  ];
  for (const origin of rejected) {
    const result = validateNeonStagingConfig(
      { ...STAGING_ENV, NEXT_PUBLIC_APP_URL: origin },
      { requireStaging: true },
    );
    assert.equal(check(result, 'app-url').ok, false, origin);
    assert.equal(result.ok, false, origin);
  }
});

test('strict staging rejects credentials, paths, query strings, fragments and placeholders', () => {
  const rejected = [
    'https://user:pass@staging.example.com',
    'https://staging.example.com/path',
    'https://staging.example.com/?next=/console',
    'https://staging.example.com/#frag',
    'https://your-project.neon.tech',
  ];
  for (const origin of rejected) {
    const result = validateNeonStagingConfig(
      { ...STAGING_ENV, NEXT_PUBLIC_APP_URL: origin },
      { requireStaging: true },
    );
    assert.equal(check(result, 'app-url').ok, false, origin);
    assert.equal(result.ok, false, origin);
  }
});

test('local-development mode still permits a localhost origin', () => {
  const localDev = validateNeonStagingConfig(
    { ...STAGING_ENV, NEXT_PUBLIC_APP_URL: 'http://localhost:3000' },
    { requireStaging: false },
  );
  assert.equal(check(localDev, 'app-url').ok, true);
  assert.equal(localDev.ok, true);
});

test('strict staging fails closed when any activation flag is unexpectedly on', () => {
  const cases = [
    ['SORNIO_NEON_WRITES_ENABLED', 'writes-flag-off', 'writes'],
    ['SORNIO_NEON_ENROLLMENT_ENABLED', 'enrollment-flag-off', 'enrollment'],
    ['SORNIO_NEON_TEAM_ENABLED', 'team-flag-off', 'team'],
  ];
  for (const [variable, checkName, flagName] of cases) {
    const result = validateNeonStagingConfig(
      { ...STAGING_ENV, [variable]: '1' },
      { requireStaging: true },
    );
    assert.equal(result.ok, false, variable);
    assert.equal(check(result, checkName).ok, false, variable);
    assert.equal(result.flags[flagName], true, variable);
  }
});

test('request-time mode ignores activation flags, exactly as hosted.ts requires', () => {
  const result = validateNeonStagingConfig({
    NEON_AUTH_BASE_URL: STAGING_ENV.NEON_AUTH_BASE_URL,
    NEON_AUTH_COOKIE_SECRET: STAGING_ENV.NEON_AUTH_COOKIE_SECRET,
    NEON_DATABASE_URL: STAGING_ENV.NEON_DATABASE_URL,
    SORNIO_NEON_WRITES_ENABLED: '1',
    SORNIO_NEON_ENROLLMENT_ENABLED: '1',
    SORNIO_NEON_TEAM_ENABLED: '1',
  });
  assert.equal(result.ok, true);
  assert.equal(check(result, 'writes-flag-off').ok, false);
  assert.deepEqual(result.flags, { writes: true, enrollment: true, team: true });
});

test('query parameters beyond sslmode and channel_binding invalidate the database shape', () => {
  const mutated = validateNeonStagingConfig({
    ...STAGING_ENV,
    NEON_DATABASE_URL: `${STAGING_ENV.NEON_DATABASE_URL}&connect_timeout=5`,
  }, { requireStaging: true });
  assert.equal(check(mutated, 'database-url').ok, false);
});

test('the report never carries env values', () => {
  const result = validateNeonStagingConfig(STAGING_ENV, { requireStaging: true });
  const rendered = JSON.stringify(result);
  assert.equal(rendered.includes('ep-example'), false);
  assert.equal(rendered.includes(STAGING_ENV.NEON_AUTH_COOKIE_SECRET), false);
  assert.equal(rendered.includes('staging.example.com'), false);
});
