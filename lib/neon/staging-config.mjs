/**
 * Shape-only validation of the Neon staging environment.
 *
 * One pure validator, two consumers: `hosted.ts` enforces the hosted-critical
 * checks on every request setup (fail closed, as before), and
 * `scripts/verify-neon-staging-config.mjs` runs the full staging set as an
 * operator preflight before a staging deployment is attempted. The
 * preflight runs in strict mode (`requireStaging`): the app URL must be a
 * dedicated public HTTPS origin (localhost/loopback rejected) and every
 * activation flag must still be off.
 *
 * This module returns check names and booleans only — never env values — so
 * its output is safe to paste into an issue or a CI log. It proves shape, not
 * reachability: a passing result says the configuration *could* work, never
 * that the provider, database or account holders have been exercised.
 */

const NEON_HOST_SUFFIX = '.neon.tech';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Loopback and local-only hostnames. Beyond the exact loopback names this
 * catches the whole 127.0.0.0/8 block, `*.localhost` (which resolvers map to
 * loopback), and `0.0.0.0`, which browsers treat as this machine. A staging
 * origin must be a dedicated public host — none of these may ever be
 * registered as a provider trusted origin.
 */
function isLoopbackOrLocal(hostname) {
  // WHATWG URL keeps the brackets on IPv6 literals ('[::1]'); strip them so
  // the comparison is against the bare address.
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return LOCAL_HOSTNAMES.has(host) ||
    host === '0.0.0.0' ||
    host.endsWith('.localhost') ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}
const PLACEHOLDER_ORIGINS = ['your-project', 'your_project'];

function parseUrl(value) {
  try {
    return new URL(value ?? '');
  } catch {
    return null;
  }
}

function neonHttpsUrl(value) {
  const url = parseUrl(value);
  return Boolean(url) &&
    url.protocol === 'https:' &&
    url.hostname.endsWith(NEON_HOST_SUFFIX) &&
    !url.username && !url.password && !url.search && !url.hash;
}

function databaseUrl(value) {
  const url = parseUrl(value);
  if (!url) return false;
  const params = [...url.searchParams.keys()];
  return ['postgres:', 'postgresql:'].includes(url.protocol) &&
    url.username === 'sornio_neon_runtime' &&
    Boolean(url.password) &&
    url.pathname === '/sornio' &&
    url.hostname.endsWith(NEON_HOST_SUFFIX) &&
    url.searchParams.getAll('sslmode').length === 1 &&
    url.searchParams.get('sslmode') === 'verify-full' &&
    params.every(key => key === 'sslmode' || key === 'channel_binding');
}

function stagingAppUrl(value, strict) {
  const trimmed = (value ?? '').trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed) || /[\s\\]/.test(trimmed)) return false;
  const url = parseUrl(trimmed);
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
  if (PLACEHOLDER_ORIGINS.some(placeholder => url.hostname.includes(placeholder))) return false;
  if (strict) {
    // A real staging origin is a dedicated public HTTPS host: no plain HTTP,
    // no localhost or loopback address, ever. Localhost is a developer's
    // machine, not something to register as a provider trusted origin.
    return url.protocol === 'https:' && !isLoopbackOrLocal(url.hostname);
  }
  // Local-development shape only: plain HTTP is acceptable on loopback,
  // HTTPS anywhere well-formed is acceptable. This branch never gates a
  // staging verdict (requireStaging=false) and never runs at request time.
  return url.protocol === 'https:' || isLoopbackOrLocal(url.hostname);
}

export function validateNeonStagingConfig(env = {}, { requireStaging = false } = {}) {
  const checks = [
    { name: 'auth-base-url', severity: 'error', ok: neonHttpsUrl(env.NEON_AUTH_BASE_URL) },
    { name: 'cookie-secret', severity: 'error', ok: (env.NEON_AUTH_COOKIE_SECRET ?? '').length >= 32 },
    { name: 'database-url', severity: 'error', ok: databaseUrl(env.NEON_DATABASE_URL) },
    { name: 'session-secret', severity: 'staging', ok: (env.DUKAANOS_SESSION_SECRET ?? '').trim().length >= 32 },
    { name: 'app-url', severity: 'staging', ok: stagingAppUrl(env.NEXT_PUBLIC_APP_URL, requireStaging) },
    { name: 'hosted-mode', severity: 'staging', ok: env.NEXT_PUBLIC_SORNIO_HOSTED_MODE === 'neon' },
    // Pre-activation safety: in strict staging mode any unexpectedly enabled
    // activation flag fails the preflight. A future approved activation
    // rehearsal must change this deliberately — there is no bypass switch.
    // In request-time mode these are informational only (severity 'staging'),
    // so hosted authorization behavior is unchanged.
    { name: 'writes-flag-off', severity: 'staging', ok: env.SORNIO_NEON_WRITES_ENABLED !== '1' },
    { name: 'enrollment-flag-off', severity: 'staging', ok: env.SORNIO_NEON_ENROLLMENT_ENABLED !== '1' },
    { name: 'team-flag-off', severity: 'staging', ok: env.SORNIO_NEON_TEAM_ENABLED !== '1' },
  ];
  const ok = checks.every(check =>
    check.ok || (!requireStaging && check.severity === 'staging'));
  return {
    ok,
    checks,
    flags: {
      writes: env.SORNIO_NEON_WRITES_ENABLED === '1',
      enrollment: env.SORNIO_NEON_ENROLLMENT_ENABLED === '1',
      team: env.SORNIO_NEON_TEAM_ENABLED === '1',
    },
  };
}
