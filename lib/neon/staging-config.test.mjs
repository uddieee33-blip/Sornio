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

test('a plain-HTTP public origin is not a staging shape, localhost is', () => {
  const httpStaging = validateNeonStagingConfig(
    { ...STAGING_ENV, NEXT_PUBLIC_APP_URL: 'http://staging.example.com' },
    { requireStaging: true },
  );
  assert.equal(check(httpStaging, 'app-url').ok, false);
  assert.equal(httpStaging.ok, false);
  const localDev = validateNeonStagingConfig(
    { ...STAGING_ENV, NEXT_PUBLIC_APP_URL: 'http://localhost:3000' },
    { requireStaging: true },
  );
  assert.equal(check(localDev, 'app-url').ok, true);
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
