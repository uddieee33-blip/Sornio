/* eslint-disable @typescript-eslint/no-require-imports -- Standalone Node/Playwright acceptance runner. */
/** Local isolated acceptance only. Never signs a session for a hosted service. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const mode = process.argv[2];
assert(['--production-denial', '--local-workspace'].includes(mode), 'Choose --production-denial or --local-workspace');
const target = new URL(process.env.SORNIO_TEST_ORIGIN || 'http://127.0.0.1:3000');
assert(target.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(target.hostname) &&
  !target.username && !target.password && target.pathname === '/' && !target.search && !target.hash,
  'Tests require an isolated local HTTP origin');
const origin = target.origin;
const secret = process.env.DUKAANOS_SESSION_SECRET;
assert(secret?.length >= 32, 'Supply the same local test secret to server and test runner');
const out = process.env.SORNIO_SCREENSHOTS || '/tmp/sornio-screenshots';
// Avoid Playwright's default inline caret-style mutation during streamed hydration.
fs.mkdirSync(out, { recursive: true });
const now = Math.floor(Date.now() / 1000);
function sign(payload) {
  const wire = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${wire}.${crypto.createHmac('sha256', secret).update(wire).digest('base64url')}`;
}
function tokenFor(role) {
  return sign({ tenantId: 'local_theme_review', userId: 'local_theme_review', role, displayName: 'Theme review', iat: now, exp: now + 3600, sid: crypto.randomUUID(), v: 1 });
}
const token = tokenFor('owner');
/**
 * A signed Growth plan fixture, accepted only by this isolated local server
 * (the hostname assertion above is what makes signing a test plan safe: the
 * production server verifies the same signature against its own secret, so
 * this helper can never mint access anywhere else). Same wire shape the
 * subscription checks below have always used.
 */
