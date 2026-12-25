import test from 'node:test';
import assert from 'node:assert/strict';
import { createNeonReadGateway, selectMembership, matchBoundSession, NeonGatewayUnavailable, NeonMutationRejected } from './server-gateway.mjs';

const UID = '10000000-0000-4000-8000-000000000001';
const PID = '20000000-0000-4000-8000-000000000001';
const SID = '30000000-0000-4000-8000-000000000001';
const A = '40000000-0000-4000-8000-000000000001';
const B = '40000000-0000-4000-8000-000000000002';
const NOW = 1_900_000_000_000;
const TOKEN = 'synthetic-only-opaque-session-token-abc';
const provider = () => ({ data: { user: { id: UID }, session: { id: SID, userId: UID, token: TOKEN, expiresAt: new Date(NOW + 60_000) } }, error: null });
const row = result => ({ rows: [{ least_privilege: true, result }] });
const context = () => ({ userId: PID, sessionId: SID, expiresAt: NOW / 1000 + 60, memberships: [{ businessId: A, role: 'staff' }] });
const make = (getSession = async () => provider(), query = async () => row(null)) =>
    createNeonReadGateway({ getSession, query, now: () => NOW });

test('valid session context maps stable legacy principal and staff role without exposing token', async () => {
  const g = make(undefined, async (sql, params) => {
    assert.match(sql, /session_context\(\$1::text,\$2::uuid\)/);
    assert.equal(sql.includes(TOKEN), false);
    assert.deepEqual(params, [TOKEN, UID]);
    return row(context());
  });
  const x = await g.sessionContext();
  assert.equal(x.provider, 'neon'); assert.equal(x.userId, PID);
  assert.deepEqual(x.memberships, [{ businessId: A, role: 'cashier' }]);
  assert.equal(JSON.stringify(x).includes(TOKEN), false);
});
test('no session does not query database', async () => {
  const g = make(async () => ({ data: null, error: null }), async () => assert.fail('unexpected query'));
  assert.equal(await g.sessionContext(), null); assert.equal(await g.enrollmentStatus(), 'denied');
});
test('expired provider session does not query database', async () => {
  const p = provider(); p.data.session.expiresAt = new Date(NOW);
  const g = make(async () => p, async () => assert.fail('unexpected query'));
  assert.equal(await g.sessionContext(), null);
});
test('provider subject mismatch and missing opaque token fail closed', async () => {
  for (const change of [p => p.data.session.userId = B, p => delete p.data.session.token]) {
    const p = provider(); change(p);
    await assert.rejects(make(async () => p, async () => assert.fail('unexpected query')).sessionContext(), NeonGatewayUnavailable);
  }
});
test('provider error is sanitized, not mistaken for local mode', async () => {
  await assert.rejects(make(async () => { throw new Error(TOKEN); }).sessionContext(), e =>
    e instanceof NeonGatewayUnavailable && !JSON.stringify(e).includes(TOKEN) && !e.message.includes(TOKEN) && !e.cause);
});
test('database error is sanitized', async () => {
  await assert.rejects(make(undefined, async () => { throw new Error(TOKEN); }).sessionContext(), e =>
    e instanceof NeonGatewayUnavailable && !e.message.includes(TOKEN) && !e.cause);
});
test('administrative or wrong-privilege DB connection is rejected', async () => {
  await assert.rejects(make(undefined, async () => ({ rows: [{ least_privilege: false, result: context() }] })).sessionContext(), NeonGatewayUnavailable);
});
test('stale or revoked provider session can be refused by database', async () => {
  assert.equal(await make().sessionContext(), null);
});
test('unknown or duplicate memberships never become owners', async () => {
  for (const memberships of [[{ businessId: A, role: 'unknown' }], [{ businessId: A, role: 'staff' }, { businessId: A, role: 'owner' }]]) {
    await assert.rejects(make(undefined, async () => row({ ...context(), memberships })).sessionContext(), NeonGatewayUnavailable);
  }
});
test('session id mismatch cannot be used for step-up binding', async () => {
  await assert.rejects(make(undefined, async () => row({ ...context(), sessionId: B })).sessionContext(), NeonGatewayUnavailable);
});
test('multiple seats require explicit tenant selection, never strongest role default', () => {
  const c = { memberships: [{ businessId: A, role: 'cashier' }, { businessId: B, role: 'owner' }] };
  assert.equal(selectMembership(c), null); assert.equal(selectMembership(c, A).role, 'cashier');
  assert.equal(selectMembership(c, UID), null); assert.equal(selectMembership({ memberships: [c.memberships[0]] }).businessId, A);
});
const readClaims = { userId: PID, tenantId: A, role: 'owner', providerSessionId: SID };
test('all three read endpoints bind exact provider session, principal, tenant and role in a single SQL call', async () => {
  const calls = [];
  const g = make(undefined, async (sql, params) => {
    assert.match(sql, /read_bound/); calls.push(params.at(-1));
    assert.deepEqual(params.slice(0,6), [TOKEN,UID,A,SID,PID,'owner']); return row(null);
  });
  assert.equal(await g.readBusinessPlan(readClaims), null);
  assert.equal(await g.readOwnerProfile(readClaims), null);
  assert.equal(await g.readOperatingSnapshot(readClaims), null);
  assert.deepEqual(calls, ['plan','profile','snapshot']);
  for (const claims of [{...readClaims,tenantId:"bad' tenant"}, {...readClaims,providerSessionId:B}, {...readClaims,userId:undefined}, {...readClaims,role:'unknown'}])
    assert.equal(await g.readOperatingSnapshot(claims), null);
  assert.equal(calls.length,3);
});
test('mismatched result tenant denied', async () => {
  await assert.rejects(make(undefined, async () => row({ businessId: B, records: [] })).readOperatingSnapshot(readClaims), NeonGatewayUnavailable);
});
test('valid owner snapshot is returned, credentials not added', async () => {
  const expected = { businessId: A, generation: 7, records: [] };
  assert.deepEqual(await make(undefined, async () => row(expected)).readOperatingSnapshot(readClaims), expected);
});
test('team operations bind the exact owner and provider session, and never trust stale claims', async () => {
  const reads=[],writes=[];
  const gateway=createNeonReadGateway({getSession:async()=>provider(),now:()=>NOW,
    query:async(sql,params)=>{reads.push({sql,params});return row({businessId:A,members:[]});},
    writeQuery:async(sql,params)=>{writes.push({sql,params});return row({businessId:A,changed:true});}});
  assert.equal((await gateway.readTeam(readClaims)).businessId,A);
  assert.match(reads[0].sql,/read_team/);
  assert.deepEqual(reads[0].params,[TOKEN,UID,A,SID,PID,'owner']);
  assert.equal((await gateway.changeTeamMember(readClaims,'role',B,'staff',true)).changed,true);
  assert.match(writes[0].sql,/change_team_member/);
  assert.deepEqual(writes[0].params,[TOKEN,UID,A,SID,PID,'owner','role',B,'staff',true]);
  await assert.rejects(gateway.changeTeamMember({...readClaims,role:'manager'},'remove',B,null,true),NeonMutationRejected);
  await assert.rejects(gateway.changeTeamMember({...readClaims,providerSessionId:B},'remove',B,null,true),NeonMutationRejected);
  assert.equal(writes.length,1);
});

