#!/usr/bin/env node
/**
 * Phase 2 desktop-to-cloud replication tests.
 * Compiles packages/replication-cloud with companion snapshot contracts.
 * Does not talk to production and does not enable live mobile sync.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
function compiler() {
  try {
    return require.resolve('typescript/lib/tsc.js');
  } catch {
    return require.resolve('typescript/lib/tsc.js', { paths: [join(root, 'apps/mobile')] });
  }
}

const out = mkdtempSync(join(tmpdir(), 'sornio-replication-'));
let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
};

const replicationFiles = [
  'types.ts',
  'auth.ts',
  'envelope.ts',
  'payments.ts',
  'store.ts',
  'project.ts',
  'ingest.ts',
  'snapshot.ts',
  'publisher.ts',
  'postgres.ts',
  'https.ts',
  'index.ts',
].map((name) => join(root, 'packages/replication-cloud/src', name));

const contractFiles = [
  'money.ts',
  'errors.ts',
  'identity.ts',
  'session.ts',
  'sync.ts',
  'snapshot.ts',
  'validation.ts',
].map((name) => join(root, 'packages/mobile-contracts/src', name));

try {
  execFileSync(
    process.execPath,
    [
      compiler(),
      ...replicationFiles,
      ...contractFiles,
      '--outDir',
      out,
      '--rootDir',
      join(root, 'packages'),
      '--module',
      'commonjs',
      '--target',
      'es2022',
      '--strict',
      '--skipLibCheck',
      '--ignoreConfig',
      '--esModuleInterop',
      '--types',
      'node',
      '--typeRoots',
      join(root, 'node_modules/@types'),
    ],
    { stdio: 'inherit' },
  );

  const {
    CloudStore,
    DesktopPublisher,
    InMemoryTransport,
    ReplicationError,
    STREAMS,
    buildCompanionSnapshot,
    buildEnvelope,
    classifyPayments,
    ingestEnvelope,
    requirePublisher,
    requirePublisherRole,
    requireReader,
    toSyncEnvelope,
    checkoutProceedsIfCloudDown,
    applyReplicationMigration,
    enrollPrivileged,
    revokePrivileged,
    setJwtClaimsLocal,
    ingestDurable,
    ingestCredentialBound,
    hydrateFromPostgres,
    snapshotFromPostgres,
    preflightRestoreFromPostgres,
    restoreManifestDigest,
    restoreProjectionDigest,
    verifyRestoreCandidate,
    issueStagingToken,
    verifyStagingToken,
    listenStagingIngest,
    postStagingIngest,
  } = require(join(out, 'replication-cloud/src/index.js'));
  const { parseCompanionSnapshot } = require(join(out, 'mobile-contracts/src/validation.js'));
  const { decideSnapshotApply } = require(join(out, 'mobile-contracts/src/sync.js'));

  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const NOW = Date.parse('2026-11-03T10:00:00.000Z');
  const ISO = '2026-11-03T10:00:00.000Z';
  const TOTAL = 100000;

  const actor = (role, extra = {}) => ({
    businessId: extra.businessId || 'biz-kirana-01',
    businessName: extra.businessName || 'Jalandhar Kirana',
    portalId: extra.portalId || 'kirana',
    deviceId: extra.deviceId || `device-${role}-01`,
    displayName: extra.displayName || `${role} desk`,
    role,
    restoreGeneration: extra.restoreGeneration || 'gen-1',
    expiresAtMs: extra.expiresAtMs ?? NOW + 3_600_000,
    revoked: extra.revoked === true,
  });

  const enroll = (store, principal) => {
    store.registerDevice(principal);
    return principal;
  };

  const publish = (store, publisher, row) =>
    ingestEnvelope(store, publisher, buildEnvelope(publisher, row, digest), digest, NOW);

  const expectCode = (code, run) => {
    try {
      run();
      assert.fail(`expected ${code} but no error`);
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      check(
        error instanceof ReplicationError && error.code === code,
        `error ${code} (got ${error && error.name}:${error && error.code})`,
      );
    }
  };

  const productRow = (sequence = 1) => ({
    stream: 'inventory',
    sequence,
    operationId: `invn-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      kind: 'product_added',
      operationId: `invn-${sequence}`,
      product: {
        id: 'atta-001',
        name: 'Atta 10kg',
        sku: 'ATTA10',
        unit: 'bag',
        unitPricePaise: 42000,
        stockMilli: 5000,
        revision: 1,
        reorderMilli: 1000,
      },
    },
  });

  const customerRow = (sequence = 1) => ({
    stream: 'customer',
    sequence,
    operationId: `cust-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      kind: 'customer.saved',
      operationId: `cust-${sequence}`,
      value: {
        id: 'cust-ravi',
        name: 'Ravi Singh',
        phone: '9876543210',
        creditLimitPaise: 200000,
        creditDays: 14,
        revision: 1,
        balancePaise: '0',
      },
    },
  });

  const invoiceRow = (sequence, extra = {}) => ({
    stream: 'billing',
    sequence,
    operationId: extra.id || `bill-${sequence}`,
    occurredAtIso: extra.occurredAtIso || ISO,
    payload: {
      version: 1,
      kind: 'invoice.posted',
      operationId: extra.id || `bill-${sequence}`,
      invoice: {
        id: extra.id || `bill-${sequence}`,
        createdAt: extra.occurredAtIso || ISO,
        lines: extra.lines === undefined
          ? [
              {
                productId: 'atta-001',
                name: 'Atta 10kg',
                unit: 'bag',
                quantityMilli: 1000,
                unitPricePaise: TOTAL,
                totalPaise: extra.totalPaise || TOTAL,
              },
            ]
          : extra.lines,
        subtotalPaise: extra.totalPaise || TOTAL,
        taxPaise: 0,
        totalPaise: extra.totalPaise || TOTAL,
        taxBasisPoints: 0,
        tender: extra.tender || 'retail',
        customerId: extra.customerId === undefined ? 'cust-ravi' : extra.customerId,
        customerName: extra.customerName || 'Ravi Singh',
      },
    },
  });

  const retailSale = (sequence, invoiceId, payments) => ({
    stream: 'retail',
    sequence,
    operationId: `sale-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      actorId: 'owner-1',
      receipt: {
        operationId: `sale-${sequence}`,
        kind: 'sale',
        data: {
          invoice: { id: invoiceId, totalPaise: TOTAL, customerId: payments.some((p) => p.method === 'credit') ? 'cust-ravi' : null },
          payments,
        },
      },
    },
  });

  const creditLinked = (sequence, amount) => ({
    stream: 'customer',
    sequence,
    operationId: `cred-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      kind: 'credit.linked',
      operationId: `cred-${sequence}`,
      value: {
        operationId: `cred-${sequence}`,
        customerId: 'cust-ravi',
        kind: 'sale',
        amountPaise: amount,
        balancePaise: String(amount),
      },
    },
  });

  const snapshotOf = (store, principal) => {
    const snap = buildCompanionSnapshot(store, principal, ISO, NOW);
    return parseCompanionSnapshot(snap);
  };

  check(STREAMS.join(',') === 'billing,customer,retail,inventory', 'four independent streams');
  {
    const oldPublisher=actor('publisher',{businessId:'restore-all-streams',deviceId:'restore-fixture-device'});
    const newPublisher={...oldPublisher,restoreGeneration:'gen-2'};
    const oldStore=new CloudStore(); enroll(oldStore,oldPublisher);
    const rows=[
      productRow(1),customerRow(1),
      invoiceRow(1,{id:'restore-split-bill'}),
      retailSale(1,'restore-split-bill',[{id:'restore-cash',method:'cash',amountPaise:60000},{id:'restore-credit',method:'credit',amountPaise:40000}]),
      creditLinked(2,40000),
    ];
    for(const row of rows) publish(oldStore,oldPublisher,row);
    const heads={billing:'1',customer:'2',retail:'1',inventory:'1'};
    const manifest={version:1,businessId:oldPublisher.businessId,deviceId:newPublisher.deviceId,fromGeneration:'gen-1',toGeneration:'gen-2',baseCursor:'5',heads,events:rows.map(row=>buildEnvelope(newPublisher,row,digest))};
    const checkpoint={businessId:oldPublisher.businessId,generation:'gen-1',cursor:'5',heads,events:oldStore.events,projectionDigest:restoreProjectionDigest(oldStore,oldPublisher.businessId)};
    const evidence={manifestDigest:restoreManifestDigest(manifest),projectionDigest:checkpoint.projectionDigest};
    check(verifyRestoreCandidate(manifest,checkpoint,evidence).eventCount===5,'restore replay covers all four streams including split tenders, stock and credit');
    check(oldStore.inventory.values().next().value.quantityMilli===4000n && oldStore.customers.values().next().value.outstandingPaise===40000n,'restore preflight leaves original stock and customer credit unchanged');
    // Independent scalar rows from the native facts SQL fixture, not derived from the cloud store.
    const vector=JSON.parse(readFileSync(join(root,'packages/local-store/fixtures/native-restore-facts-v1.json'),'utf8'));
    const nativeFacts=vector.facts;
    const hashFrames=frames=>digest(frames.map(frame=>JSON.stringify(frame)+'\n').join(''));
    const source={
      version:1,businessId:oldPublisher.businessId,restoreGeneration:'gen-2',
      orderAuthority:'per-stream-only',heads:['1','2','1','1'],eventCount:5,factCount:3,
      outboxDigest:hashFrames([['sornio-native-outbox-v1',oldPublisher.businessId,'gen-2'],
        ...STREAMS.flatMap(stream=>manifest.events.filter(e=>e.stream===stream).map(e=>[
          stream,e.streamSequence,e.operationId,e.eventType,e.occurredAtIso,e.payloadSha256,
        ]))]),
      factsDigest:vector.factsDigest,
    };
    const matched=verifyRestoreCandidate(manifest,checkpoint,evidence,source);
    check(matched.nativeSourceFactsMatched && matched.status==='verified-candidate-only','independent native source facts match candidate without granting publication');
    check(!verifyRestoreCandidate(manifest,checkpoint,evidence).nativeSourceFactsMatched,'cloud-only replay cannot claim native evidence');
    const rebased = {...manifest,baseCursor:'6'};
    expectCode('CONFLICT',()=>verifyRestoreCandidate(rebased,{
      ...checkpoint,cursor:'6',events:checkpoint.events.map(event=>({...event,cursor:String(Number(event.cursor)+1)})),
    },{...evidence,manifestDigest:restoreManifestDigest(rebased)}));
    const first = checkpoint.events[0];
    const reorderedPayload = Object.fromEntries(Object.entries(first.payload).reverse());
    check(verifyRestoreCandidate(manifest,{...checkpoint,events:[{...first,payload:reorderedPayload},...checkpoint.events.slice(1)]},evidence).eventCount === 5,
      'acknowledged JSONB with different object key order still matches');
    for (const altered of [{...first,deviceId:'another-publisher'},{...first,payload:{...first.payload,unexpectedField:'different'}}]) {
      expectCode('CONFLICT',()=>verifyRestoreCandidate(manifest,{...checkpoint,events:[altered,...checkpoint.events.slice(1)]},evidence));
    }
    for(const corrupt of [
      {businessId:'another-native-shop'},
      {restoreGeneration:'gen-old'},
      {orderAuthority:'global'},
      {heads:['1','1','1','1']},
      {eventCount:4},
      {factCount:2},
      {outboxDigest:'0'.repeat(64)},
      {factsDigest:hashFrames([['sornio-native-facts-v1',oldPublisher.businessId],
        ...nativeFacts.slice(0,-1),['stock','atta-001','3999']])},
    ]) expectCode('CONFLICT',()=>verifyRestoreCandidate(manifest,checkpoint,evidence,{...source,...corrupt}));

    for(const corrupt of [
      store=>{store.inventory.values().next().value.quantityMilli+=1n;},
      store=>{store.customers.values().next().value.phone='changed';},
      store=>{store.statements.values().next().value[0].amountPaise+=1n;},
      store=>{store.invoices.values().next().value.cashPaise+=1n;},
    ]){
      const tampered=oldStore.clone();corrupt(tampered);
      const projectionDigest=restoreProjectionDigest(tampered,oldPublisher.businessId);
      expectCode('CONFLICT',()=>verifyRestoreCandidate(manifest,checkpoint,{...evidence,projectionDigest}));
    }
    const pendingRow=invoiceRow(2,{id:'restore-unallocated'});
    const pendingManifest={...manifest,heads:{...heads,billing:'2'},events:[...manifest.events,buildEnvelope(newPublisher,pendingRow,digest)]};
    expectCode('CONFLICT',()=>verifyRestoreCandidate(pendingManifest,checkpoint,{...evidence,manifestDigest:restoreManifestDigest(pendingManifest)}));
    const pendingStore = new CloudStore(); enroll(pendingStore,newPublisher);
    for (const event of pendingManifest.events) ingestEnvelope(pendingStore,newPublisher,event,digest,NOW);
    const pendingProjection = restoreProjectionDigest(pendingStore,oldPublisher.businessId);
    const pendingCheckpoint = {...checkpoint,cursor:'6',heads:pendingManifest.heads,events:pendingStore.events,projectionDigest:pendingProjection};
    expectCode('CONFLICT',()=>verifyRestoreCandidate({...pendingManifest,baseCursor:'6'},pendingCheckpoint,{
      manifestDigest:restoreManifestDigest({...pendingManifest,baseCursor:'6'}),projectionDigest:pendingProjection,
    }));
  }

  const productionSrc = readFileSync(join(root, 'packages/mobile-contracts/src/production.ts'), 'utf8');
  check(productionSrc.includes("PRODUCTION_SYNC_PATH = '/v1/mobile/snapshot'"), 'production path unchanged');
  const productionFlag = readFileSync(join(root, 'apps/mobile/app.json'), 'utf8');
  check(productionFlag.includes('"productionSyncEnabled": false'), 'companion production sync stays disabled');
  const schema = readFileSync(join(root, 'packages/local-store/src/lib.rs'), 'utf8');
  // Pin the schema version to the file rather than to a literal. This check is
  // about the replication contract still matching the store it reads: it must
  // fail if `migrate` and `SCHEMA_VERSION` disagree, and must *not* fail merely
  // because the application added another local migration (Phase 11 added
  // held bills, Phase 13-18J added restaurant, kitchen, hub, staff and
  // session-signout state, taking 12 → 22). A literal here turned every one of
  // those into a red replication gate without any replication defect, which is
  // how a guard stops being read.
  const declaredVersion = /const SCHEMA_VERSION: i64 = (\d+);/.exec(schema)?.[1];
  check(declaredVersion !== undefined, 'store declares a numeric schema version');
  const migrations = [...schema.matchAll(/if locked_version < (\d+)/g)].map((m) => Number(m[1]));
  check(
    migrations.length > 0 && Math.max(...migrations) === Number(declaredVersion),
    `store migrations stay in step with SCHEMA_VERSION (${declaredVersion})`,
  );
  check(schema.includes('pub mod replication;'), 'sidecar publisher module is declared');
  const rust = readFileSync(join(root, 'packages/local-store/src/replication.rs'), 'utf8');
  check(rust.includes('unpublished_replication'), 'native unpublished outbox reader is wired');
  check(rust.includes('never opens a network socket'), 'native reader does not take the network lock');
  check(rust.includes('ReplicationSidecar'), 'native sidecar is durable SQLCipher state');
  check(rust.includes('payload_text'), 'native envelope carries outbox TEXT');
  check(rust.includes('does not open sockets'), 'native publisher crate does not open sockets');
  check(!rust.includes('map.get(*key)'), 'timestamp walk borrows map keys');
  check(rust.includes('validate_ack'), 'native publisher validates cloud acknowledgements');
  const desktopMain = readFileSync(join(root, 'apps/desktop/src-tauri/src/main.rs'), 'utf8');
  check(desktopMain.includes('reset_sidecar_file'), 'desktop restore discards sidecar acks');

  const classified = classifyPayments(
    [
      { id: 'pay-cash', method: 'cash', amountPaise: 60000 },
      { id: 'pay-upi', method: 'upi', amountPaise: 40000 },
    ],
    100000,
    null,
  );
  check(classified.cashPaise === 60000n && classified.digitalPaise === 40000n && classified.customerCreditPaise === 0n, 'UPI is digital not credit');

  const nativeText = '{ "kind": "invoice.posted", "invoice": { "id": "bill-hash", "createdAt": "2026-11-03T10:00:00.000Z", "totalPaise": 100000, "tender": "cash", "customerId": null, "customerName": "Walk-in", "lines": [], "subtotalPaise": 100000, "taxPaise": 0, "taxBasisPoints": 0 } }';
  const hashed = buildEnvelope(
    actor('publisher'),
    {
      stream: 'billing',
      sequence: 1,
      operationId: 'bill-hash',
      occurredAtIso: ISO,
      payload: JSON.parse(nativeText),
      payloadText: nativeText,
    },
    digest,
  );
  check(hashed.payloadSha256 === digest(nativeText), 'envelope digest is native outbox TEXT');
  check(hashed.payloadSha256 !== digest(JSON.stringify(JSON.parse(nativeText))), 'envelope digest is not JSON.stringify of the parsed object');

  try {
    const unexpected = classifyPayments([{ id: 'pay-x', method: 'cheque', amountPaise: 100000 }], 100000, null);
    assert.fail(`cheque was classified ${JSON.stringify(unexpected, (_, v) => typeof v === 'bigint' ? v.toString() : v)}`);
  } catch (error) {
    check(error instanceof ReplicationError && error.code === 'INVALID_ENVELOPE', `cheque rejected (${error && error.message})`);
  }
  expectCode('INVALID_ENVELOPE', () =>
    classifyPayments(
      [
        { id: 'dup', method: 'cash', amountPaise: 50000 },
        { id: 'dup', method: 'upi', amountPaise: 50000 },
      ],
      100000,
      null,
    ),
  );
  expectCode('INVALID_ENVELOPE', () => classifyPayments([{ id: 'pay-x', method: 'cash', amountPaise: 1 }], 100000, null));
  expectCode('INVALID_ENVELOPE', () =>
    classifyPayments([{ id: 'pay-x', method: 'credit', amountPaise: 100000 }], 100000, null),
  );

  const publisher = actor('publisher');
  const owner = actor('owner');
  const manager = actor('manager');
  const cashier = actor('cashier');
  const auditor = actor('auditor');
  expectCode('FORBIDDEN', () => requirePublisherRole(owner, NOW));
  expectCode('FORBIDDEN', () => requirePublisherRole(cashier, NOW));
  check(requirePublisherRole(publisher, NOW).role === 'publisher', 'publisher role may flush locally');

  function setup(name) {
    const store = new CloudStore();
    enroll(store, actor('publisher', { deviceId: `device-publisher-${name}` }));
    enroll(store, actor('owner', { deviceId: `device-owner-${name}` }));
    enroll(store, actor('manager', { deviceId: `device-manager-${name}` }));
    enroll(store, actor('cashier', { deviceId: `device-cashier-${name}` }));
    enroll(store, actor('auditor', { deviceId: `device-auditor-${name}` }));
    const pub = actor('publisher', { deviceId: `device-publisher-${name}` });
    const own = actor('owner', { deviceId: `device-owner-${name}` });
    const cashr = actor('cashier', { deviceId: `device-cashier-${name}` });
    publish(store, pub, productRow(1));
    publish(store, pub, customerRow(1));
    return { store, pub, own, cashr };
  }

  const cashOnly = setup('cash');
  publish(cashOnly.store, cashOnly.pub, invoiceRow(1, { id: 'bill-cash', tender: 'cash', customerId: null, customerName: 'Walk-in' }));
  let parsed = snapshotOf(cashOnly.store, cashOnly.own);
  check(parsed.schemaVersion === 2, 'live snapshot is schema v2');
  check(parsed.overview.todaySales.cashPaise === '100000', 'full cash');
  check(parsed.overview.todaySales.creditPaise === '0', 'full cash has no customer credit');
  check(parsed.overview.todaySales.digitalPaise === '0', 'full cash has no digital');
  check(parsed.projectionComplete === true, 'cash invoice is complete without retail');

  // A customer may be attached to an ordinary cash invoice without creating
  // debt. Check the actual ingest and projection, including an exact retry.
  const cashCustomer = setup('cash-customer');
  const cashCustomerInvoice = invoiceRow(1, { id: 'bill-customer-cash', tender: 'cash', customerId: 'cust-ravi' });
  const firstCashCustomerAck = publish(cashCustomer.store, cashCustomer.pub, cashCustomerInvoice);
  const secondCashCustomerAck = publish(cashCustomer.store, cashCustomer.pub, cashCustomerInvoice);
  check(firstCashCustomerAck.duplicate === false, 'customer cash invoice accepted');
  check(secondCashCustomerAck.duplicate === true && secondCashCustomerAck.cursor === firstCashCustomerAck.cursor, 'customer cash retry is idempotent');
  parsed = snapshotOf(cashCustomer.store, cashCustomer.own);
  check(parsed.overview.todaySales.cashPaise === '100000', 'customer cash is projected as cash once');
  check(parsed.overview.todaySales.creditPaise === '0', 'customer cash does not create credit');
  check(cashCustomer.store.customers.get('biz-kirana-01|cust-ravi').outstandingPaise === 0n, 'customer cash does not change customer debt');
  check(cashCustomer.store.invoices.get('biz-kirana-01|bill-customer-cash').customerId === 'cust-ravi', 'customer cash preserves invoice customer');

  const upiOnly = setup('upi');
  publish(upiOnly.store, upiOnly.pub, invoiceRow(1, { id: 'bill-upi', tender: 'retail', customerId: null, customerName: 'Walk-in' }));
  publish(upiOnly.store, upiOnly.pub, retailSale(1, 'bill-upi', [{ id: 'p-upi', method: 'upi', amountPaise: TOTAL }]));
  parsed = snapshotOf(upiOnly.store, upiOnly.own);
  check(parsed.overview.todaySales.digitalPaise === '100000', 'full UPI is digital');
  check(parsed.overview.todaySales.creditPaise === '0', 'UPI is not customer credit');
  check(parsed.overview.todaySales.cashPaise === '0', 'UPI is not cash');
  check(parsed.overview.todayCollectionsPaise === '0', 'UPI is not a cash collection');
  check(parsed.activity[0].digitalPaise === '100000', 'activity keeps UPI as digital');

  const cardOnly = setup('card');
  publish(cardOnly.store, cardOnly.pub, invoiceRow(1, { id: 'bill-card', tender: 'retail', customerId: null, customerName: 'Walk-in' }));
  publish(cardOnly.store, cardOnly.pub, retailSale(1, 'bill-card', [{ id: 'p-card', method: 'card', amountPaise: TOTAL }]));
  parsed = snapshotOf(cardOnly.store, cardOnly.own);
  check(parsed.overview.todaySales.digitalPaise === '100000' && parsed.overview.todaySales.creditPaise === '0', 'card is digital not credit');

  const creditOnly = setup('credit');
  publish(creditOnly.store, creditOnly.pub, invoiceRow(1, { id: 'bill-credit', tender: 'credit', customerId: 'cust-ravi' }));
  parsed = snapshotOf(creditOnly.store, creditOnly.own);
  check(parsed.overview.todaySales.creditPaise === '100000', 'full customer credit');
  check(parsed.overview.todaySales.digitalPaise === '0', 'credit tender is not digital');

  const splitCashCredit = setup('split-cc');
  publish(splitCashCredit.store, splitCashCredit.pub, invoiceRow(1, { id: 'bill-split-1', tender: 'retail' }));
  publish(
    splitCashCredit.store,
    splitCashCredit.pub,
    retailSale(1, 'bill-split-1', [
      { id: 'pay-cash', method: 'cash', amountPaise: 60000 },
      { id: 'pay-credit', method: 'credit', amountPaise: 40000 },
    ]),
  );
  publish(splitCashCredit.store, splitCashCredit.pub, creditLinked(2, 40000));
  parsed = snapshotOf(splitCashCredit.store, splitCashCredit.own);
  check(parsed.overview.todaySales.totalPaise === '100000', '₹1,000 total');
  check(parsed.overview.todaySales.cashPaise === '60000', '₹600 cash');
  check(parsed.overview.todaySales.creditPaise === '40000', '₹400 customer credit');
  check(parsed.overview.todaySales.digitalPaise === '0', 'split cash/credit has no digital');
  check(parsed.customers[0].outstandingPaise === '40000', 'outstanding from credit.linked');
  const applied = decideSnapshotApply(null, toSyncEnvelope(parsed, splitCashCredit.own.deviceId));
  check(applied.ok === true && applied.kind === 'applied', 'v2 snapshot applies');

  const splitUpiCredit = setup('split-uc');
  publish(splitUpiCredit.store, splitUpiCredit.pub, invoiceRow(1, { id: 'bill-upi-credit', tender: 'retail' }));
  publish(
    splitUpiCredit.store,
    splitUpiCredit.pub,
    retailSale(1, 'bill-upi-credit', [
      { id: 'pay-upi', method: 'upi', amountPaise: 60000 },
      { id: 'pay-credit', method: 'credit', amountPaise: 40000 },
    ]),
  );
  parsed = snapshotOf(splitUpiCredit.store, splitUpiCredit.own);
  check(parsed.overview.todaySales.digitalPaise === '60000', 'UPI share stays digital');
  check(parsed.overview.todaySales.creditPaise === '40000', 'credit share stays customer credit');
  check(parsed.overview.todaySales.cashPaise === '0', 'UPI+credit has no cash');

  const mixedCardCash = setup('mix');
  publish(mixedCardCash.store, mixedCardCash.pub, invoiceRow(1, { id: 'bill-mix', tender: 'retail', customerId: null, customerName: 'Walk-in' }));
  publish(
    mixedCardCash.store,
    mixedCardCash.pub,
    retailSale(1, 'bill-mix', [
      { id: 'pay-cash', method: 'cash', amountPaise: 25000 },
      { id: 'pay-card', method: 'card', amountPaise: 75000 },
    ]),
  );
  parsed = snapshotOf(mixedCardCash.store, mixedCardCash.own);
  check(parsed.overview.todaySales.cashPaise === '25000', 'mixed cash');
  check(parsed.overview.todaySales.digitalPaise === '75000', 'mixed card');
  check(parsed.overview.todaySales.creditPaise === '0', 'mixed card is not credit');

  const cashierSnap = snapshotOf(splitCashCredit.store, splitCashCredit.cashr);
  check(cashierSnap.customers.length === 0, 'cashier snapshot omits customers');
  check(cashierSnap.overview.outstandingCreditPaise === '0', 'cashier outstanding withheld');

  const store = new CloudStore();
  enroll(store, publisher);
  enroll(store, owner);
  enroll(store, manager);
  enroll(store, cashier);
  enroll(store, auditor);
  expectCode('FORBIDDEN', () => requirePublisher(store, owner, NOW));
  expectCode('FORBIDDEN', () => requireReader(store, publisher, NOW));
  check(requireReader(store, owner, NOW).role === 'owner', 'owner may read after enrollment');

  const cursorBefore = store.cursor('biz-kirana-01');
  expectCode('INVALID_ENVELOPE', () =>
    publish(store, publisher, invoiceRow(1, { id: 'bill-float', tender: 'cash', customerId: null, totalPaise: 10.5, lines: [] })),
  );
  check(store.cursor('biz-kirana-01') === cursorBefore, 'invalid event does not advance cursor');
  check(store.invoices.size === 0, 'invalid event does not create an invoice');

  publish(store, publisher, productRow(1));
  publish(store, publisher, customerRow(1));
  publish(store, publisher, retailSale(1, 'bill-later', [{ id: 'p-cash', method: 'cash', amountPaise: TOTAL }]));
  let incomplete = snapshotOf(store, owner);
  check(incomplete.activity.length === 0, 'retail without billing is not visible');
  check(incomplete.projectionComplete === false, 'incomplete allocation is not marked complete');
  publish(store, publisher, invoiceRow(1, { id: 'bill-later', tender: 'retail', customerId: null, customerName: 'Walk-in' }));
  parsed = snapshotOf(store, owner);
  check(parsed.activity.length === 1 && parsed.activity[0].id === 'bill-later', 'billing after retail completes the invoice');
  check(parsed.projectionComplete === true, 'correlated sale becomes complete');
  check(parsed.activity[0].id !== 'sale-1', 'activity id is the invoice id not the retail operation');

  const again = publish(store, publisher, invoiceRow(1, { id: 'bill-later', tender: 'retail', customerId: null, customerName: 'Walk-in' }));
  check(again.duplicate === true, 'identical replay is idempotent');
  const original = buildEnvelope(publisher, invoiceRow(1, { id: 'bill-later', tender: 'retail', customerId: null, customerName: 'Walk-in' }), digest);
  for (const changed of [
    { streamSequence: '9' },
    { eventType: 'another.event' },
    { occurredAtIso: '2026-11-03T10:01:00.000Z' },
  ]) {
    expectCode('CONFLICT', () => ingestEnvelope(store, publisher, { ...original, ...changed }, digest, NOW));
  }
  const sameNativeOperation = new CloudStore();
  enroll(sameNativeOperation, publisher);
  enroll(sameNativeOperation, owner);
  const sharedId = 'bill-shared-operation';
  publish(sameNativeOperation, publisher, invoiceRow(1, { id: sharedId, tender: 'retail', customerId: null, lines: [] }));
  const sharedRetail = retailSale(1, sharedId, [{ id: 'pay-shared', method: 'cash', amountPaise: TOTAL }]);
  sharedRetail.operationId = sharedId;
  sharedRetail.payload.receipt.operationId = sharedId;
  check(!publish(sameNativeOperation, publisher, sharedRetail).duplicate, 'billing and retail may share an operation id');
  check(snapshotOf(sameNativeOperation, owner).activity[0].cashPaise === '100000', 'same-id retail completes billing allocation exactly once');
  check(publish(sameNativeOperation, publisher, sharedRetail).duplicate, 'same-id retail retry remains idempotent after clone');
  const nextPublisher = { ...publisher, restoreGeneration: 'gen-2' };
  sameNativeOperation.rotateGeneration(publisher.businessId, 'gen-2');
  expectCode('STALE_GENERATION', () => snapshotOf(sameNativeOperation, owner));
  const nextOwner = { ...owner, restoreGeneration: 'gen-2' };
  enroll(sameNativeOperation, nextOwner);
  expectCode('STALE_GENERATION', () => snapshotOf(sameNativeOperation, nextOwner));
  expectCode('STALE_GENERATION', () => publish(sameNativeOperation, nextPublisher, invoiceRow(1, { id: sharedId, tender: 'cash', customerId: null, lines: [] })));
  check(sameNativeOperation.cursor(publisher.businessId) === 2n, 'unreconciled restore never advances cursor');

  expectCode('CONFLICT', () => publish(store, publisher, invoiceRow(9, { id: 'bill-later', tender: 'cash', customerId: null, totalPaise: 1, lines: [] })));

  expectCode('GAP', () => publish(store, publisher, invoiceRow(3, { id: 'bill-gap', tender: 'cash', customerId: null, lines: [] })));
  publish(store, publisher, invoiceRow(2, { id: 'bill-cash-2', tender: 'cash', customerId: null, customerName: 'Walk-in', lines: [] }));

  store.revoke(publisher.deviceId);
  expectCode('REVOKED', () =>
    publish(store, { ...publisher, revoked: false }, invoiceRow(3, { id: 'bill-revoked', tender: 'cash', customerId: null, lines: [] })),
  );
  store.devices.get(publisher.deviceId).revoked = false;

  const other = actor('publisher', {
    businessId: 'biz-salon-99',
    businessName: 'Model Town Salon',
    portalId: 'salon',
    deviceId: 'device-publisher-99',
  });
  const otherOwner = actor('owner', {
    businessId: 'biz-salon-99',
    businessName: 'Model Town Salon',
    portalId: 'salon',
    deviceId: 'device-owner-99',
    displayName: 'salon owner',
  });
  enroll(store, other);
  enroll(store, otherOwner);
  publish(store, other, invoiceRow(1, { id: 'bill-salon-1', tender: 'cash', customerId: null, customerName: 'Walk-in', lines: [] }));
  const salon = snapshotOf(store, otherOwner);
  check(salon.activity.every((row) => row.id.startsWith('bill-salon')), 'business B cannot see business A');

  expectCode('STALE_GENERATION', () =>
    ingestEnvelope(
      store,
      { ...publisher, restoreGeneration: 'gen-old', revoked: false },
      buildEnvelope({ ...publisher, restoreGeneration: 'gen-old' }, invoiceRow(4, { id: 'bill-old' }), digest),
      digest,
      NOW,
    ),
  );

  const sidecar = new CloudStore();
  const pub = enroll(sidecar, actor('publisher', { deviceId: 'device-publisher-flush' }));
  enroll(sidecar, actor('owner', { deviceId: 'device-owner-flush' }));
  const transport = new InMemoryTransport(sidecar, pub, digest, () => NOW);
  const persistedAcks = [];
  const desktop = new DesktopPublisher(pub, digest, transport, 'gen-1', {
    persist(ack) {
      persistedAcks.push({ restoreGeneration: ack.restoreGeneration, lastSequence: { ...ack.lastSequence } });
    },
  });
  desktop.noteCommit(productRow(1));
  desktop.noteCommit(invoiceRow(1, { id: 'bill-off', tender: 'cash', customerId: null, customerName: 'Walk-in', lines: [] }));
  desktop.writerLocked = true;
  let lockedDuringSend = false;
  const originalSend = transport.send.bind(transport);
  transport.send = async (envelope) => {
    lockedDuringSend = desktop.writerLocked;
    return originalSend(envelope);
  };
  await desktop.flush(NOW);
  check(lockedDuringSend === false, 'network flush does not hold the writer lock');
  check(persistedAcks.length >= 1, 'sidecar ack is persisted only after a successful send');
  transport.failure = 'network';
  desktop.noteCommit(invoiceRow(2, { id: 'bill-offline', tender: 'cash', customerId: null, customerName: 'Walk-in', lines: [] }));
  try {
    await desktop.flush(NOW);
    assert.fail('network should fail');
  } catch (error) {
    check(checkoutProceedsIfCloudDown(error), 'checkout continues when cloud is down');
    check(desktop.pending.some((row) => row.operationId === 'bill-offline'), 'failed publish stays pending');
  }
  transport.failure = 'none';
  await desktop.flush(NOW);
  check(!desktop.pending.some((row) => row.operationId === 'bill-offline'), 'retry after network success');
  desktop.onRestore('gen-2');
  check(desktop.ack.lastSequence.billing === 0, 'restore generation resets publish cursor');

  const sqlPath = join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql');
  const sql = readFileSync(sqlPath, 'utf8');
  const hardeningPath = join(root, 'packages/replication-cloud/sql/20261204000000_replication_rls_hardening.sql');
  const hardeningSql = readFileSync(hardeningPath, 'utf8');
  check(sql.includes('REVIEW ONLY'), 'SQL migration is review-only');
  check(sql.includes('digital_paise'), 'schema stores digital tenders separately');
  check(sql.includes("allocation_status = 'pending'"), 'incomplete invoices are explicit');
  check(sql.includes('sornio_cashier'), 'cashier is a distinct database role');
  check(!sql.includes('GRANT SELECT ON native_replication.customers TO sornio_cashier'), 'cashier is not granted customer ledger');
  check(sql.includes('security_invoker'), 'posted invoice view uses invoker rights');
  check(sql.includes('customer_statements'), 'customer statements persist in SQL');
  // The base migration stays the historically applied version; the RLS hardening
  // ships as a forward migration so it reaches already-provisioned databases.
  check(!sql.includes('businesses_readers'), 'base migration is not edited in place with hardening');
  check(hardeningSql.includes('REVIEW ONLY'), 'RLS hardening migration is review-only');
  check(hardeningSql.includes('DROP POLICY IF EXISTS'), 'RLS hardening migration is idempotent for upgrades');
  check(hardeningSql.includes('businesses_readers') && hardeningSql.includes('acks_readers'), 'forward migration carries the reader-policy hardening');
  const postgresSrc = readFileSync(join(root, 'packages/replication-cloud/src/postgres.ts'), 'utf8');
  check(postgresSrc.includes("set_config('request.jwt.claims'"), 'JWT claims are set through set_config');
  check(postgresSrc.includes(', true)'), 'JWT claims are transaction-local');
  check(
    postgresSrc.includes("set_config('request.jwt.claims', $1, true)") &&
      !/replace\(\/'\/g/.test(postgresSrc),
    'JWT claims are bound as a parameter, never interpolated into the SQL text',
  );
  check(postgresSrc.includes('hydrateFromPostgres'), 'projections hydrate from PostgreSQL');
  check(postgresSrc.includes('persistProjections'), 'all stream projections persist in the ingest transaction');

  const { PGlite } = await import('@electric-sql/pglite');
  // Exercise the exact locked Neon schema separately from the historical
  // GUC/role migrations. The synthetic admin is fixture-only.
  {
    const lockedNeon = new PGlite();
    try {
      await applyReplicationMigration(lockedNeon, readFileSync(join(root, 'neon/migrations/0002_locked_native_replication.sql'), 'utf8'));
      const lockedTables = await lockedNeon.query(`SELECT count(*)::int AS n FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'native_replication' AND c.relkind = 'r'
          AND c.relrowsecurity AND c.relforcerowsecurity`);
      check(lockedTables.rows[0].n === 11, 'exact Neon migration preserves forced RLS on all 11 tables');
      const policies = await lockedNeon.query("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'native_replication'");
      check(policies.rows[0].n === 0, 'locked Neon migration has no legacy claim-based policies');
      const neonPub = actor('publisher', { businessId: 'biz-neon-fixture', deviceId: 'device-neon-fixture' });
      const neonOwn = actor('owner', { businessId: neonPub.businessId, deviceId: 'device-neon-reader' });
      await enrollPrivileged(lockedNeon, neonPub);
      await enrollPrivileged(lockedNeon, neonOwn);
      const billing = buildEnvelope(neonPub, invoiceRow(1, { id: sharedId, tender: 'retail', customerId: null, lines: [] }), digest);
      const retail = buildEnvelope(neonPub, sharedRetail, digest);
      await ingestDurable(lockedNeon, neonPub, billing, digest, NOW);
      const retailAck = await ingestDurable(lockedNeon, neonPub, retail, digest, NOW);
      check((await ingestDurable(lockedNeon, neonPub, retail, digest, NOW)).cursor === retailAck.cursor, 'exact Neon schema preserves stream-scoped ack on retry');
      await assert.rejects(ingestDurable(lockedNeon, neonPub, { ...retail, streamSequence: '2' }, digest, NOW), (error) => error instanceof ReplicationError && error.code === 'CONFLICT');
      const snap = await snapshotFromPostgres(lockedNeon, neonOwn, ISO, NOW, buildCompanionSnapshot);
      check(parseCompanionSnapshot(snap).activity[0].cashPaise === '100000', 'exact Neon schema projects correlated financial event once');
      await lockedNeon.query('UPDATE native_replication.devices SET restore_generation = $2 WHERE device_id = $1', [neonPub.deviceId, 'gen-2']);
      const neonRestored = { ...neonPub, restoreGeneration: 'gen-2' };
      // Preflight must preserve committed ack order and stream heads, and rebuild
      // from scratch without altering durable events, acks, devices or projections.
      const restoredBilling = {...billing, restoreGeneration:'gen-2'};
      const restoredRetail = {...retail, restoreGeneration:'gen-2'};
      const manifest = {
        version:1, businessId:neonPub.businessId, deviceId:neonPub.deviceId,
        fromGeneration:'gen-1', toGeneration:'gen-2', baseCursor:retailAck.cursor,
        heads:{billing:'1',customer:'0',retail:'1',inventory:'0'},
        events:[restoredBilling,restoredRetail],
      };
      const checkpointStore=await hydrateFromPostgres(lockedNeon,neonPub.businessId);
      const checkpoint={
        businessId:neonPub.businessId,generation:'gen-1',cursor:retailAck.cursor,
        heads:manifest.heads,events:[...checkpointStore.events].sort((a,b)=>Number(a.cursor)-Number(b.cursor)),
        projectionDigest:restoreProjectionDigest(checkpointStore,neonPub.businessId),
      };
      const evidence={manifestDigest:restoreManifestDigest(manifest),projectionDigest:checkpoint.projectionDigest};
      const verified=await preflightRestoreFromPostgres(lockedNeon,manifest,evidence);
      check(verified.status==='verified-candidate-only' && verified.eventCount===2 && verified.committedEventCount===2,'exact Neon restore preflight proves unchanged history without publication');
      const sourceFrames=rows=>digest(rows.map(row=>JSON.stringify(row)+'\n').join(''));
      const sourceEvidence={
        version:1,businessId:neonPub.businessId,restoreGeneration:'gen-2',orderAuthority:'per-stream-only',
        heads:['1','0','1','0'],eventCount:2,factCount:1,
        outboxDigest:sourceFrames([['sornio-native-outbox-v1',neonPub.businessId,'gen-2'],
          ...manifest.events.map(e=>[e.stream,e.streamSequence,e.operationId,e.eventType,e.occurredAtIso,e.payloadSha256])]),
        factsDigest:sourceFrames([['sornio-native-facts-v1',neonPub.businessId],['invoice',sharedId,'100000','100000','0','0','retail','']]),
      };
      check((await preflightRestoreFromPostgres(lockedNeon,manifest,evidence,sourceEvidence)).nativeSourceFactsMatched,'durable preflight compares the separate native facts under one read snapshot');
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,manifest,evidence,{...sourceEvidence,outboxDigest:'0'.repeat(64)}),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'durable preflight rejects mismatched native outbox evidence');

      check(Object.isFrozen(verified) && Object.isFrozen(verified.heads),'restore preflight report cannot be mutated into authorization');
      const oldState=await lockedNeon.query('SELECT cursor,restore_generation FROM native_replication.projection_cursor WHERE business_id=$1',[neonPub.businessId]);
      check(oldState.rows[0].cursor===retailAck.cursor && oldState.rows[0].restore_generation==='gen-1','verified preflight leaves committed cursor and generation unchanged');
      check((await lockedNeon.query('SELECT count(*)::int AS n FROM native_replication.acks')).rows[0].n===2,'verified preflight preserves old acknowledgements');
      const compare=(candidate)=>({...evidence,manifestDigest:restoreManifestDigest(candidate)});
      const omitted={...manifest,heads:{...manifest.heads,retail:'0'},events:[restoredBilling]};
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,omitted,compare(omitted)),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'restored backup missing committed event is denied');
      const reversed={...manifest,events:[restoredRetail,restoredBilling]};
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,reversed,compare(reversed)),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'restore cannot guess cross-stream order or reorder committed events');
      const different=buildEnvelope(neonRestored,invoiceRow(1,{id:sharedId,tender:'cash',customerId:null,lines:[]}),digest);
      const changed={...manifest,events:[different,restoredRetail]};
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,changed,compare(changed)),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'restore changed committed native payload rejected even with matching manifest digest');
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,manifest,{...evidence,projectionDigest:'0'.repeat(64)}),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'independent native state digest must match rebuilt projection');
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,manifest,{...evidence,manifestDigest:'0'.repeat(64)}),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'manifest digest must match independently verified evidence');
      const gap={...manifest,events:[{...restoredBilling,streamSequence:'2'},restoredRetail]};
      expectCode('CONFLICT',()=>restoreManifestDigest(gap));
      const foreign={...manifest,events:[{...restoredBilling,businessId:'foreign-shop-01'},restoredRetail]};
      expectCode('CONFLICT',()=>restoreManifestDigest(foreign));
      const noText={...manifest,events:[{...restoredBilling,payloadText:undefined},restoredRetail]};
      expectCode('CONFLICT',()=>restoreManifestDigest(noText));
      const duplicateOp={...manifest,heads:{...manifest.heads,billing:'2'},events:[restoredBilling,restoredRetail,{...restoredBilling,streamSequence:'2'}]};
      expectCode('CONFLICT',()=>restoreManifestDigest(duplicateOp));
      const invalidDate={...manifest,events:[{...restoredBilling,occurredAtIso:'2026-02-30T10:00:00Z'},restoredRetail]};
      expectCode('INVALID_ENVELOPE',()=>restoreManifestDigest(invalidDate));
      const overflow={...manifest,events:[{...restoredBilling,streamSequence:'9223372036854775808'},restoredRetail]};
      expectCode('INVALID_ENVELOPE',()=>restoreManifestDigest(overflow));
      expectCode('EXPIRED',()=>requirePublisherRole({...neonPub,expiresAtMs:NaN},NOW));
      expectCode('INVALID_ENVELOPE',()=>buildEnvelope(neonPub,{...invoiceRow(1),sequence:Number.MAX_SAFE_INTEGER+1},digest));

      const extra=buildEnvelope(neonRestored,invoiceRow(2,{id:'restore-new-cash-bill',tender:'cash',customerId:null,lines:[]}),digest);
      const extended={...manifest,heads:{...manifest.heads,billing:'2'},events:[...manifest.events,extra]};
      const independentStore=new CloudStore(); enroll(independentStore,neonRestored);
      for(const event of extended.events) ingestEnvelope(independentStore,neonRestored,event,digest,NOW);
      const extendedEvidence={manifestDigest:restoreManifestDigest(extended),projectionDigest:restoreProjectionDigest(independentStore,neonPub.businessId)};
      expectCode('CONFLICT',()=>verifyRestoreCandidate(extended,checkpoint,extendedEvidence));
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,extended,extendedEvidence),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'restore rejects an unacknowledged suffix even when the cloud replay matches the supplied projection digest');
      await lockedNeon.query('UPDATE native_replication.invoices SET counterparty=$2 WHERE business_id=$1',[neonPub.businessId,'mismatched projection']);
      await assert.rejects(preflightRestoreFromPostgres(lockedNeon,manifest,evidence),e=>e instanceof ReplicationError && e.code==='CONFLICT');
      check(true,'restore detects existing projection drift instead of silently repairing it');
      await lockedNeon.query('UPDATE native_replication.invoices SET counterparty=$2 WHERE business_id=$1',[neonPub.businessId,checkpointStore.invoices.values().next().value.counterparty]);

      await assert.rejects(ingestDurable(lockedNeon, neonRestored, { ...billing, restoreGeneration: 'gen-2' }, digest, NOW), (error) => error instanceof ReplicationError && error.code === 'STALE_GENERATION');
      await assert.rejects(snapshotFromPostgres(lockedNeon, neonOwn, ISO, NOW, buildCompanionSnapshot), (error) => error instanceof ReplicationError && error.code === 'STALE_GENERATION');
      check(true, 'exact Neon schema refuses unreconciled restore writes and reads');
      await lockedNeon.exec('CREATE ROLE replication_fixture_client NOLOGIN NOBYPASSRLS; SET ROLE replication_fixture_client');
      try {
        await assert.rejects(lockedNeon.query('SELECT * FROM native_replication.events'), (error) => error.code === '42501');
        check(true, 'unprivileged Neon fixture client cannot read replication data');
      } finally {
        await lockedNeon.exec('RESET ROLE');
      }
    } finally {
      await lockedNeon.close();
    }
  }
  // End-to-end synthetic admission + exact staged SQL + durable financial writer.
  // The fixture administrator simulates a future transaction-pinned adapter;
  // no real service role or runtime grant is installed.
  {
    const { setupNeonFixture, asFixtureRole, ids, neon, A, token: providerToken } = await import('../neon/tests/fixture.mjs');
    const { mintNativePublisherCredential } = require(join(out, 'replication-cloud/src/credential.js'));
    const fixture = new PGlite();
    try {
      await setupNeonFixture(fixture);
      const publisher = actor('publisher', { businessId: 'native-credential-fixture', deviceId: 'device-credential-fixture' });
      const ownerSession = (await fixture.query('SELECT id FROM neon_auth.session WHERE "userId"=$1',[neon.owner])).rows[0].id;
      const args = [providerToken('owner'),neon.owner,A,ownerSession,ids.owner,publisher.deviceId];
      await fixture.query("INSERT INTO native_replication.businesses(business_id,business_name,portal_id) VALUES($1,'Credential fixture','kirana')",[publisher.businessId]);
      await fixture.query('INSERT INTO native_replication.tenant_links VALUES($1,$2)',[A,publisher.businessId]);
      const issue=(credential,revision)=>asFixtureRole(fixture,'sornio_neon_device_owner',
        'SELECT sornio_api.issue_native_publisher($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',
        [...args,publisher.restoreGeneration,credential.digest,revision,true]);
      const first=mintNativePublisherCredential();
      await issue(first,0);
      const operations=[];
      const observed={
        exec: async sql=>{operations.push({sql}); return fixture.exec(sql);},
        query: async(sql,params)=>{operations.push({sql,params}); return fixture.query(sql,params);},
      };
      const billing=buildEnvelope(publisher,invoiceRow(1,{id:'bill-credential-bound',tender:'cash',customerId:null,lines:[]}),digest);
      await assert.rejects(ingestCredentialBound(observed,'invalid',billing), e=>e instanceof ReplicationError && e.code==='UNAUTHENTICATED');
      check(operations.length===0,'malformed credential does not touch database');
      const failedOps=[];
      const failedDb={
        exec:async sql=>{failedOps.push(sql);},
        query:async()=>{throw new Error(first.token);},
      };
      await assert.rejects(ingestCredentialBound(failedDb,first.token,billing), e=>e.message==='Publisher replication temporarily unavailable.' && !e.cause);
      check(failedOps.join(',')==='BEGIN,ROLLBACK','unexpected credential database failure is rolled back and redacted');

      await assert.rejects(ingestCredentialBound(observed,first.token,{...billing,businessId:'another-native-shop'}), e=>e instanceof ReplicationError && e.code==='UNAUTHENTICATED');
      check((await fixture.query('SELECT count(*)::int AS n FROM native_replication.events')).rows[0].n===0,'foreign credential writes no event');
      operations.length=0;
      const ack=await ingestCredentialBound(observed,first.token,billing);
      check(operations[0].sql==='BEGIN' && operations[1].sql.includes('resolve_native_publisher') && operations.at(-1).sql==='COMMIT','credential admission and event commit use one transaction');
      check(operations[1].params[0]===first.digest && !JSON.stringify(operations).includes(first.token),'raw publisher secret never reaches SQL');
      check(!ack.duplicate && (await ingestCredentialBound(observed,first.token,billing)).duplicate,'credential-bound ingest preserves exact replay');
      let admissions=0;
      const retryDb={
        exec:sql=>fixture.exec(sql),
        query:(sql,params)=>{
          if (sql.includes('resolve_native_publisher') && ++admissions===1) {
            throw Object.assign(new Error('synthetic deadlock'),{code:'40P01'});
          }
          return fixture.query(sql,params);
        },
      };
      check((await ingestCredentialBound(retryDb,first.token,billing)).duplicate && admissions===2,'transaction retry repeats credential admission');

      const next=mintNativePublisherCredential();
      await issue(next,1);
      await assert.rejects(ingestCredentialBound(observed,first.token,billing), e=>e instanceof ReplicationError && e.code==='UNAUTHENTICATED');
      check((await ingestCredentialBound(observed,next.token,billing)).cursor===ack.cursor,'rotated credential retrieves original ack; old credential denied');
      const revoked=await asFixtureRole(fixture,'sornio_neon_device_owner',
        'SELECT sornio_api.revoke_native_publisher($1,$2,$3,$4,$5,$6,$7) AS result',[...args,true]);
      check(revoked.changed,'publisher revoke committed');
      await assert.rejects(ingestCredentialBound(observed,next.token,billing), e=>e instanceof ReplicationError && e.code==='UNAUTHENTICATED');
      const committed=await fixture.query('SELECT count(*)::int AS n FROM native_replication.acks');
      check(committed.rows[0].n===1,'rotation and revocation do not duplicate or delete committed acknowledgements');
      check((await fixture.query("SELECT total_paise::text AS total FROM native_replication.invoices WHERE invoice_id='bill-credential-bound'")).rows[0].total==='100000','credential operations leave financial projection intact');
    } finally { await fixture.close(); }
  }
  const pg = new PGlite();
  // Fresh installation: base migration followed by the forward RLS hardening.
  await applyReplicationMigration(pg, sql + '\n' + hardeningSql);
  const tables = await pg.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'native_replication' ORDER BY table_name`,
  );
  check(tables.rows.some((row) => row.table_name === 'invoices'), 'migration created invoices');
  check(tables.rows.some((row) => row.table_name === 'events'), 'migration created events');

  // Upgrade path: a database provisioned with the ORIGINAL base migration (before
  // the reader-policy hardening) must reach the same hardened state when only the
  // forward migration is applied — the already-applied base is never re-run.
  {
    const rlsState = async (db) => {
      const res = await db.query(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'native_replication'
           AND c.relname IN ('businesses','devices','stream_heads','acks')
         ORDER BY c.relname`,
      );
      return Object.fromEntries(res.rows.map((r) => [r.relname, r]));
    };
    const readerPolicies = async (db) =>
      (await db.query(
        `SELECT policyname FROM pg_policies
         WHERE schemaname = 'native_replication'
           AND policyname IN ('businesses_readers','devices_readers','stream_heads_readers','events_readers','acks_readers')`,
      )).rows.length;

    const upgraded = new PGlite();
    await applyReplicationMigration(upgraded, sql);
    const before = await rlsState(upgraded);
    check(before.businesses.relrowsecurity === false, 'pre-hardening base leaves businesses without RLS');
    check(before.devices.relrowsecurity === false, 'pre-hardening base leaves devices without RLS');
    check(before.stream_heads.relrowsecurity === false, 'pre-hardening base leaves stream_heads without RLS');
    check(before.acks.relforcerowsecurity === false, 'pre-hardening base does not force RLS on acks');
    check((await readerPolicies(upgraded)) === 0, 'pre-hardening base has no companion reader policies');

    // Apply ONLY the forward migration, as the migration runner would on upgrade.
    await applyReplicationMigration(upgraded, hardeningSql);
    const after = await rlsState(upgraded);
    for (const t of ['businesses', 'devices', 'stream_heads']) {
      check(after[t].relrowsecurity === true && after[t].relforcerowsecurity === true, `forward migration enables and forces RLS on ${t}`);
    }
    check(after.acks.relforcerowsecurity === true, 'forward migration forces RLS on acks');
    check((await readerPolicies(upgraded)) === 5, 'forward migration creates all five companion reader policies');

    // Idempotency: re-applying the forward migration must succeed (safe on fresh
    // installations that already ran the hardened base, and on retry).
    await applyReplicationMigration(upgraded, hardeningSql);
    check((await readerPolicies(upgraded)) === 5, 'forward migration is idempotent on re-application');

    // Legitimate publisher operations and tenant isolation on the upgraded database.
    const upPub = actor('publisher', { businessId: 'biz-upgrade-01', deviceId: 'device-upgrade-pub' });
    const upOwn = actor('owner', { businessId: 'biz-upgrade-01', deviceId: 'device-upgrade-own' });
    const upOther = actor('owner', { businessId: 'biz-upgrade-99', deviceId: 'device-upgrade-other' });
    await enrollPrivileged(upgraded, upPub);
    await enrollPrivileged(upgraded, upOwn);
    await enrollPrivileged(upgraded, upOther);
    const upAck = await ingestDurable(
      upgraded,
      upPub,
      buildEnvelope(upPub, invoiceRow(1, { id: 'bill-upgrade', tender: 'cash', customerId: null, lines: [] }), digest),
      digest,
      NOW,
    );
    check(!upAck.duplicate, 'upgraded database still accepts legitimate publisher writes');
    // Count rows belonging to biz-upgrade-01 that are visible while acting as the
    // given JWT business. The reader policy must expose them only to their owner.
    const visibleTargetRows = async (db, jwtBusiness, table) => {
      await db.exec('BEGIN');
      try {
        await setJwtClaimsLocal(db, { business_id: jwtBusiness, role: 'owner' });
        await db.exec('SET LOCAL ROLE sornio_owner');
        const res = await db.query(
          `SELECT COUNT(*)::int AS n FROM native_replication.${table} WHERE business_id = 'biz-upgrade-01'`,
        );
        return res.rows[0].n;
      } finally {
        await db.exec('ROLLBACK');
      }
    };
    for (const table of ['businesses', 'devices', 'stream_heads', 'events', 'acks']) {
      const own = await visibleTargetRows(upgraded, 'biz-upgrade-01', table);
      const other = await visibleTargetRows(upgraded, 'biz-upgrade-99', table);
      check(own >= 1, `upgraded owner reads own ${table} through the forward reader policy`);
      check(other === 0, `upgraded RLS isolates ${table} from another business`);
    }
    await upgraded.close();
  }

  await enrollPrivileged(pg, publisher);
  await setJwtClaimsLocal(pg, { business_id: 'biz-kirana-01', role: 'owner' });
  await pg.query(
    `INSERT INTO native_replication.invoices (
       business_id, invoice_id, billing_operation_id, occurred_at, counterparty, tender,
       total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status
     ) VALUES ($1,'inv-posted','bill-posted',$2,'Walk-in','cash',100000,100000,0,0,'posted')`,
    ['biz-kirana-01', ISO],
  );
  let postedOk = false;
  try {
    await pg.query(
      `INSERT INTO native_replication.invoices (
         business_id, invoice_id, billing_operation_id, occurred_at, counterparty, tender,
         total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status
       ) VALUES ($1,'inv-bad','bill-bad',$2,'Walk-in','retail',100000,60000,0,0,'posted')`,
      ['biz-kirana-01', ISO],
    );
  } catch {
    postedOk = true;
  }
  check(postedOk, 'posted invoice must have cash+digital+credit = total');

  // Exercise the same cash/customer case through the durable database path,
  // including its acknowledgement, exact retry and restart hydration.
  const sharedDurablePub = actor('publisher', { businessId: 'biz-shared-operation', deviceId: 'device-shared-operation' });
  await enrollPrivileged(pg, sharedDurablePub);
  const sharedDurableBilling = invoiceRow(1, { id: sharedId, tender: 'retail', customerId: null, lines: [] });
  const sharedDurableBillAck = await ingestDurable(pg, sharedDurablePub, buildEnvelope(sharedDurablePub, sharedDurableBilling, digest), digest, NOW);
  const sharedDurableRetailAck = await ingestDurable(pg, sharedDurablePub, buildEnvelope(sharedDurablePub, sharedRetail, digest), digest, NOW);
  check(!sharedDurableBillAck.duplicate && !sharedDurableRetailAck.duplicate && sharedDurableBillAck.cursor !== sharedDurableRetailAck.cursor, 'durable billing and retail sharing one id have distinct acks');
  const sharedDurableStore = await hydrateFromPostgres(pg, sharedDurablePub.businessId);
  check(sharedDurableStore.byOperation.size === 2, 'restart hydration retains both stream-scoped operations');
  check(sharedDurableStore.invoices.get(`${sharedDurablePub.businessId}|${sharedId}`)?.cashPaise === 100000n, 'durable same-id retail completes billing allocation');
  const cashDurablePub = actor('publisher', { businessId: 'biz-cash-customer', deviceId: 'device-cash-customer' });
  await enrollPrivileged(pg, cashDurablePub);
  await ingestDurable(pg, cashDurablePub, buildEnvelope(cashDurablePub, customerRow(1), digest), digest, NOW);
  const cashDurableRow = invoiceRow(1, { id: 'bill-cash-customer-durable', tender: 'cash', customerId: 'cust-ravi', lines: [] });
  const cashDurableEnvelope = buildEnvelope(cashDurablePub, cashDurableRow, digest);
  const cashDurableAck = await ingestDurable(pg, cashDurablePub, cashDurableEnvelope, digest, NOW);
  const cashDurableRetry = await ingestDurable(pg, cashDurablePub, cashDurableEnvelope, digest, NOW);
  check(!cashDurableAck.duplicate && cashDurableRetry.duplicate && cashDurableAck.cursor === cashDurableRetry.cursor, 'durable customer cash exact retry preserves acknowledgement');
  for (const changed of [
    { streamSequence: '9' },
    { eventType: 'another.event' },
    { occurredAtIso: '2026-11-03T10:01:00.000Z' },
  ]) {
    await assert.rejects(
      ingestDurable(pg, cashDurablePub, { ...cashDurableEnvelope, ...changed }, digest, NOW),
      (error) => error instanceof ReplicationError && error.code === 'CONFLICT',
    );
    check(true, 'durable retry rejects altered envelope metadata');
  }

  const sameInstant = await ingestDurable(
    pg, cashDurablePub, { ...cashDurableEnvelope, occurredAtIso: '2026-11-03T10:00:00Z' }, digest, NOW,
  );
  check(sameInstant.duplicate && sameInstant.cursor === cashDurableAck.cursor, 'equivalent UTC time precision preserves the exact retry');
  const cashDurableRestart = await hydrateFromPostgres(pg, cashDurablePub.businessId);
  const cashDurableInvoice = cashDurableRestart.invoices.get(`${cashDurablePub.businessId}|bill-cash-customer-durable`);
  check(cashDurableInvoice?.customerId === 'cust-ravi' && cashDurableInvoice.cashPaise === 100000n && cashDurableInvoice.customerCreditPaise === 0n, 'durable customer cash survives restart without credit');
  check(cashDurableRestart.customers.get(`${cashDurablePub.businessId}|cust-ravi`)?.outstandingPaise === 0n, 'durable customer cash leaves debt unchanged');
  const cashDurableOwner = actor('owner', { businessId: cashDurablePub.businessId, deviceId: 'device-cash-customer-owner' });
  await enrollPrivileged(pg, cashDurableOwner);
  await pg.query('UPDATE native_replication.devices SET restore_generation = $2 WHERE device_id = $1', [cashDurablePub.deviceId, 'gen-2']);
  const rotatedCashPub = { ...cashDurablePub, restoreGeneration: 'gen-2' };
  await assert.rejects(
    ingestDurable(pg, rotatedCashPub, buildEnvelope(rotatedCashPub, cashDurableRow, digest), digest, NOW),
    (error) => error instanceof ReplicationError && error.code === 'STALE_GENERATION',
  );
  await assert.rejects(
    snapshotFromPostgres(pg, cashDurableOwner, ISO, NOW, buildCompanionSnapshot),
    (error) => error instanceof ReplicationError && error.code === 'STALE_GENERATION',
  );
  await pg.query('UPDATE native_replication.devices SET restore_generation = $2 WHERE device_id = $1', [cashDurableOwner.deviceId, 'gen-2']);
  await assert.rejects(
    snapshotFromPostgres(pg, { ...cashDurableOwner, restoreGeneration: 'gen-2' }, ISO, NOW, buildCompanionSnapshot),
    (error) => error instanceof ReplicationError && error.code === 'STALE_GENERATION',
  );
  check(true, 'renewed reader cannot read unreconciled old-generation projections');
  const restoredCashCursor = await pg.query('SELECT cursor, restore_generation FROM native_replication.projection_cursor WHERE business_id = $1', [cashDurablePub.businessId]);
  check(restoredCashCursor.rows[0].cursor === cashDurableAck.cursor && restoredCashCursor.rows[0].restore_generation === 'gen-1', 'durable restore rejection preserves previous cursor and generation');


  await pg.query(
    `INSERT INTO native_replication.invoices (
       business_id, invoice_id, billing_operation_id, occurred_at, counterparty, tender,
       total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status
     ) VALUES ($1,'inv-pend','bill-pend',$2,'Walk-in','retail',100000,0,0,0,'pending')`,
    ['biz-kirana-01', ISO],
  );
  const pending = await pg.query(`SELECT COUNT(*)::int AS n FROM native_replication.invoices WHERE allocation_status = 'pending'`);
  check(pending.rows[0].n >= 1, 'pending incomplete invoices are allowed');

  await pg.exec('BEGIN');
  await pg.query(
    `INSERT INTO native_replication.events (
       business_id, device_id, restore_generation, stream, stream_sequence, operation_id,
       event_type, payload, payload_sha256, occurred_at
     ) VALUES ($1,$2,'gen-1','billing',1,'op-tx','invoice.posted','{}','${'ab'.repeat(32)}',$3::timestamptz)`,
    ['biz-kirana-01', publisher.deviceId, ISO],
  );
  await pg.exec('ROLLBACK');
  const rolled = await pg.query(`SELECT COUNT(*)::int AS n FROM native_replication.events WHERE operation_id = 'op-tx'`);
  check(rolled.rows[0].n === 0, 'rolled-back ingest leaves no event');

  await pg.query(
    `INSERT INTO native_replication.customers (business_id, customer_id, name, outstanding_paise)
     VALUES ('biz-kirana-01','cust-ravi','Ravi Singh',40000)`,
  );
  await pg.exec('CREATE ROLE sornio_cashier_login LOGIN IN ROLE sornio_cashier');
  await pg.exec('CREATE ROLE sornio_owner_login LOGIN IN ROLE sornio_owner');
  await pg.exec('BEGIN');
  await setJwtClaimsLocal(pg, { business_id: 'biz-kirana-01', role: 'cashier' });
  await pg.exec('SET ROLE sornio_cashier_login');
  let cashierBlocked = false;
  try {
    await pg.query('SELECT * FROM native_replication.customers');
  } catch {
    cashierBlocked = true;
  }
  try {
    await pg.exec('ROLLBACK');
  } catch {
    // aborted
  }
  check(cashierBlocked, 'cashier database role cannot read customer ledger');

  await pg.exec('BEGIN');
  await setJwtClaimsLocal(pg, { business_id: 'biz-salon-99', role: 'owner' });
  await pg.exec('SET ROLE sornio_owner_login');
  const isolated = await pg.query(`SELECT COUNT(*)::int AS n FROM native_replication.invoices WHERE allocation_status = 'posted'`);
  await pg.exec('RESET ROLE');
  await pg.exec('COMMIT');
  check(isolated.rows[0].n === 0, 'owner of another business sees zero posted invoices under RLS');

  const durablePub = actor('publisher', { businessId: 'biz-durable-01', deviceId: 'device-publisher-dur' });
  const durableOwn = actor('owner', { businessId: 'biz-durable-01', deviceId: 'device-owner-dur' });
  const durableCash = actor('cashier', { businessId: 'biz-durable-01', deviceId: 'device-cashier-dur' });
  await enrollPrivileged(pg, durablePub);
  await enrollPrivileged(pg, durableOwn);
  await enrollPrivileged(pg, durableCash);
  await enrollPrivileged(pg, { ...durableOwn, role: 'publisher' });
  const roleHeld = await pg.query(`SELECT role FROM native_replication.devices WHERE device_id = $1`, [durableOwn.deviceId]);
  check(roleHeld.rows[0].role === 'owner', 'privileged enroll does not let a device change its own role');
  await revokePrivileged(pg, durablePub.deviceId);
  let unrevoke = false;
  try {
    await enrollPrivileged(pg, { ...durablePub, revoked: false });
  } catch (error) {
    unrevoke = error instanceof ReplicationError && error.code === 'REVOKED';
  }
  check(unrevoke, 'a revoked publisher cannot re-enroll or un-revoke itself');
  await pg.query(`UPDATE native_replication.devices SET revoked = FALSE WHERE device_id = $1`, [durablePub.deviceId]);

  await ingestDurable(pg, durablePub, buildEnvelope(durablePub, productRow(1), digest), digest, NOW);
  await ingestDurable(pg, durablePub, buildEnvelope(durablePub, customerRow(1), digest), digest, NOW);
  await ingestDurable(
    pg,
    durablePub,
    buildEnvelope(durablePub, invoiceRow(1, { id: 'bill-durable', tender: 'cash', customerId: null, customerName: 'Walk-in' }), digest),
    digest,
    NOW,
  );
  const stock = await pg.query(`SELECT quantity_milli::text AS qty FROM native_replication.inventory WHERE business_id = $1`, [
    durablePub.businessId,
  ]);
  check(stock.rows[0] && stock.rows[0].qty === '4000', 'inventory projection is written in the ingest transaction');
  const customersSql = await pg.query(`SELECT name FROM native_replication.customers WHERE business_id = $1`, [durablePub.businessId]);
  check(customersSql.rows.some((row) => row.name === 'Ravi Singh'), 'customer projection is written in the ingest transaction');
  const acked = await pg.query(
    `SELECT cursor FROM native_replication.acks WHERE business_id = $1 AND operation_id = $2`,
    [durablePub.businessId, 'bill-durable'],
  );
  check(acked.rows[0] && acked.rows[0].cursor, 'ack is written only with the committed projection');

  let gapAcked = true;
  try {
    await ingestDurable(
      pg,
      durablePub,
      buildEnvelope(durablePub, invoiceRow(3, { id: 'bill-gap-durable', tender: 'cash', customerId: null, lines: [] }), digest),
      digest,
      NOW,
    );
    gapAcked = true;
  } catch (error) {
    gapAcked = false;
    check(error instanceof ReplicationError && error.code === 'GAP', 'gapped durable ingest is rejected');
  }
  const gapRow = await pg.query(`SELECT COUNT(*)::int AS n FROM native_replication.acks WHERE operation_id = 'bill-gap-durable'`);
  check(!gapAcked && gapRow.rows[0].n === 0, 'rejected ingest does not write an ack');

  const restarted = await hydrateFromPostgres(pg, durablePub.businessId);
  const restartedSnap = parseCompanionSnapshot(buildCompanionSnapshot(restarted, durableOwn, ISO, NOW));
  check(restartedSnap.overview.todaySales.cashPaise === '100000', 'projections survive a process restart from PostgreSQL');
  check(restartedSnap.inventory.some((item) => item.id === 'atta-001'), 'inventory survives restart');
  check(restartedSnap.projectionComplete === true, 'restarted projection is complete');

  // Exercise a privileged connection deliberately: the reader projection must
  // not fetch restricted data even when database grants would allow it.
  const cashierSql = [];
  const observedDb = {
    query: async (sql, params) => { cashierSql.push(sql); return pg.query(sql, params); },
    exec: async (sql) => pg.exec(sql),
  };
  let restrictedStore;
  const cashierSnapshot = await snapshotFromPostgres(observedDb, durableCash, ISO, NOW, (store, principal, iso, now) => {
    restrictedStore = store;
    return buildCompanionSnapshot(store, principal, iso, now);
  });
  check(restrictedStore.customerDataRestricted === true, 'cashier projection is marked restricted');
  check(restrictedStore.clone().customerDataRestricted === true, 'cloning cannot discard restricted projection marker');
  check(restrictedStore.customers.size === 0, 'cashier hydration omits restricted customer ledger');
  check(restrictedStore.events.length === 0 && restrictedStore.statements.size === 0, 'cashier hydration omits raw events and statements');
  check(!cashierSql.some((q) => /native_replication\.(events|customers|customer_statements|pending_retail)/i.test(q)), 'cashier does not query restricted customer, event, or pending retail tables');
  check(!JSON.stringify(cashierSnapshot).includes('9876543210'), 'cashier snapshot never contains seeded phone');
  check(restarted.customers.get(`${durablePub.businessId}|cust-ravi`)?.phone === '9876543210', 'full publisher hydration retains customer phone');

  // Also execute snapshotFromPostgres under actual restricted PostgreSQL roles
  // (not only a privileged connection) and confirm 42501 denials remain intact.
  const durableMgr = actor('manager', { businessId: durablePub.businessId, deviceId: 'device-manager-dur' });
  const durableAud = actor('auditor', { businessId: durablePub.businessId, deviceId: 'device-auditor-dur' });
  await enrollPrivileged(pg, durableMgr);
  await enrollPrivileged(pg, durableAud);
  for (const [rolePrincipal, pgRole] of [
    [durableCash, 'sornio_cashier'],
    [durableMgr, 'sornio_manager'],
    [durableOwn, 'sornio_owner'],
    [durableAud, 'sornio_auditor'],
  ]) {
    await pg.exec('BEGIN');
    try {
      await setJwtClaimsLocal(pg, { business_id: durablePub.businessId, role: rolePrincipal.role });
      await pg.exec(`SET LOCAL ROLE ${pgRole}`);
      const snap = parseCompanionSnapshot(
        await snapshotFromPostgres(pg, rolePrincipal, ISO, NOW, buildCompanionSnapshot),
      );
      check(snap.businessId === durablePub.businessId, `${pgRole} reads snapshotFromPostgres under real DB role`);
      if (pgRole === 'sornio_cashier') {
        check(snap.customers.length === 0 && !JSON.stringify(snap).includes('9876543210'), 'real sornio_cashier snapshot excludes customers and phone');
      } else {
        check(snap.customers.some((c) => c.phone === '9876543210'), `real ${pgRole} snapshot includes customer phone`);
      }
    } finally {
      await pg.exec('ROLLBACK');
    }
  }
  for (const [label, sql] of [
    ['customers *', 'SELECT * FROM native_replication.customers'],
    ['customers.customer_id', 'SELECT customer_id FROM native_replication.customers'],
    ['customers.phone', 'SELECT phone FROM native_replication.customers'],
    ['customer_statements', 'SELECT * FROM native_replication.customer_statements'],
    ['events.payload', 'SELECT payload FROM native_replication.events'],
    ['acks', 'SELECT * FROM native_replication.acks'],
    ['pending_retail', 'SELECT * FROM native_replication.pending_retail'],
  ]) {
    await pg.exec('BEGIN');
    let denied = false;
    try {
      await setJwtClaimsLocal(pg, { business_id: durablePub.businessId, role: 'cashier' });
      await pg.exec('SET LOCAL ROLE sornio_cashier');
      try {
        await pg.query(sql);
      } catch (err) {
        denied = err && typeof err === 'object' && err.code === '42501';
      }
    } finally {
      await pg.exec('ROLLBACK');
    }
    check(denied, `real sornio_cashier gets 42501 on ${label}`);
  }

  const tlsDir = mkdtempSync(join(tmpdir(), 'sornio-tls-'));
  const keyPath = join(tlsDir, 'key.pem');
  const certPath = join(tlsDir, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-days',
      '1',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  );
  const secret = randomBytes(32).toString('hex');
  const token = issueStagingToken(secret, durablePub);
  check(verifyStagingToken(secret)(token).deviceId === durablePub.deviceId, 'staging issuer verifies its own token');
  const server = await listenStagingIngest({
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
    ingest: (principal, body) => ingestDurable(pg, principal, body, digest, NOW),
    verify: verifyStagingToken(secret),
    nowMs: () => NOW,
  });
  try {
    const httpsAck = await postStagingIngest({
      hostname: '127.0.0.1',
      port: server.port,
      ca: readFileSync(certPath),
      token,
      body: buildEnvelope(
        durablePub,
        invoiceRow(2, { id: 'bill-https', tender: 'cash', customerId: null, customerName: 'Walk-in', lines: [] }),
        digest,
      ),
    });
    check(httpsAck.duplicate === false, 'HTTPS ingest commits over TLS');
    const httpsInvoice = await pg.query(
      `SELECT allocation_status FROM native_replication.invoices WHERE invoice_id = 'bill-https'`,
    );
    check(httpsInvoice.rows[0] && httpsInvoice.rows[0].allocation_status === 'posted', 'HTTPS ingest persisted the invoice');
    let stolen = false;
    try {
      await postStagingIngest({
        hostname: '127.0.0.1',
        port: server.port,
        ca: readFileSync(certPath),
        token: issueStagingToken(secret, durableOwn),
        body: buildEnvelope(
          durablePub,
          invoiceRow(3, { id: 'bill-stolen', tender: 'cash', customerId: null, lines: [] }),
          digest,
        ),
      });
    } catch (error) {
      stolen = error instanceof ReplicationError && error.code === 'FORBIDDEN';
    }
    check(stolen, 'owner token cannot ingest on the HTTPS publisher path');
  } finally {
    await server.close();
    rmSync(tlsDir, { recursive: true, force: true });
  }

  const docs = readFileSync(join(root, 'docs/mobile/PHASE-2-DESKTOP-CLOUD-REPLICATION.md'), 'utf8');
  check(docs.includes('#143') || docs.includes('PR #143'), 'Phase 1 PR dependency is documented');

  console.log(`verify-replication: ${checks} checks passed`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
