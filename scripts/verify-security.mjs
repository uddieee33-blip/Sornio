#!/usr/bin/env node

/**
 * Verify the security layer against the claims it makes.
 *
 * Security regressions do not look like bugs. Nobody files a ticket saying
 * "the Content-Security-Policy quietly gained `'unsafe-inline'` in a merge
 * three weeks ago"; the app works perfectly either way, which is exactly the
 * problem. The only defence is a script that re-reads the invariants every
 * build and refuses to be polite about it.
 *
 * Each check below exists because of a specific way this layer could silently
 * stop protecting anyone:
 *
 *   1. **The strict CSP is actually strict.** `'unsafe-inline'` in `script-src`
 *      turns the whole policy into decoration — it is the single change most
 *      likely to be made in good faith by someone fixing a third-party widget.
 *   2. **The nonce is never baked into a static file.** A nonce written at
 *      build time is reused on every response forever, which is worse than no
 *      nonce because it reads as protection.
 *   3. **Dangerous sinks stay shut.** `object-src`, `base-uri`, `form-action`:
 *      each one is a documented CSP bypass when left open, and none of them
 *      is ever needed by this product.
 *   4. **The penalty box runs before the rate limiter.** Reversed, every
 *      request from a banned fingerprint still pays for a full rate-limit
 *      evaluation — the ordering *is* the defence.
 *   5. **Every mutating API route has a bucket.** A new endpoint that nobody
 *      added to `rateLimits` silently inherits the most generous one.
 *   6. **The CSRF exemption list is exactly one path.** Exemptions are added
 *      under deadline pressure and never removed.
 *   7. **No probe path shadows a real route.** `probePaths` 404s instantly;
 *      adding `/admin` to it the week someone ships `/admin` takes the
 *      feature off the air with no error anywhere.
 *   8. **security.txt has not expired.** RFC 9116 says an expired file is
 *      invalid, and a stale contact address is how a real report gets dropped.
 *   9. **The host builds what CI proved.** `vercel.json` pins the build
 *      command, the install command, and — through `engines.node` — the
 *      runtime. A host that resolves its own dependency tree, or picks its own
 *      Node version, makes every green CI run irrelevant; and a cold build
 *      that fails for want of either reads exactly like a code regression.
 *
 * Run: npm run verify:security
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const exists = (...parts) => fs.existsSync(path.join(ROOT, ...parts));

const policy = JSON.parse(read('lib', 'security', 'policy.json'));
const headers = read('lib', 'security', 'headers.ts');
const proxy = read('proxy.ts');
const nextConfig = read('next.config.js');
const rateLimit = read('lib', 'security', 'rate-limit.ts');

/** Comments explain the rules; they are not the rules. Strip before matching. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

const failures = [];
const notes = [];
const passed = [];

function check(label, condition, detail) {
  if (condition) passed.push(label);
  else failures.push(`${label} — ${detail}`);
}

/* ------------------------------------------------------- 1. the strict CSP */

const csp = policy.csp;
const scriptSrc = csp['script-src'] ?? [];

check(
  'script-src has no unsafe-inline',
  !scriptSrc.includes("'unsafe-inline'"),
  "lib/security/policy.json script-src contains 'unsafe-inline'. That single token makes the rest of the policy decorative — an injected <script> runs regardless of every other directive.",
);

check(
  'script-src has no unsafe-eval',
  !scriptSrc.includes("'unsafe-eval'"),
  "lib/security/policy.json script-src contains 'unsafe-eval'.",
);