test('enrollment is read-only and unknown states fail closed', async () => {
  const g = make(undefined, async (sql) => { assert.match(sql, /enrollment_status/); assert.doesNotMatch(sql, /UPDATE|INSERT|DELETE/i); return row('ready_for_review'); });
  assert.equal(await g.enrollmentStatus(), 'ready_for_review');
  await assert.rejects(make(undefined, async () => row('owner')).enrollmentStatus(), NeonGatewayUnavailable);
});

test('synthetic SQL contract uses exact installed function bodies with only fixture table/schema substitution', async () => {
  const { readFile } = await import('node:fs/promises');
  const migration = await readFile(new URL('../../neon/migrations/0003_read_gateway.sql', import.meta.url), 'utf8');
  const fixture = await readFile(new URL('../../neon/tests/0003_fixture_contract.sql', import.meta.url), 'utf8');
  const substitutions = {
    'neon_auth.session':'pg_temp.r31_session', 'neon_auth."user"':'pg_temp.r31_user',
    'neon_auth.account':'pg_temp.r31_account', 'sornio_migration_private.identity_map':'pg_temp.r31_identity_map',
    'sornio_identity.principals':'pg_temp.r31_principals', 'public.business_members':'pg_temp.r31_members',
    'public.businesses':'pg_temp.r31_businesses', 'public.owner_profiles':'pg_temp.r31_profiles',
    'public.business_plan_records':'pg_temp.r31_plans', 'public.operating_records':'pg_temp.r31_records',
    'sornio_api.':'pg_temp.',
  };
  const functions = [...migration.matchAll(/^CREATE FUNCTION sornio_api\.[\s\S]*?\n\$\$;/gm)].map(m => m[0].slice(0,-1));
  assert.equal(functions.length, 7);
  for (let body of functions) {
    for (const [a,b] of Object.entries(substitutions)) body = body.replaceAll(a,b);
    assert.ok(fixture.includes(body), 'synthetic function drifted from migration');
  }
});

