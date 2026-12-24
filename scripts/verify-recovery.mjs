/**
 * Verify the recovery repairs: the money, the session secret, and the sync path.
 *
 * Each check here is a claim a shopkeeper or an auditor would act on:
 *
 *   • a trading loss is shown as a loss, not clamped to zero;
 *   • inventory value is stock on hand × cost, not cost of goods already sold;
 *   • a bank or UPI balance nets the money paid out of it;
 *   • a previous-period figure is never invented;
 *   • production refuses to sign sessions without a real secret;
 *   • the sync path no longer deletes records before writing them, and
 *     clients cannot write membership rows.
 *
 * The database half (RLS and the atomic push) runs in verify:database.
 *
 *   npm run verify:recovery
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createRequire } from 'node:module';

import { compiler } from './compilers.mjs';

const root = new URL('..', import.meta.url).pathname;
const outDir = mkdtempSync(join(tmpdir(), 'dukaan-recovery-'));

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok    ${label}`);
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${label}\n        ${error.message}`);
  }
}

async function checkAsync(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok    ${label}`);
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${label}\n        ${error.message}`);
  }
}

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const assertEqual = (actual, expected, message) => {
  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

console.log('Compiling the money, session and sync modules…');

const tsconfig = join(outDir, 'tsconfig.json');
writeFileSync(
  tsconfig,
  JSON.stringify(
    {
      compilerOptions: {
        target: 'es2020',
        lib: ['dom', 'dom.iterable', 'esnext'],
        types: ['node'],
        typeRoots: [join(root, 'node_modules/@types')],
        module: 'node16',
        moduleResolution: 'node16',
        skipLibCheck: true,
        esModuleInterop: true,
        strict: true,
        outDir,
        rootDir: root,
        paths: { '@/*': [`${relative(outDir, root)}/*`] },
      },
      files: [join(root, 'lib/business-data.ts'), join(root, 'lib/security/session.ts'), join(root, 'lib/auth/step-up.ts')],
    },
    null,
    2,
  ),
);

execFileSync(process.execPath, [compiler('api', root).file, '-p', tsconfig], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
});

const require = createRequire(import.meta.url);
const nodeModule = require('node:module');
const resolveFilename = nodeModule._resolveFilename;
nodeModule._resolveFilename = function aliased(request, ...rest) {
  if (typeof request === 'string' && request.startsWith('@/')) {
    const mapped = request.slice(2);
    return resolveFilename.call(this, join(outDir, mapped), ...rest);
  }
  return resolveFilename.call(this, request, ...rest);
};

const money = require(join(outDir, 'lib/business-data.js'));
const session = require(join(outDir, 'lib/security/session.js'));
const stepUp = require(join(outDir, 'lib/auth/step-up.js'));

// ---------------------------------------------------------------- financials
const sale = (amount, account = 'revenue', paymentMethod = 'Cash') => ({
  id: `s${amount}`, type: 'sale', description: 'sale', amount, direction: 'in', account, paymentMethod, date: '2026-10-01',
});
const out = (type, amount, account, paymentMethod) => ({
  id: `o${amount}${type}`, type, description: type, amount, direction: 'out', account, paymentMethod, date: '2026-10-01',
});
const inflow = (amount, account, paymentMethod) => ({
  id: `i${amount}${account}`, type: 'payment', description: 'payment', amount, direction: 'in', account, paymentMethod, date: '2026-10-01',
});

console.log('\nMoney');

check('a trading loss shows as a negative operating profit, not zero', () => {
  const snap = money.summarizeFinancials(
    [sale(1000), out('stock_adjustment', 600, 'inventory'), out('expense', 3000, 'expense', 'Cash')],
    [],
  );
  assertEqual(snap.grossProfit, 400, 'gross profit');
  assertEqual(snap.operatingProfit, -2600, 'operating profit must keep the loss');
  assertEqual(snap.netProfit, -2600, 'net profit must keep the loss');
});

check('inventory value is on-hand × cost, not the cost of goods already sold', () => {
  const products = [
    { itemType: 'product', stock: 10, cost: 60 },
    { itemType: 'product', stock: 4, cost: 25 },
    { itemType: 'service', stock: 0, cost: 6500 },
  ];
  const snap = money.summarizeFinancials([out('stock_adjustment', 9999, 'inventory')], products);
  assertEqual(snap.inventoryValue, 700, 'inventory value');
});

check('bank balance nets money paid out of the bank', () => {
  const snap = money.summarizeFinancials(
    [inflow(5000, 'bank', 'Bank Transfer'), out('payment', 1200, 'bank', 'Bank Transfer')],
    [],
  );
  assertEqual(snap.bankBalance, 3800, 'bank balance');
});

check('UPI balance nets money paid out over UPI', () => {
  const snap = money.summarizeFinancials(
    [inflow(2000, 'upi', 'UPI'), out('payment', 750, 'upi', 'UPI')],
    [],
  );
  assertEqual(snap.upiBalance, 1250, 'UPI balance');
});

check('comparisons carry no invented previous-period figures', () => {
  const snap = money.summarizeFinancials([sale(1000), out('expense', 300, 'expense', 'Cash')], []);
  const rows = money.getComparisonData(snap);
  assert(rows.length === 4, 'four comparison rows');
  assert(rows.every((row) => row.previous === null), `previous must be null, got ${JSON.stringify(rows.map((r) => r.previous))}`);
});

check('insight sentences do not claim a trend the ledger cannot show', () => {
  const snap = money.summarizeFinancials([sale(1000)], []);
  const text = money.getInsights(snap).join(' ');
  assert(!/increased|decreased/i.test(text), `insight claims a trend: ${text}`);
});

// -------------------------------------------------------------------- session
console.log('\nSession secret');

const SAVED = { ...process.env };
function withEnv(patch, fn) {
  const before = { ...process.env };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    process.env = before;
  }
}

check('production refuses to sign sessions without DUKAANOS_SESSION_SECRET', () => {
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: undefined }, () => {
    let threw = false;
    try {
      session.resolveSessionSecret();
    } catch {
      threw = true;
    }
    assert(threw, 'production must throw without a secret');
  });
});

check('production refuses a secret shorter than 32 characters', () => {
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: 'too-short' }, () => {
    let threw = false;
    try {
      session.resolveSessionSecret();
    } catch {
      threw = true;
    }
    assert(threw, 'short secret must be refused in production');
  });
});

check('production accepts a 32+ character secret', () => {
  const secret = 'x'.repeat(40);
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: secret }, () => {
    assertEqual(session.resolveSessionSecret(), secret, 'configured secret');
  });
});

check('development keeps a local fallback so `next dev` still works', () => {
  withEnv({ NODE_ENV: 'development', DUKAANOS_SESSION_SECRET: undefined }, () => {
    assert(session.resolveSessionSecret().startsWith('dukaanos-local::'), 'dev fallback');
  });
});

check('the verification side fails closed without ever throwing at a request', () => {
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: undefined }, () => {
    assertEqual(session.sessionVerificationSecret(), null, 'production with no secret verifies nothing');
  });
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: 'too-short' }, () => {
    assertEqual(session.sessionVerificationSecret(), null, 'a short secret verifies nothing in production');
  });
  const secret = 'y'.repeat(32);
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: secret }, () => {
    assertEqual(session.sessionVerificationSecret(), secret, 'a real secret is the verification key');
  });
});

check('sessionSecretState classifies the deployment the way the runtime enforces it', () => {
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: undefined }, () => {
    assertEqual(session.sessionSecretState(), 'missing', 'unset in production');
  });
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: 'too-short' }, () => {
    assertEqual(session.sessionSecretState(), 'short', 'set too short');
  });
  withEnv({ NODE_ENV: 'development', DUKAANOS_SESSION_SECRET: 'too-short' }, () => {
    assertEqual(session.sessionSecretState(), 'short', 'a short value is a typo in development too');
  });
  withEnv({ NODE_ENV: 'production', DUKAANOS_SESSION_SECRET: 'z'.repeat(32) }, () => {
    assertEqual(session.sessionSecretState(), 'ok', '32 characters clears the floor');
  });
  withEnv({ NODE_ENV: 'development', DUKAANOS_SESSION_SECRET: undefined }, () => {
    assertEqual(session.sessionSecretState(), 'fallback', 'unset in development is the documented fallback');
  });
});

check('the configuration error names the variable and the floor, and carries no key material', () => {
  const message = session.sessionSecretConfigError();
  assert(message.includes('DUKAANOS_SESSION_SECRET'), `names the variable: ${message}`);
  assert(message.includes('32'), `names the floor: ${message}`);
  assert(message.includes('/api/health'), `points at the diagnostic: ${message}`);
  assert(!/\b[A-Za-z0-9_-]{32,}\b/.test(message.replace(/DUKAANOS_SESSION_SECRET/g, '')), 'never embeds a key-shaped blob');
});

check('the configuration error is the exact sentence the 22 locales carry', () => {
  const en = JSON.parse(readFileSync(join(root, 'locales', 'en.json'), 'utf8'));
  const message = session.sessionSecretConfigError();
  assert(en[message] === message, 'locales/en.json no longer carries the sentence the doors say — run `npm run i18n:extract` and regenerate the catalogues');
});

check('start-up classifies the secret and reports the shared error, without logging it', () => {
  const instrumentation = readFileSync(join(root, 'instrumentation.ts'), 'utf8');
  assert(/export async function register/.test(instrumentation), 'instrumentation.ts must export register()');
  assert(instrumentation.includes('sessionSecretState'), 'register() must classify the secret at the server-init boundary');
  assert(instrumentation.includes('sessionSecretConfigError'), 'and report the one shared configuration error');
  assert(
    !/console\.(log|error|warn)\([^)]*\$\{?(process\.env\.DUKAANOS_SESSION_SECRET|configured|secret)\b/.test(instrumentation),
    'the start-up log must never interpolate a secret value',
  );
});

check('every session/proof-minting door refuses the same way before it mints', () => {
  const doors = [
    'app/api/auth/session/route.ts',
    'app/api/auth/password/route.ts',
    'app/api/auth/step-up/route.ts',
    'app/api/subscription/route.ts',
    'app/api/master/route.ts',
  ];
  for (const door of doors) {
    const source = readFileSync(join(root, door), 'utf8');
    assert(source.includes('sessionVerificationSecret'), `${door} must check the signing key`);
    if (door !== 'app/api/team/route.ts') {
      assert(source.includes('sessionSecretConfigError'), `${door} must phrase the gap with the shared sentence`);
    }
  }
  // The callback redeems a single-use link, so it refuses before spending the
  // code and hands the wording to the sign-in screen's `config` notice — which
  // must be the same sentence, or an owner meets two different fixes.
  const callback = readFileSync(join(root, 'app', 'api', 'auth', 'callback', 'route.ts'), 'utf8');
  assert(!callback.includes('sealOwnerSession') && callback.includes("new URL('/auth/reset', appOrigin(request))"), 'obsolete callbacks never mint sessions');
  const authForm = readFileSync(join(root, 'components', 'auth', 'auth-form.tsx'), 'utf8');
  assert(authForm.includes('sessionSecretConfigError'), "the 'config' notice must be the shared sentence");
});

check('/api/health reports the secret’s state without ever sending its value', () => {
  const source = readFileSync(join(root, 'app', 'api', 'health', 'route.ts'), 'utf8');
  assert(source.includes('sessionSecretState'), 'health must classify with the runtime’s own rule');
  assert(!source.includes('${sessionSecret') && !source.includes('${activationSecret') && !source.includes('${trimmed}'), 'health must never interpolate a secret value');
});

console.log('\nStep-up proof');
const stepUpSecret = 'step-up-test-secret-that-is-at-least-32-bytes';
const stepUpUser = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const stepUpSid = '0123456789abcdef01234567';
const issuedAt = 1_800_000_000;
const stepUpToken = await stepUp.createStepUpToken(stepUpUser, stepUpSid, stepUpSecret, issuedAt);
const claims = JSON.parse(Buffer.from(stepUpToken.split('.')[0], 'base64url').toString('utf8'));
await checkAsync('step-up proof carries only the user and live sid with a five-minute lifetime', async () => {
  assertEqual(claims.sub, stepUpUser, 'subject is the verified user');
  assertEqual(claims.sid, stepUpSid, 'proof binds to the current session id');
  assertEqual(claims.iat, issuedAt, 'issued-at time');
  assertEqual(claims.exp - claims.iat, 5 * 60, 'five-minute TTL');
  assert(/^[a-f0-9]{24}$/.test(claims.nonce), 'fresh random nonce');
  assertEqual(stepUp.STEP_UP_COOKIE, 'dukaan.stepup', 'separate proof cookie');
  assert(await stepUp.verifyStepUpToken(stepUpToken, stepUpUser, stepUpSid, stepUpSecret, issuedAt + 299), 'valid just before expiry');
});
await checkAsync('step-up proof refuses another account, another sid, and expiry', async () => {
  assert(!(await stepUp.verifyStepUpToken(stepUpToken, 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', stepUpSid, stepUpSecret, issuedAt + 1)), 'wrong account refused');
  assert(!(await stepUp.verifyStepUpToken(stepUpToken, stepUpUser, stepUpSid + 'x', stepUpSecret, issuedAt + 1)), 'wrong session refused');
  assert(!(await stepUp.verifyStepUpToken(stepUpToken, stepUpUser, stepUpSid, stepUpSecret, issuedAt + 300)), 'expired at the five-minute boundary');
});
await checkAsync('step-up proof fails closed on tampering, a missing secret, and malformed input', async () => {
  const [payload, signature] = stepUpToken.split('.');
  assert(!(await stepUp.verifyStepUpToken(`${payload}.${'A'.repeat(signature.length)}`, stepUpUser, stepUpSid, stepUpSecret, issuedAt + 1)), 'tampered signature refused');
  assert(!(await stepUp.verifyStepUpToken(`${payload.slice(0, -1)}A.${signature}`, stepUpUser, stepUpSid, stepUpSecret, issuedAt + 1)), 'tampered payload refused');
  assert(!(await stepUp.verifyStepUpToken(stepUpToken, stepUpUser, stepUpSid, null, issuedAt + 1)), 'missing secret refused');
  assert(!(await stepUp.verifyStepUpToken('malformed', stepUpUser, stepUpSid, stepUpSecret, issuedAt + 1)), 'malformed token refused');
});

// Restore the environment exactly as it was.
for (const key of Object.keys(process.env)) if (!(key in SAVED)) delete process.env[key];
Object.assign(process.env, SAVED);

// ----------------------------------------------------------------- sync (static)
console.log('\nSync path (static guarantees)');

const syncSource = readFileSync(join(root, 'app/api/sync/route.ts'), 'utf8');
const storeSource = readFileSync(join(root, 'lib/store.tsx'), 'utf8');
check('the restore path is wired into the store', () => {
  assert(storeSource.includes('readOperatingRecords()'), 'store does not restore the complete operating snapshot');
  assert(/mergeSnapshot\(current,\s*remote.snapshot\)/.test(storeSource), 'cloud records never reach local state');
});
check('hosted reset stays disabled while writes are gated', () => {
  assert(syncSource.includes('neonWritesEnabled'), 'missing write gate');
  assert(syncSource.includes('export async function DELETE'), 'reset endpoint vanished');
  assert(syncSource.includes('|| reset) return json(') && syncSource.includes('return mutate(request, true)'), 'destructive reset must refuse');
});
rmSync(outDir, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