check(
  'strict posture emits a nonce and strict-dynamic',
  headers.includes("'strict-dynamic'") && /nonce-\$\{|nonce-' \+|'nonce-/.test(headers),
  "buildContentSecurityPolicy no longer emits a nonce with 'strict-dynamic'. Without it, script-src 'self' is bypassable through any script-serving path on this origin.",
);

check(
  'Trusted Types are required',
  (csp['require-trusted-types-for'] ?? []).includes("'script'"),
  'require-trusted-types-for is no longer set. innerHTML becomes a live XSS sink again.',
);

/*
 * …and the build has to be one that can live with them.
 *
 * This pairing is the whole point: webpack's client runtime creates and uses
 * the `nextjs#bundler` policy the allow-list names, Turbopack's assigns
 * `script.src` as a plain string and is therefore blocked on every chunk —
 * a production app that renders and then never hydrates. Requiring both halves
 * to move together is what stops a future "faster builds" change from shipping
 * a dead site, and stops someone dropping the directives to fix a bundler.
 */
const manifest = JSON.parse(read('package.json'));
check(
  'the build toolchain is one that honours Trusted Types',
  /--webpack/.test(manifest.scripts?.build ?? ''),
  'npm run build no longer passes --webpack while the CSP still requires Trusted Types. Turbopack\'s runtime sets script.src as a plain string, so every client chunk is blocked under require-trusted-types-for: the production console renders its server HTML and never hydrates. Either build with --webpack or drop the directives from policy.json — not one of the two.',
);

/*
 * …and the deployment host has to run that script, not its own idea of a Next
 * build. A host that runs bare `next build` gets Turbopack on Next 16 and the
 * same dead page, with a green deployment and a 200 response.
 */
const vercelConfig = exists('vercel.json') ? JSON.parse(read('vercel.json')) : null;
check(
  'the deployment host builds with the same toolchain',
  vercelConfig !== null && /(npm|yarn|pnpm) run build|--webpack/.test(vercelConfig.buildCommand ?? ''),
  'vercel.json is missing or does not run `npm run build`. A host that runs bare `next build` is building with Turbopack, whose runtime cannot satisfy require-trusted-types-for: the deployment reports success, serves 200, and never hydrates.',
);

/*
 * …and it has to install what CI installs, on the Node version CI proves.
 * The host's default install is `npm install`, which re-resolves the floating
 * ranges in package.json against the live registry instead of reading
 * package-lock.json. Two builds of the same commit can then install different
 * trees, and a cold build that meets a registry hiccup fails in a way no local
 * run reproduces — the failure looks like the code changed when nothing did.
 * `engines.node` is the same argument about the runtime: Vercel reads it
 * whenever the project carries no dashboard override, so the host cannot drift
 * to a Node version this tree has never been built on.
 */
const ciWorkflow = exists('.github', 'workflows', 'ci.yml') ? read('.github', 'workflows', 'ci.yml') : '';
const ciNodeVersion = ciWorkflow.match(/node-version:\s*['"]?(\d+(?:\.\d+)*(?:\.\d+)?)/)?.[1] ?? '';
check(
  'the deployment host installs what CI installs',
  vercelConfig?.installCommand === 'npm ci' && /\brun:\s*npm ci\b/.test(ciWorkflow),
  'vercel.json no longer pins installCommand to `npm ci`, or ci.yml stopped using it. Without the pin the host runs `npm install` and resolves the dependency tree from the registry at build time, so a green CI run no longer says anything about what the deployment installed.',
);
check(
  'the deployment host runs the Node version CI proves',
  ciNodeVersion !== '' && String(manifest.engines?.node ?? '').startsWith(ciNodeVersion),
  `package.json engines.node does not match the node-version ci.yml builds on (${ciNodeVersion || 'unreadable'}). A host with no dashboard override picks its Node version from engines, so an unpinned or mismatched engines means the deployment is built on a runtime this tree has never been verified against.`,
);

check(
  'upgrade-insecure-requests is a strict-posture control',
  /posture === 'strict'\)\s*\{[\s\S]{0,900}?directives\['upgrade-insecure-requests'\]/.test(headers),
  "upgrade-insecure-requests is emitted outside the strict posture. A production build served over plain HTTP — a local next start, or a hosted preview — has every same-origin fetch rewritten to https, so half the console fails with ERR_SSL_PROTOCOL_ERROR.",
);

check(
  'inline event handlers are refused',
  (csp['script-src-attr'] ?? []).includes("'none'"),
  "script-src-attr is not 'none', so an injected onclick= attribute executes.",
);

/* --------------------------------------------- 2. no nonce in static config */

check(
  'next.config.js ships no nonce',
  !/nonce-/.test(withoutComments(nextConfig)),
  'next.config.js contains a nonce. A header written at build time is reused on every response for the life of the deployment, which is strictly worse than having none — it looks like protection and is not.',
);

check(
  'the static fallback is documented as the weaker policy',
  /fallback/i.test(nextConfig),
  'next.config.js no longer explains that its CSP is the weaker fallback overwritten by proxy.ts. Without that note the next reader will "fix" the strict policy to match it.',
);

/* --------------------------------------------------- 3. dangerous sinks shut */

for (const [directive, expected] of [
  ['object-src', "'none'"],
  ['base-uri', "'none'"],
  ['frame-src', "'none'"],
  ['child-src', "'none'"],
]) {
  check(
    `${directive} is ${expected}`,
    (csp[directive] ?? []).includes(expected),
    `${directive} is "${(csp[directive] ?? []).join(' ') || 'absent'}". This is a documented CSP bypass and the product has no use for it.`,
  );
}

check(
  "form-action is 'self'",
  JSON.stringify(csp['form-action'] ?? []) === JSON.stringify(["'self'"]),
  'form-action must be self: without it an injected <form> can post a session straight off-origin.',
);

/* --------------------------------------------------------- 4. proxy ordering */

const penaltyAt = proxy.search(/penaltyRemainingMs/);
const limitAt = proxy.search(/\bconsume\(|rateLimit\(|checkRateLimit\(/);

check(
  'the penalty box runs before the rate limiter',
  penaltyAt !== -1 && limitAt !== -1 && penaltyAt < limitAt,
  penaltyAt === -1
    ? 'proxy.ts never calls penaltyRemainingMs — the penalty box is dead code.'
    : 'the rate limiter runs before the penalty box. Reversed, a banned fingerprint still costs a full rate-limit evaluation on every request, which is the cost the penalty box exists to avoid.',
);

check(
  'every throttle records a strike',
  /recordThrottle\(/.test(proxy),
  'proxy.ts never calls recordThrottle, so the penalty box can never fill and will never trigger.',
);

/*
 * …but only a write may earn one.
 *
 * This started as the opposite rule and it was wrong in a way that took a
 * browser to find: a console page view makes several read-only API calls, so an
 * owner clicking through screens collected 429s on their own identity reads, and
 * four of those put them in a penalty box that refused every page for minutes.
 * The guard is checked textually because the rule it encodes is the point.
 */
const throttleAt = proxy.search(/recordThrottle\(/);
const strikeGuard = throttleAt === -1 ? '' : proxy.slice(Math.max(0, throttleAt - 500), throttleAt);

check(
  'a throttled read never earns a strike',
  /\bsafe\b|isSafeMethod/.test(strikeGuard),
  'recordThrottle is called unconditionally. A throttled read would feed the penalty box, so a person browsing their own console at ordinary speed can lock themselves out of it.',
);

check(
  'reads are budgeted more generously than writes',
  (policy.rateLimits.apiRead?.limit ?? 0) > (policy.rateLimits.api?.limit ?? 0) &&
    (policy.rateLimits.burstApiRead?.limit ?? 0) > (policy.rateLimits.burstApi?.limit ?? 0),
  'the read buckets are not larger than the write buckets. A page view costs one document plus a handful of reads, so budgeting reads like credential attempts is how the console throttles itself.',
);

/*
 * The console warms its own routes — the sidebar's links prefetch as they come
 * into view and `RouteWarmup` walks the sidebar order on idle. One visit to
 * /home is around forty-five prefetches against a dozen real requests. Charging
 * those to the page budget a person's click draws on is self-throttling: the
 * owner reaches the ceiling by using the app and the next screen they open is
 * answered with "Too many requests". Prefetches therefore get their own two
 * buckets, and this pair of checks is what keeps the split from being quietly
 * undone.
 */
check(
  'speculative prefetches are billed apart from navigation',
  /isPrefetchRequest\s*\(/.test(proxy) &&
    /speculative/.test(proxy) &&
    /prefetch/.test(proxy) &&
    /RATE_TABLE\.prefetch\b/.test(proxy),
  'proxy.ts no longer routes Next.js prefetches to their own bucket. Prefetch traffic (the sidebar links and the idle route warmer) would consume the page budget, and the owner gets 429s on pages they actually opened.',
);

check(
  'prefetch budgets are at least as generous as the navigation they precede',
  (policy.rateLimits.prefetch?.limit ?? 0) >= (policy.rateLimits.page?.limit ?? 0) &&
    (policy.rateLimits.burstPrefetch?.limit ?? 0) >= (policy.rateLimits.burstPage?.limit ?? 0),
  'the prefetch buckets are smaller than the page buckets. The app prefetches its own screens in bursts of dozens, so a prefetch budget below the navigation budget means the ceiling is reached while the app is simply warming itself.',
);

/*
 * …and the app must not spend that budget fetching pages the owner cannot
 * open. A locked module's prefetch is answered with a redirect to the paywall,
 * so warming it costs two requests per module per page view and fetches a page
 * the click would have fetched anyway. On a free plan that is most of the menu,
 * which is how fifteen wasted requests per page view ended up in the
 * navigation budget.
 */
const navigation = read('components', 'layout', 'navigation-sections.tsx');
const routeWarmup = read('components', 'perf', 'route-warmup.tsx');
check(
  'the console never prefetches a module the plan does not open',
  /checkPlanAccess\s*\(/.test(withoutComments(navigation)) &&
    /prefetch=\{open\}/.test(navigation) &&
    /checkPlanAccess\s*\(/.test(withoutComments(routeWarmup)),
  'the sidebar or the route warmer prefetches without consulting the plan. Locked modules then answer with a redirect to the paywall, so every console page view spends its navigation budget fetching screens the owner cannot open.',
);

check(
  'a per-request nonce is minted',
  /x-nonce/i.test(proxy) && /randomToken\(|getRandomValues|randomUUID/.test(withoutComments(proxy)),
  'proxy.ts no longer mints a per-request nonce, so the strict CSP has nothing to authorise its own bootstrap with.',
);

/* -------------------------------------------------- 5. buckets for endpoints */

const apiDir = path.join(ROOT, 'app', 'api');
const routes = exists('app', 'api')
  ? fs
      .readdirSync(apiDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];

/**
 * Every *mutating* endpoint needs its own branch in `ruleForPath`.
 *
 * Read-only routes are welcome to share the general `api` budget — a health
 * probe at 90 a minute harms nobody. A route that changes state is different:
 * without its own branch it silently inherits the most generous bucket in the
 * table, which is exactly how a plan-activation endpoint ends up as generous
 * as a page load.
 */
const mutating = routes.filter((route) => {
  const file = path.join(apiDir, route, 'route.ts');
  if (!fs.existsSync(file)) return false;
  return /export\s+(?:async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.test(fs.readFileSync(file, 'utf8'));
});

const unrouted = mutating.filter((route) => !rateLimit.includes(`/api/${route}`));

check(
  'every mutating API route has a dedicated rate-limit branch',
  unrouted.length === 0,
  `ruleForPath has no branch for: ${unrouted.map((r) => `/api/${r}`).join(', ')}. A state-changing endpoint with no branch inherits the general api bucket.`,
);

notes.push(
  `${mutating.length} of ${routes.length} API routes mutate state (${mutating.join(', ') || 'none'}); the rest share the general api bucket by design.`,
);

for (const [name, bucket] of Object.entries(policy.rateLimits)) {
  check(
    `bucket "${name}" is sane`,
    bucket.limit > 0 && bucket.windowMs >= 1000 && bucket.limit <= 1000,
    `rateLimits.${name} = ${JSON.stringify(bucket)} — a limit of 0 locks everyone out and a limit over 1000 is not a limit.`,
  );
}

/* ----------------------------------------------------- 6. the CSRF exemption */

const exemptions = [...proxy.matchAll(/CSRF_EXEMPT[^=]*=\s*(\[[^\]]*\])/g)].map((m) => m[1]);
const exemptionBody = exemptions.join(' ');
const exemptPaths = [...exemptionBody.matchAll(/'([^']+)'/g)].map((m) => m[1]);

if (exemptPaths.length === 0) {
  // The exemption may be inline rather than in a named constant; look for the
  // one path that is allowed to be exempt and make sure nothing else is.
  notes.push('No CSRF_EXEMPT list found as a named constant — the exemption check could not be fully verified.');
} else {
  check(
    'only /api/report is exempt from CSRF',
    exemptPaths.length === 1 && exemptPaths[0] === '/api/report',
    `CSRF exemptions are [${exemptPaths.join(', ')}]. Only /api/report may be exempt — the browser posts violation reports itself with no token we control. Every other exemption is a hole.`,
  );
}

/* --------------------------------- 6b. cookies survive the frame they are in */

/*
 * The preview is framed cross-site, and a `SameSite=Lax` cookie is refused
 * outright there — the browser stores nothing, so the CSRF cookie never exists,
 * sign-in posts no token, and the owner is told "Missing CSRF cookie." That was
 * a real outage, and it is invisible from a top-level tab, which is exactly how
 * it survived every other check in this file.
 *
 * Three things have to stay true: the shape is decided in one place from the
 * request, the framing-safe shape is `SameSite=None; Secure; Partitioned`, and
 * the host beats the `x-forwarded-proto` header — Next fills that header in as
 * `http` when the proxy in front stays silent, so trusting it put `Lax` cookies
 * behind a TLS terminator.
 */
const cookieModule = read('lib', 'security', 'cookies.ts');
const cookieFactoryFiles = [
  ['lib', 'auth', 'cookie.ts'],
  ['lib', 'security', 'session.ts'],
  ['lib', 'plans', 'cookie.ts'],
  ['lib', 'portals', 'master.ts'],
];

check(
  'every cookie shape is decided from the request, not written inline',
  cookieFactoryFiles.every((parts) => !/sameSite: 'lax'/.test(withoutComments(read(...parts)))) &&
    cookieFactoryFiles.every((parts) => /CookieTransport/.test(read(...parts))) &&
    /transportForRequest\s*\(/.test(withoutComments(proxy)) &&
    !/sameSite: 'lax'/.test(withoutComments(proxy)),
  "a cookie factory or the proxy sets SameSite by hand again. A `SameSite=Lax` cookie is refused outright in a cross-site frame, so the preview signs nobody in and reports a missing CSRF cookie. All of them must take the transport from lib/security/cookies.ts.",
);

check(
  'the framed shape is Partitioned and Secure',
  /secure: true, sameSite: 'none', partitioned: true/.test(cookieModule),
  "the preview cookie shape is no longer `SameSite=None; Secure; Partitioned`. Measured in a cross-site frame: Lax is refused, `None` without `Secure` is refused, and only Secure (with or without Partitioned) is stored — a preview console that drops its own cookies cannot sign anyone in.",
);

const cookieCode = withoutComments(cookieModule);
const hostCheckAt = cookieCode.indexOf('isAlwaysTlsHost(hostnameOf(headers))');
check(
  'the host decides HTTPS before the forwarded header does',
  hostCheckAt > 0 && hostCheckAt < cookieCode.indexOf('x-forwarded-proto'),
  'lib/security/cookies.ts no longer checks the always-TLS host before reading x-forwarded-proto. Next.js fills that header in as `http` when the proxy in front of it says nothing, so a preview behind a TLS terminator would get `Lax` cookies again — the outage this guards.',
);

/* ------------------------------------ 6c. short-lived password step-up */

const stepUpRoute = read('app', 'api', 'auth', 'step-up', 'route.ts');
const stepUpProof = read('lib', 'auth', 'step-up.ts');
const stepUpServer = read('lib', 'auth', 'step-up-server.ts');
const stepUpProvider = read('components', 'security', 'step-up-provider.tsx');
const sessionCookie = read('lib', 'auth', 'cookie.ts');

check(
  'nested step-up authentication inherits the existing 12-per-minute auth bucket',
  exists('app', 'api', 'auth', 'step-up', 'route.ts') &&
    /pathname\.startsWith\('\/api\/auth'\)/.test(rateLimit) &&
    policy.rateLimits.auth?.limit === 12,
  'the password-confirmation endpoint must remain under /api/auth so the existing auth bucket covers it; do not add a parallel branch for the nested route.',
);

check(
  'the proof is HMAC-signed, user-bound and sid-bound',
  /sornio-step-up-v1:\$\{payload\}/.test(stepUpProof) &&
    /sub:\s*userId/.test(stepUpProof) && /sid:\s*sessionId/.test(stepUpProof) &&
    /claims\.sub === userId/.test(stepUpProof) && /claims\.sid === sessionId/.test(stepUpProof),
  'the proof must be authenticated under a distinct domain and verified against both the verified account id and this session’s sid.',
);

check(
  'the proof expires within five minutes and uses a separate HttpOnly cookie',
  /STEP_UP_TTL_SECONDS\s*=\s*5\s*\*\s*60/.test(stepUpProof) &&
    /STEP_UP_COOKIE\s*=\s*'dukaan\.stepup'/.test(stepUpProof) &&
    /response\.cookies\.set\(\s*STEP_UP_COOKIE/.test(stepUpRoute) &&
    /httpOnly:\s*true/.test(sessionCookie) && /ownerSessionCookie\(transportForRequest\(request\)/.test(stepUpRoute),
  'step-up needs a five-minute, request-transport cookie that scripts cannot read; it must not reuse the owner-session cookie.',
);

check(
  'the server validator opens the current session before accepting its sid-bound proof',
  /sessionVerificationSecret\(\)/.test(stepUpServer) &&
    /openOwnerSession\(store\.get\(AUTH_COOKIE\)\?\.value\)/.test(stepUpServer) &&
    /session\.userId !== userId/.test(stepUpServer) &&
    /session\.sid/.test(stepUpServer) && /verifyStepUpToken/.test(stepUpServer),
  'hasFreshStepUp must derive the account and sid from the verified owner session, not request input or a reusable browser claim.',
);

check(
  'step-up never re-mints the main owner-session cookie',
  !/sealOwnerSession/.test(stepUpRoute) &&
    !/cookies\.set\(AUTH_COOKIE/.test(stepUpRoute) &&
    /cookies\.set\(\s*STEP_UP_COOKIE/.test(stepUpRoute),
  'the password confirmation may issue only the separate step-up cookie: sealOwnerSession creates a fresh sid and would invalidate the binding.',
);

const stepUpFailureMessages = [...stepUpRoute.matchAll(/error:\s*'([^']*)'/g)].map((match) => match[1]);
check(
  'step-up refusals cannot be mistaken for CSRF failures',
  !/\},\s*403\)/.test(stepUpRoute) &&
    !stepUpFailureMessages.some((message) => /token/i.test(message)) &&
    stepUpRoute.includes("const PASSWORD_MISMATCH = 'That password did not match this account.'"),
  'the confirmation route must not return HTTP 403 or mention a token in a refusal; existing clients treat those shapes as CSRF rotation signals.',
);

const secretCheckAt = stepUpRoute.indexOf('const secret = sessionVerificationSecret()');
const guardedClientAt = stepUpRoute.indexOf('const guardedClient = await getGuardedServerClient()');
const stepUpIdentityAt = stepUpRoute.indexOf('const identity = await currentIdentity()', guardedClientAt);
const neonBranchAt = stepUpRoute.indexOf('if (isNeonHosted())');
const neonIdentityAt = stepUpRoute.indexOf('const identity = await currentIdentity()', neonBranchAt);
const neonProviderAt = stepUpRoute.indexOf('const live = await neonAuth().getSession');
check(
  'the password-confirmation route fails closed in the required order',
  /MAX_BODY_BYTES\s*=\s*4\s*\*\s*1024/.test(stepUpRoute) &&
    /byteLength > MAX_BODY_BYTES/.test(stepUpRoute) && /\}, 413\)/.test(stepUpRoute) &&
    /Expected a JSON body\./.test(stepUpRoute) && secretCheckAt > 0 &&
    secretCheckAt < guardedClientAt && guardedClientAt < stepUpIdentityAt &&
    secretCheckAt < neonBranchAt && neonBranchAt < neonIdentityAt && neonIdentityAt < neonProviderAt &&
    /session\.providerSessionId/.test(stepUpRoute) && /await proof\.signOut\(\)/.test(stepUpRoute) &&
    /valid = false/.test(stepUpRoute) && /latest\?\.sid !== session\.sid/.test(stepUpRoute) &&
    /password\.length < LIMITS\.minPassword/.test(stepUpRoute) &&
    /Password must be at least \$\{LIMITS\.minPassword\} characters/.test(stepUpRoute) &&
    /\}, 422\)/.test(stepUpRoute) && /\}, 409\)/.test(stepUpRoute) &&
    /!identity \|\| identity\.provider !== 'supabase'/.test(stepUpRoute) &&
    /!user\?\.email/.test(stepUpRoute) && /\}, 401\)/.test(stepUpRoute) &&
    /error: PASSWORD_MISMATCH \}, 401\)/.test(stepUpRoute),
  'the route must cap the body, require the session secret before provider work, refuse short passwords at 422 and missing provider identity/email at 401, with a 409 local-provider response.',
);

const profileRoute = read('app', 'api', 'profile', 'route.ts');
const teamRoute = read('app', 'api', 'team', 'route.ts');
const subscriptionRoute = read('app', 'api', 'subscription', 'route.ts');
const platformKeyRoute = read('app', 'api', 'platform', 'keys', 'route.ts');
const syncRoute = read('app', 'api', 'sync', 'route.ts');
const profileGateAt = profileRoute.indexOf('hasFreshStepUp(user.id)');
check(
  'profile step-up compares the server row and runs before either profile write',
  profileGateAt > profileRoute.indexOf('const { data: previousRow') &&
    profileGateAt < profileRoute.indexOf('const { data: updatedBusiness') &&
    profileGateAt < profileRoute.indexOf('.upsert(', profileGateAt) &&
    /Boolean\(previousRow &&/.test(profileRoute) &&
    /previous\.upiId !== snapshot\.upiId/.test(profileRoute) &&
    /previous\.gstin/.test(profileRoute),
  'only server-stored UPI, bank or GSTIN changes should request password proof; first onboarding and routine saves must remain ungated, before metadata or profile writes.',
);

const teamGateAt = teamRoute.indexOf('hasFreshStepUp(identity.userId)');
check(
  'team seat mutations require proof before their action switch',
  /new Set\(\['invite', 'revoke', 'remove', 'role'\]\)/.test(teamRoute) &&
    teamGateAt > 0 && teamGateAt < teamRoute.indexOf('switch (body?.action)'),
  'invite, revoke, remove and role changes must be stopped before any seat mutation; reads and unrelated actions do not prompt.',
);

const hostedPlanBlockAt = subscriptionRoute.indexOf("if (isSupabaseConfigured() && ['start-trial', 'choose-plan', 'activate'].includes(action))");
const hostedPlanGateAt = subscriptionRoute.indexOf('hasFreshStepUp(user.id)', hostedPlanBlockAt);
const changePlanRpcAt = subscriptionRoute.indexOf(".rpc('change_business_plan'", hostedPlanBlockAt);
check(
  'hosted activation is gated while local-first plan activation remains ungated',
  hostedPlanBlockAt >= 0 && hostedPlanGateAt > hostedPlanBlockAt &&
    hostedPlanGateAt < changePlanRpcAt && changePlanRpcAt > hostedPlanBlockAt,
  'only the Supabase-hosted activate operation has an account password to confirm; local-first activation must not be blocked by the step-up cookie.',
);

const platformKeyGateAt = platformKeyRoute.indexOf('hasFreshStepUp(operator.id)');
const platformKeyInsertAt = platformKeyRoute.indexOf(".from('plan_activation_keys').insert");
check(
  'platform activation-key issuance requires proof before key storage',
  platformKeyGateAt > 0 && platformKeyGateAt < platformKeyInsertAt &&
    /code: 'step-up-required'/.test(platformKeyRoute) && /\}, 428\)/.test(platformKeyRoute),
  'a platform operator must confirm the account password before the one-time key is persisted or disclosed.',
);

const syncGateAt = syncRoute.indexOf('hasFreshStepUp(ctx.user.id)');
const syncRpcAt = syncRoute.indexOf('ctx.client.rpc(', syncGateAt);
check(
  'cloud reset requires proof before the reset RPC, not for routine sync writes',
  /if \(reset && !\(await hasFreshStepUp\(ctx\.user\.id\)\)\)/.test(syncRoute) &&
    syncGateAt > 0 && syncGateAt < syncRpcAt && /reset_operating_records/.test(syncRoute),
  'the irreversible DELETE reset is gated before the RPC while ordinary POST sync remains on its existing path.',
);

check(
  'profile and platform-key changes write attributed application audit rows',
  /from\('audit_logs'\)\.insert\(\{[\s\S]*?actor_user_id:\s*user\.id[\s\S]*?action:\s*previousRow \? 'profile\.updated' : 'profile\.created'[\s\S]*?details:\s*\{ fieldsChanged: changedFields, sensitiveChanged \}[\s\S]*?source:\s*'application'/.test(profileRoute) &&
    /from\('audit_logs'\)\.insert\(\{[\s\S]*?actor_user_id:\s*operator\.id[\s\S]*?action:\s*'platform\.plan_key\.issued'[\s\S]*?source:\s*'application'/.test(platformKeyRoute) &&
    /auditRecorded/.test(platformKeyRoute),
  'profile and key-issuance audit events must name the verified actor, record only field/grant metadata, and identify application provenance.',
);

const teamRedeemHelper = read('lib', 'team', 'redeem-helpers.ts');
check(
  'team audit helpers reject null actors and check insert errors',
  /if \(!UUID_RE\.test\(entry\.actorUserId\)\)/.test(teamRoute) &&
    /const \{ error \} = await admin\.from\('audit_logs'\)\.insert/.test(teamRoute) &&
    /if \(error\) console\.error\('\[team-audit\]/.test(teamRoute) &&
    /if \(!\/\^\[0-9a-f\]/.test(teamRedeemHelper) &&
    /const \{ error \} = await admin\.from\('audit_logs'\)\.insert/.test(teamRedeemHelper) &&
    /if \(error\) console\.error\('\[team-audit\]/.test(teamRedeemHelper) &&
    !/actor_user_id:\s*null/.test(teamRoute + teamRedeemHelper),
  'team mutations and invite redemption must not silently drop PostgREST insert errors or write an unattributed/null actor.',
);

check(
  'the shared prompt translates and retries exactly once on step-up-required',
  /first\.code !== 'step-up-required'/.test(stepUpProvider) &&
    /const confirmed = await askForConfirmation/.test(stepUpProvider) &&
    /return operation\(\)/.test(stepUpProvider) &&
    /translate\('Confirm it’s you'\)/.test(stepUpProvider) &&
    /translate\('Unlock this change'\)/.test(stepUpProvider) &&
    ['app/(console)/business/page.tsx', 'app/(console)/settings/page.tsx', 'app/onboarding/page.tsx', 'components/billing/plan-provider.tsx', 'components/billing/platform-key-console.tsx', 'components/team/team-manager.tsx'].every((file) => /runWithStepUp/.test(read(file))),
  'profile, team, hosted-plan, platform-key and cloud-reset screens must share the translated prompt; non-step-up responses are not retried.',
);

/* ------------------------------------------------- 7. probes vs real routes */

const consoleDir = path.join(ROOT, 'app', '(console)');
const realRoutes = exists('app', '(console)')
  ? fs
      .readdirSync(consoleDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('('))
      .map((entry) => `/${entry.name}`)
  : [];

const shadowed = policy.probePaths.filter(
  (probe) => realRoutes.includes(probe) || routes.includes(probe.replace('/api/', '')),
);

check(
  'no probe path shadows a real route',
  shadowed.length === 0,
  `these probe paths are also real routes and would 404 instantly: ${shadowed.join(', ')}. The feature would go off the air with no error logged anywhere.`,
);

check(
  'the probe list is still doing something',
  policy.probePaths.length >= 10,
  `only ${policy.probePaths.length} probe paths. The list exists to answer the scanners that hit every deployment within hours of it going live.`,
);

/* ------------------------------------------------------------ 8. security.txt */

for (const location of [
  ['public', '.well-known', 'security.txt'],
  ['public', 'security.txt'],
]) {
  const where = path.join(...location);
  if (!exists(...location)) {
    failures.push(`${where} is missing — RFC 9116 expects it at both /.well-known/security.txt and /security.txt.`);
    continue;
  }
  const body = read(...location);
  const expires = body.match(/^Expires:\s*(.+)$/m);
  if (!expires) {
    failures.push(`${where} has no Expires field. RFC 9116 requires one.`);
    continue;
  }
  const when = new Date(expires[1].trim());
  if (Number.isNaN(when.getTime())) {
    failures.push(`${where} has an unparseable Expires value: ${expires[1]}`);
  } else if (when.getTime() < Date.now()) {
    failures.push(`${where} expired on ${when.toISOString().slice(0, 10)}. An expired file is invalid, and a dropped report is a report nobody reads.`);
  } else {
    const days = Math.round((when.getTime() - Date.now()) / 86_400_000);
    passed.push(`security.txt at ${where} is valid for another ${days} days`);
    if (days < 60) notes.push(`${where} expires in ${days} days. Renew it before it lapses.`);
  }
  if (!/^Contact:/m.test(body)) failures.push(`${where} has no Contact field, which is the only required field in RFC 9116.`);
}

/* ------------------------------------------------------------ the report API */

if (exists('app', 'api', 'report', 'route.ts')) {
  const reportRoute = read('app', 'api', 'report', 'route.ts');
  check(
    'the violation endpoint stores nothing',
    !/writeFile|appendFile|insert\(|supabase/i.test(reportRoute),
    'app/api/report/route.ts has grown a write path. A violation report is a signal that the policy is wrong, not a place to collect telemetry about an owner’s browser.',
  );
  check(
    'the violation endpoint bounds its input',
    /MAX_BYTES|MAX_BODY|maxBytes|16\s*\*\s*1024|16384/.test(reportRoute),
    'app/api/report/route.ts no longer bounds the request body. An unauthenticated endpoint that parses arbitrary JSON is a denial-of-service lever.',
  );
} else {
  failures.push('app/api/report/route.ts is missing, but policy.json points Reporting-Endpoints at /api/report.');
}

/* -------------------------------------------------------------------- output */

console.log('\nVerifying the security layer\n');
for (const label of passed) console.log(`  ok    ${label}`);
for (const note of notes) console.log(`\n  note  ${note}`);

if (failures.length > 0) {
  console.error(`\n${failures.length} problem${failures.length === 1 ? '' : 's'}:\n`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error('');
  process.exit(1);
}

console.log(`\n${passed.length} invariants hold.\n`);