test('activation SQL fixture matches installed gated function body', async () => {
  const { readFile } = await import('node:fs/promises');
  const migration = await readFile(new URL('../../neon/migrations/0004_gated_re_enrollment.sql', import.meta.url), 'utf8');
  const fixture = await readFile(new URL('../../neon/tests/0004_fixture_contract.sql', import.meta.url), 'utf8');
  const substitutions = {
    'neon_auth.session':'pg_temp.r31e_session', 'neon_auth."user"':'pg_temp.r31e_user',
    'neon_auth.account':'pg_temp.r31e_account', 'sornio_migration_private.identity_map':'pg_temp.r31e_map',
    'sornio_identity.principals':'pg_temp.r31e_principal', 'sornio_migration_private.source_snapshot':'pg_temp.r31e_snapshot',
    'sornio_migration_private.enrollment_audit':'pg_temp.r31e_audit','sornio_api.':'pg_temp.',
  };
  const m = migration.match(/^CREATE FUNCTION sornio_api\.complete_re_enrollment[\s\S]*?\n\$\$;/m);
  assert.ok(m);
  let body = m[0].slice(0,-1);
  for (const [a,b] of Object.entries(substitutions)) body = body.replaceAll(a,b);
  assert.ok(fixture.includes(body), 'synthetic activation function drifted from migration');
});

test('a hosted app cookie binds exact provider session, principal, tenant and current role', () => {
  const live = { ...context(), memberships: [{ businessId: A, role: 'cashier' }] };
  const claims = { userId: PID, tenantId: A, role: 'cashier', providerSessionId: SID };
  assert.deepEqual(matchBoundSession(live, claims), { businessId: A, role: 'cashier' });
  for (const invalid of [
    { ...claims, providerSessionId: undefined },
    { ...claims, providerSessionId: UID },
    { ...claims, tenantId: B },
    { ...claims, role: 'owner' },
    { ...claims, userId: UID },
  ]) assert.equal(matchBoundSession(live, invalid), null);
  assert.equal(matchBoundSession(null, claims), null);
  assert.equal(matchBoundSession({ ...live, memberships: [] }, claims), null);
});