function growthPlanValue() {
  return sign({ p: 'growth', s: now, r: now + 30 * 86400, t: 0, b: 'activation-code', f: 'local-review' });
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.SORNIO_CHROMIUM_EXECUTABLE ? {
    executablePath: process.env.SORNIO_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'],
  } : {}) });
  const errors = [];
  const throttled = [];
  const prefetchThrottled = [];
  async function contextFor(theme, portal, width, options = {}) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const cookies = [
      { name: 'dukaan.session', value: options.role ? tokenFor(options.role) : token, url: origin, httpOnly: true },
      { name: 'dukaan.portal', value: portal, url: origin },
      { name: 'dukaan.look', value: encodeURIComponent(`${theme}|comfortable|off|100|0`), url: origin },
    ];
    // Entitlement fixture state: 'growth' signs the paid plan cookie above;
    // anything else leaves the console on its default free (Starter)
    // entitlement, which is exactly the denied state production serves.
    if (options.plan === 'growth') {
      cookies.push({ name: 'dukaan.plan', value: growthPlanValue(), url: origin, httpOnly: true });
    }
    await context.addCookies(cookies);
    // Disposable local fixture using the supported legacy snapshot shape. No
    // production auth/storage path is changed for the acceptance harness.
    await context.addInitScript(({ portal, seed }) => {
      if (!['http:', 'https:'].includes(location.protocol)) return;
      const slot = 'dukaanos.vault.dukaanos-store-v5.local_theme_review.local_theme_review';
      if (!localStorage.getItem(slot)) localStorage.setItem(slot, JSON.stringify({
        encrypted: false,
        plain: { products: [], transactions: [], profile: {
          name: 'Theme review', templateId: `template-${portal === 'kirana' ? 'grocery' : portal}`,
          description: '', currency: 'INR', timezone: 'Asia/Kolkata',
        }, ...seed },
      }));
    }, { portal, seed: options.seed ?? {} });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      // The console throttles its own clients. A throttled run sees missing
      // data and stale screens, so it cannot prove anything about the screens
      // it was meant to review. Record it instead of letting the run pass.
      //
      // A *speculative* prefetch is the one exception, and it is not an
      // exception this harness grants itself: the console budgets its own
      // prefetches on purpose, apart from navigation, and a run that opens
      // dozens of routes reaches that ceiling by design. A refused prefetch
      // cannot hide a screen - the navigation that follows fetches its own
      // document and its own data - and every route this script inspects is
      // waited on until its own heading and workspace are on screen, so a
      // screen that a refused prefetch had hidden would fail the run anyway.
      // Refused prefetches are counted and reported; a throttle on anything
      // the screens depend on still fails the run.
      if (response.status() !== 429) return;
      const headers = response.request().headers();
      const purpose = `${headers.purpose ?? ''} ${headers['sec-purpose'] ?? ''}`.toLowerCase();
      const speculative = headers['next-router-prefetch'] === '1' || headers['x-middleware-prefetch'] === '1' || purpose.includes('prefetch');
      const record = `${response.status()} ${response.url()}`;
      if (speculative) prefetchThrottled.push(record); else throttled.push(record);
    });
    return { context, page };
  }
  /**
   * Wait for the streamed shell to hand the route over to the client.
   *
   * Next.js streams the route markup into a hidden container beside the
   * application root and drains it once the client has hydrated. While that
   * handover is in flight the document holds two copies of the same markup, so
   * an unscoped lookup can match the parked copy and the live one at the same
   * moment and fail as a strict-mode violation. The parked copy is never
   * inside the console's own "main" region, so the scoped lookups below
   * cannot see it; this wait is what keeps the unscoped ones honest.
   */
  async function waitForStreamedHandover(page) {
    await page.waitForFunction(
      () => {
        const parked = [...document.body.children].filter(node => node.nodeType === 1 && node.tagName === 'DIV' && node.hasAttribute('hidden'));
        return parked.every(node => node.children.length === 0);
      },
      undefined,
      { timeout: 60000 },
    );
  }
  /**
   * Navigate and wait for the console to actually be ready.
   *
   * The console polls its own identity and sync endpoints on a timer, so
   * "networkidle" depends on where that poll happens to fall: it can sit
   * waiting for the next poll, and it says nothing at all about whether the
   * screen the reviewer is meant to see has rendered. Readiness is instead
   * two observable application states — the route's own heading is on screen,
   * and the console's loading placeholder has gone.
   */
  async function openWorkspace(page, route) {
    await page.goto(origin + route, { waitUntil: 'load', timeout: 60000 });
    assert.equal(new URL(page.url()).pathname, route, `Demo session was not admitted to ${route}`);
    await page.locator('main#main h1').first().waitFor({ state: 'visible', timeout: 60000 });
    // The console shows "Loading business…" in the navigation and the page
    // body while it hydrates. Wait for every one of them to clear.
    await page.waitForFunction(
      () => !document.body.innerText.includes('Loading business…'),
      undefined,
      { timeout: 60000 },
    );
    await page.locator('.console-workspace').waitFor({ state: 'visible', timeout: 60000 });
    await waitForStreamedHandover(page);
  }
  async function inspect(page, route, name) {
    await openWorkspace(page, route);
    assert(new URL(page.url()).pathname === route, `Unexpected redirect from ${route}: ${page.url()}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 1, `${name}: page overflows by ${overflow}px`);
    await page.screenshot({ caret: 'initial', path: path.join(out, `${name}.png`), fullPage: true });
  }
  try {
    const probe = await contextFor('monsoon', 'general', 1440);
    const session = async () => {
      const response = await probe.context.request.get(origin + '/api/auth/session');
      assert.equal(response.status(), 200);
      return response.json();
    };
    const identity = await session();
    if (mode === '--production-denial') {
      assert.equal(identity.mode, 'neon', 'denial checks must exercise production hosted policy');
      assert.equal(identity.signedIn, false, 'a valid local signature does not establish production identity');
      assert.equal(identity.identity, null);
      for (const route of ['/api/profile', '/api/sync']) {
        assert.equal((await probe.context.request.get(origin + route, { maxRedirects: 0 })).status(), 401, route);
      }
      const route = await probe.context.request.get(origin + '/home', { maxRedirects: 0 });
      assert.equal(route.status(), 307);
      assert.equal(new URL(route.headers().location, origin).pathname, '/auth');
      const csrf = (await probe.context.cookies(origin)).find(cookie => cookie.name === 'dukaan.csrf');
      assert.ok(csrf);
      assert.equal((await probe.context.request.post(origin + '/api/sync', {
        data: {}, headers: { origin, 'x-csrf-token': csrf.value },
      })).status(), 503, 'staged writes remain closed even with valid CSRF');
      await probe.page.goto(origin + '/home');
      assert.equal(new URL(probe.page.url()).pathname, '/auth');
      assert.equal(await probe.page.locator('.console-workspace').count(), 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(throttled, []);
      console.log('Production browser denial passed: local identity refused, protected page and APIs denied, staged sync write closed.');
      await probe.context.close();
      return;
    }

    assert.equal(identity.mode, 'local', 'workspace acceptance requires the isolated local development server');
    assert.equal(identity.signedIn, true, 'demo fixture must resolve before any workspace assertions');
    const refusedLogout = await probe.context.request.delete(origin + '/api/auth/session', { headers: { origin } });
    assert.equal(refusedLogout.status(), 403);
    assert.equal((await refusedLogout.json()).code, 'csrf');
    assert.equal((await session()).signedIn, true, 'a proxy-rejected DELETE did not expire the local session');
    await openWorkspace(probe.page, '/home');
    const [ended] = await Promise.all([
      probe.page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/session' && response.request().method() === 'DELETE'),
      probe.page.getByRole('button', { name: 'Sign out', exact: true }).click(),
    ]);
    // The client hard-navigates after reading the acknowledgement. The old
    // document's response body may already be gone, so verify durable browser
    // state and a new protected request, not the discarded response body.
    assert.equal(ended.status(), 200);
    await probe.page.waitForURL(origin + '/auth');
    assert.equal((await session()).signedIn, false);
    assert(!(await probe.context.cookies(origin)).some(cookie => cookie.name === 'dukaan.session'));
    const signedOutPage = await probe.context.request.get(origin + '/home', { maxRedirects: 0 });
    assert.equal(signedOutPage.status(), 307);
    assert.equal(new URL(signedOutPage.headers().location, origin).pathname, '/auth');
    await probe.context.close();

    for (const portal of ['gym', 'cafe', 'kirana', 'salon', 'electronics', 'boutique', 'service', 'general']) {
      for (const [theme, width] of [['monsoon', 1440], ['graphite', 390]]) {
        const { context, page } = await contextFor(theme, portal, width);
        await inspect(page, '/home', `${portal}-${theme}-${width}`);
        assert.equal(await page.locator('.console-workspace').getAttribute('data-portal'), portal);
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        await context.close();
      }
    }
    for (const width of [320, 390, 768, 1440]) {
      const { context, page } = await contextFor('monsoon', 'general', width);
      for (const route of ['/customers', '/products', '/billing/new']) {
        await inspect(page, route, `${route.replaceAll('/', '-')}-${width}`);
      }
      await openWorkspace(page, '/products');
      // The trigger is disabled until the product store has hydrated. A
      // server-rendered button can be visible before it can open a dialog.
      const trigger = page.locator('.console-workspace main#main').getByRole('button', { name: 'Import CSV', exact: true }).first();
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Import CSV', exact: true });
      await dialog.waitFor();
      assert(await dialog.evaluate(node => node.matches(':modal')), 'Import uses real native modality');
      for (let index = 0; index < 15; index++) {
        await page.keyboard.press('Tab');
        assert(await dialog.evaluate(node => node.contains(document.activeElement)), 'Tab stays inside dialog');
      }
      for (let index = 0; index < 15; index++) {
        await page.keyboard.press('Shift+Tab');
        assert(await dialog.evaluate(node => node.contains(document.activeElement)), 'Reverse Tab stays inside dialog');
      }
      await page.screenshot({ caret: 'initial', path: path.join(out, `import-${width}.png`), fullPage: true });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert(await trigger.evaluate(node => node === document.activeElement), 'Focus returns to import trigger');
      await context.close();
    }
    const { context, page } = await contextFor('graphite', 'general', 390);
    await openWorkspace(page, '/customers');
    // Scope the customer form to the live console. The streamed copy of the
    // route is parked in a hidden container outside this region, so these
    // lookups can never match two elements whatever the handover timing is.
    const liveConsole = page.locator('.console-workspace main#main');
    const customerForm = liveConsole.locator('.surface-card')
      .filter({ has: page.getByRole('heading', { name: 'Add customer', exact: true }) });
    await customerForm.getByPlaceholder('e.g. Kiran Malhotra').fill('Theme Review Customer');
    await customerForm.getByRole('button', { name: 'Save customer', exact: true }).click();
    await liveConsole.getByText('Theme Review Customer', { exact: true }).click();
    const customerDialog = page.getByRole('dialog', { name: 'Theme Review Customer', exact: true });
    await customerDialog.waitFor();
    assert(await customerDialog.evaluate(node => node.matches(':modal')));
    await page.screenshot({ caret: 'initial', path: path.join(out, 'customer-dark-mobile.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await customerDialog.waitFor({ state: 'detached' });
    await context.close();

    // Signed fixtures are accepted only by this isolated local server. These
    // checks use the real plan API, CSRF boundary and provider, never a mock
    // payment or a hosted account.
    const billing = await contextFor('monsoon', 'general', 390);
    const paidEnd = now + 30 * 86400;
    const wire = Buffer.from(JSON.stringify({ p: 'growth', s: now, r: paidEnd, t: 0, b: 'activation-code', f: 'local-review' })).toString('base64url');
    await billing.context.addCookies([{ name: 'dukaan.plan', value: `${wire}.${crypto.createHmac('sha256', secret).update(wire).digest('base64url')}`, url: origin, httpOnly: true }]);
    // The subscription page states its own readiness with the plan heading,
    // so the navigation only has to get the document there.
    await billing.page.goto(origin + '/subscription?plan=growth&interval=year', { waitUntil: 'load', timeout: 60000 });
    await waitForStreamedHandover(billing.page);
    await billing.page.getByRole('heading', { name: 'You are on Growth', exact: true }).waitFor();
    assert.equal(await billing.page.getByRole('button', { name: 'Growth year', exact: true }).getAttribute('aria-pressed'), 'true');
    const paidDate = await billing.page.getByText('Paid access ends', { exact: false }).textContent();
    const graceDate = await billing.page.getByText('Grace access ends', { exact: false }).textContent();
    assert(paidDate && graceDate && paidDate.replace('Paid access ends', '').trim() !== graceDate.replace('Grace access ends', '').trim(), 'Paid and grace dates are distinct');
    await billing.page.screenshot({ caret: 'initial', path: path.join(out, 'subscription-paid-mobile.png'), fullPage: true });
    const before = await billing.context.request.get(origin + '/api/subscription');
    assert.equal((await before.json()).record.planId, 'growth');
    await billing.page.getByRole('button', { name: 'Move to the free plan', exact: true }).first().click();
    const review = billing.page.getByRole('dialog', { name: 'Move to Starter', exact: true });
    await review.waitFor();
    await billing.page.screenshot({ caret: 'initial', path: path.join(out, 'subscription-review-mobile.png') });
    await review.getByRole('button', { name: 'Keep current plan', exact: true }).click();
    await review.waitFor({ state: 'detached' });
    const kept = await billing.context.request.get(origin + '/api/subscription');
    assert.equal((await kept.json()).record.planId, 'growth', 'Review cancellation preserves paid plan');
    await billing.page.getByRole('button', { name: 'Move to the free plan', exact: true }).first().click();
    await review.getByRole('button', { name: 'Confirm move to Starter', exact: true }).click();
    await review.waitFor({ state: 'detached' });
    await billing.page.getByRole('heading', { name: 'You are on Starter', exact: true }).waitFor();
    await billing.page.getByRole('button', { name: 'Continue with Growth', exact: true }).click();
    await billing.page.locator('#checkout').waitFor();
    const previewPlan = await billing.context.request.get(origin + '/api/subscription');
    assert.equal((await previewPlan.json()).record.planId, 'starter', 'Checkout preview cannot activate paid access');
    await billing.page.getByRole('textbox', { name: 'Activation key', exact: true }).fill('invalid-test-key');
    const keyResponse = billing.page.waitForResponse(response => new URL(response.url()).pathname === '/api/subscription' && response.request().method() === 'POST');
    await billing.page.getByRole('button', { name: 'Activate key', exact: true }).click();
    assert((await keyResponse).status() >= 400, 'Invalid key is refused by the server');
    await billing.page.getByRole('heading', { name: 'You are on Starter', exact: true }).waitFor();
    const rejectedKey = await billing.context.request.get(origin + '/api/subscription');
    assert.equal((await rejectedKey.json()).record.planId, 'starter', 'Invalid keys cannot grant access');
    await billing.page.screenshot({ caret: 'initial', path: path.join(out, 'subscription-mobile.png'), fullPage: true });
    await billing.context.close();

    // R32.3 entitlement journeys: the day book and the check-in desk are
    // Growth modules, so the same signed-fixture pattern the subscription
    // checks use proves both halves of the gate — the free plan is redirected
    // to the upgrade page with the locked module named, and a Growth plan
    // reaches the real pages and completes the real desk workflows. No
    // production authorization path is altered for the harness: the server
    // verifies the signed plan cookie and the signed session role itself.
    const fixtureToday = new Date().toISOString().slice(0, 10);
    const growthSeed = {
      appointments: [{
        id: 'apt-theme-review', customerName: 'Theme Review Client', phone: '+91 98111 22334',
        service: 'Haircut', staff: 'Review Stylist', startAt: `${fixtureToday}T11:00:00.000Z`,
        minutes: 45, status: 'booked', amount: 499, createdAt: `${fixtureToday}T09:00:00.000Z`,
      }],
      members: [{
        id: 'member-theme-review', businessId: 'biz-theme-review', name: 'Theme Review Member',
        phone: '+91 98111 22334', preferredChannel: 'whatsapp', createdAt: `${fixtureToday}T09:00:00.000Z`,
      }],
      products: [{
        id: 'product-theme-review', name: 'Theme Review Shampoo', category: 'Care', itemType: 'product',
        sellingPrice: 299, cost: 180, stock: 12, reorderLevel: 3, status: 'Active', unit: 'pcs', looseMode: 'none',
      }],
    };
    const fitAndCapture = async (page, name) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 1, `${name}: page overflows by ${overflow}px`);
      await page.screenshot({ caret: 'initial', path: path.join(out, name), fullPage: true });
    };
    const heightOf = async (locator) => locator.evaluate((node) => node.getBoundingClientRect().height);

    // Denied state: on the default free entitlement the edge redirects both
    // Growth desks to the upgrade page naming the locked module.
    for (const [portal, route, locked] of [['salon', '/appointments', 'appointments'], ['gym', '/check-ins', 'checkins']]) {
      const lockedDesk = await contextFor('monsoon', portal, 1440, { seed: growthSeed });
      await lockedDesk.page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await lockedDesk.page.waitForURL((url) => url.pathname === '/subscription' && url.searchParams.get('locked') === locked, { timeout: 60000 });
      await fitAndCapture(lockedDesk.page, `locked-${locked}-1440.png`);
      await lockedDesk.context.close();
    }

    // Permitted state, salon day book (desktop journey): booked → arrived →
    // completed, then a failed save must announce why instead of doing nothing.
    {
      const salon = await contextFor('monsoon', 'salon', 1440, { plan: 'growth', seed: growthSeed });
      await openWorkspace(salon.page, '/appointments');
      const main = salon.page.locator('.console-workspace main#main');
      // The name shares its paragraph with the status badge, so exact-text
      // lookup can never match it — wait on the row that carries the name.
      await main.locator('li').filter({ hasText: 'Theme Review Client' }).waitFor();
      await main.getByRole('button', { name: 'Arrived', exact: true }).click();
      await main.getByText('Arrived', { exact: true }).waitFor();
      await main.getByRole('button', { name: /Complete/ }).first().click();
      await main.getByText('Completed', { exact: true }).waitFor();
      await main.getByRole('button', { name: 'New booking' }).first().click();
      await main.getByRole('button', { name: 'Save booking' }).first().click();
      await main.getByRole('alert').filter({ hasText: 'A name is required for the booking.' }).waitFor();
      await fitAndCapture(salon.page, 'appointments-growth-1440.png');
      await salon.context.close();
    }
    // Same desk on a phone-width salon counter: the row actions stay tappable.
    {
      const salonMobile = await contextFor('graphite', 'salon', 390, { plan: 'growth', seed: growthSeed });
      await openWorkspace(salonMobile.page, '/appointments');
      const main = salonMobile.page.locator('.console-workspace main#main');
      const arrivedHeight = await heightOf(main.getByRole('button', { name: 'Arrived', exact: true }).first());
      assert(arrivedHeight >= 44, `Appointments Arrived target is ${arrivedHeight}px, below the 44px console standard`);
      await fitAndCapture(salonMobile.page, 'appointments-growth-mobile-390.png');
      await salonMobile.context.close();
    }

    // Permitted state, gym front desk: check in, then check back out.
    {
      const gym = await contextFor('monsoon', 'gym', 1440, { plan: 'growth', seed: growthSeed });
      await openWorkspace(gym.page, '/check-ins');
      const main = gym.page.locator('.console-workspace main#main');
      await main.getByRole('button', { name: 'Check in', exact: true }).first().click();
      await main.getByText('Theme Review Member checked in.', { exact: true }).waitFor();
      await main.locator('li').filter({ hasText: 'still inside' }).waitFor();
      await main.getByRole('button', { name: /Check out/ }).first().click();
      await main.locator('li').filter({ hasText: 'still inside' }).waitFor({ state: 'detached' });
      assert(/min/.test(await main.innerText()), 'Check-out records a visit duration');
      await fitAndCapture(gym.page, 'checkins-growth-1440.png');
      await gym.context.close();
    }
    {
      const gymMobile = await contextFor('graphite', 'gym', 390, { plan: 'growth', seed: growthSeed });
      await openWorkspace(gymMobile.page, '/check-ins');
      const main = gymMobile.page.locator('.console-workspace main#main');
      const checkInHeight = await heightOf(main.getByRole('button', { name: 'Check in', exact: true }).first());
      assert(checkInHeight >= 44, `Check-in target is ${checkInHeight}px, below the 44px console standard`);
      await fitAndCapture(gymMobile.page, 'checkins-growth-mobile-390.png');
      await gymMobile.context.close();
    }

    // Denied action, announced: an auditor (read-only role) on a Growth plan
    // can open both desks, but every write must fail loudly and change nothing.
    const roleDenial = 'Your current role cannot change these records.';
    {
      const salonAuditor = await contextFor('monsoon', 'salon', 1440, { plan: 'growth', role: 'auditor', seed: growthSeed });
      await openWorkspace(salonAuditor.page, '/appointments');
      const main = salonAuditor.page.locator('.console-workspace main#main');
      await main.getByRole('button', { name: /Complete/ }).first().click();
      await main.getByRole('alert').filter({ hasText: roleDenial }).waitFor();
      assert.equal(await main.getByText('Completed', { exact: true }).count(), 0, 'Auditor denial left the booking untouched');
      await main.getByText('Booked', { exact: true }).waitFor();
      await salonAuditor.context.close();
    }
    {
      const gymAuditor = await contextFor('graphite', 'gym', 390, { plan: 'growth', role: 'auditor', seed: growthSeed });
      await openWorkspace(gymAuditor.page, '/check-ins');
      const main = gymAuditor.page.locator('.console-workspace main#main');
      await main.getByRole('button', { name: 'Check in', exact: true }).first().click();
      await main.getByRole('alert').filter({ hasText: roleDenial }).waitFor();
      assert.equal(await main.getByText('still inside', { exact: false }).count(), 0, 'Auditor denial recorded no check-in');
      await gymAuditor.context.close();
    }

    // Products detail panel: archive/reactivate must confirm inside the panel
    // (and flip its own label), and a read-only role must hear the denial
    // there too — the page-level message renders behind the panel backdrop.
    {
      const products = await contextFor('graphite', 'general', 390, { plan: 'growth', seed: growthSeed });
      await openWorkspace(products.page, '/products');
      await products.page.getByRole('button', { name: 'Theme Review Shampoo' }).first().click();
      const dialog = products.page.getByRole('dialog', { name: 'Theme Review Shampoo', exact: true });
      await dialog.waitFor();
      const archive = dialog.getByRole('button', { name: /Archive \(deactivate\)/ });
      assert((await heightOf(archive)) >= 44, 'Archive target is below the 44px console standard');
      await archive.click();
      await dialog.getByText('Theme Review Shampoo archived.', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: /Reactivate/ }).waitFor();
      await dialog.getByRole('button', { name: /Reactivate/ }).click();
      await dialog.getByText('Theme Review Shampoo reactivated.', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: /Archive \(deactivate\)/ }).waitFor();
      await fitAndCapture(products.page, 'products-detail-toggle-mobile-390.png');
      await products.context.close();
    }
    {
      const productsAuditor = await contextFor('graphite', 'general', 390, { plan: 'growth', role: 'auditor', seed: growthSeed });
      await openWorkspace(productsAuditor.page, '/products');
      await productsAuditor.page.getByRole('button', { name: 'Theme Review Shampoo' }).first().click();
      const dialog = productsAuditor.page.getByRole('dialog', { name: 'Theme Review Shampoo', exact: true });
      await dialog.waitFor();
      await dialog.getByRole('button', { name: /Archive \(deactivate\)/ }).click();
      await dialog.getByRole('alert').filter({ hasText: roleDenial }).waitFor();
      assert.equal(await dialog.getByRole('button', { name: /Reactivate/ }).count(), 0, 'Auditor denial left the item active');
      await fitAndCapture(productsAuditor.page, 'products-detail-auditor-denied-mobile-390.png');
      await productsAuditor.context.close();
    }

    for (const [theme, width] of [['monsoon', 1440], ['graphite', 390]]) {
      const visitor = await contextFor(theme, 'general', width);
      for (const route of ['/', '/install']) {
        // Public pages are outside the console, so the document itself is the
        // readiness signal; the pathname assertion below proves the marketing
        // surface stayed separate from the workspace.
        await visitor.page.goto(origin + route, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await visitor.page.waitForLoadState('load', { timeout: 60000 });
        await waitForStreamedHandover(visitor.page);
        assert.equal(new URL(visitor.page.url()).pathname, route, 'Marketing and download pages stay separate from the workspace');
        assert(await visitor.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Public pages fit the viewport');
        await visitor.page.screenshot({ caret: 'initial', path: path.join(out, `public-${route === '/' ? 'landing' : 'install'}-${width}.png`), fullPage: true });
      }
      assert.equal(await visitor.page.getByRole('link', { name: 'Download Windows setup', exact: true }).count(), 0, 'No download link before a real release URL is configured');
      await visitor.context.close();
    }
    assert.deepEqual(errors, [], 'No uncaught browser exceptions');
    assert.deepEqual(throttled, [], `The run was rate limited by the console's own throttle (${throttled.length} responses). A throttled run cannot prove the screens work.`);
    console.log(`Workspace browser acceptance passed: eight portals, responsive pages, bidirectional modal focus, subscription API transitions and Growth entitlement journeys (locked desks, salon day book, gym check-ins, auditor denials, product archive toggle).${prefetchThrottled.length ? ` The console refused ${prefetchThrottled.length} of its own speculative prefetches, which cannot hide a screen.` : ''}`);
  } catch (error) {
    if (errors.length) console.error('Browser page errors:', errors);
    if (throttled.length) console.error('Required requests were throttled:', throttled);
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