const ownerClaims = { userId: PID, tenantId: A, role: 'owner', providerSessionId: SID };
const ownerContext = () => ({ ...context(), memberships: [{ businessId: A, role: 'owner' }] });
test('writes bind opaque token and signed app claims and separate read/write connections', async () => {
  const writes = [];
  const g = createNeonReadGateway({ getSession: async () => provider(), now: () => NOW,
    query: async (sql, params) => { assert.match(sql, /session_context/); assert.deepEqual(params, [TOKEN, UID]); return row(ownerContext()); },
    writeQuery: async (sql, params) => { writes.push([sql, params]); return row({ businessId: A }); } });
  await g.writeOwnerProfile(ownerClaims, { owner_name: 'synthetic' }, false);
  await g.syncOperatingRecords(ownerClaims, 0, []);
  await g.changeBusinessPlan(ownerClaims, 'choose-plan', null, false);
  assert.equal(writes.length, 3);
  for (const [sql, params] of writes) { assert.deepEqual(params.slice(0,6), [TOKEN,UID,A,SID,PID,'owner']); assert.match(sql, /_bound\(/); assert.ok(!sql.includes(TOKEN)); }
  assert.deepEqual(writes[0][1].slice(6), ['{"owner_name":"synthetic"}',false]);
  assert.deepEqual(writes[1][1].slice(6), [0,'[]']);
  assert.deepEqual(writes[2][1].slice(6), ['choose-plan',null,false]);
});
test('write rejects stale app cookie, wrong tenant and revoked role before mutation', async () => {
  const g = createNeonReadGateway({ getSession: async () => provider(), now: () => NOW,
    query: async () => row(ownerContext()), writeQuery: async () => assert.fail('must not mutate') });
  for (const claims of [{...ownerClaims, providerSessionId:B},{...ownerClaims, tenantId:B},{...ownerClaims, role:'manager'},{...ownerClaims,userId:B}])
    await assert.rejects(g.writeOwnerProfile(claims, {}, true), error => error instanceof NeonMutationRejected && error.status===403);
});
test('write SQL rejection is redacted; missing write transport fails closed', async () => {
  const noWrite = make(undefined, async () => row(ownerContext()));
  await assert.rejects(noWrite.writeOwnerProfile(ownerClaims, {}, true), NeonGatewayUnavailable);
  const g = createNeonReadGateway({ getSession: async () => provider(), now: () => NOW,
    query: async () => row(ownerContext()), writeQuery: async () => { throw new NeonMutationRejected('P0428'); } });
  await assert.rejects(g.writeOwnerProfile(ownerClaims, {}, false), error => error.status===428 && !error.message.includes(TOKEN));
});
test('enrollment transition requires the same live provider session plus write transport', async () => {
  let calls=0;
  const g=createNeonReadGateway({ getSession: async () => provider(), now: () => NOW, query: async () => assert.fail('unexpected read'),
    writeQuery: async (sql,params) => { calls++; assert.match(sql,/complete_re_enrollment_bound/); assert.deepEqual(params,[TOKEN,UID,SID]); return row('active'); } });
  await assert.rejects(g.completeEnrollment(B), NeonMutationRejected);
  assert.equal(await g.completeEnrollment(SID),'active'); assert.equal(calls,1);
});

test('publisher issuance uses random opaque credentials and exact owner/session proof', async () => {
  const { nativeCredentialDigest } = await import('../../packages/replication-cloud/src/credential.ts');
  const writes=[];
  const ownerContext={...context(),memberships:[{businessId:A,role:'owner'}]};
  const g=createNeonReadGateway({getSession:async()=>provider(),now:()=>NOW,
    query:async()=>row(ownerContext),
    writeQuery:async(sql,params)=>{
      writes.push({sql,params});
      if(sql.includes('revoke_native_publisher')) return row({businessId:A,deviceId:params[5],changed:true});
      return row({businessId:A,nativeBusinessId:'native-fixture-01',deviceId:params[5],restoreGeneration:params[6],
        revision:params[8]+1,expiresAtMs:NOW+60_000,unexpected:'never forward'});
    }});
  const id='device-fixture-01',gen='generation-1';
  for (const [claims,step] of [[{...readClaims,role:'manager'},true],[{...readClaims,providerSessionId:B},true],[readClaims,false]]) {
    await assert.rejects(g.issueNativePublisher(claims,id,gen,0,step),NeonMutationRejected);
  }
  assert.equal(writes.length,0);
  const issued=await g.issueNativePublisher(readClaims,id,gen,0,true);
  assert.equal(issued.revision,1); assert.equal(issued.unexpected,undefined);
  assert.match(issued.token,/^nr1_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(writes[0].params,[TOKEN,UID,A,SID,PID,id,gen,nativeCredentialDigest(issued.token),0,true]);
  assert.equal(JSON.stringify(writes).includes(issued.token),false);
  const rotated=await g.issueNativePublisher(readClaims,id,gen,1,true);
  assert.notEqual(rotated.token,issued.token);
  assert.equal(rotated.revision,2);
  assert.deepEqual(await g.revokeNativePublisher(readClaims,id,true),{businessId:A,deviceId:id,changed:true});
  assert.deepEqual(writes[2].params,[TOKEN,UID,A,SID,PID,id,true]);
  assert.equal(nativeCredentialDigest('invalid'),null);
});

test('publisher gateway rejects foreign or malformed results, missing transport and leaks no token', async () => {
  const ownerContext={...context(),memberships:[{businessId:A,role:'owner'}]};
  for (const writeQuery of [undefined,async()=>{throw new Error(TOKEN)},async()=>row({businessId:B,deviceId:'device-fixture-01'})]) {
    const g=createNeonReadGateway({getSession:async()=>provider(),now:()=>NOW,query:async()=>row(ownerContext),writeQuery});
    await assert.rejects(g.issueNativePublisher(readClaims,'device-fixture-01','gen-1',0,true),
      e=>e instanceof NeonGatewayUnavailable && !e.message.includes(TOKEN) && !e.cause);
  }
});
