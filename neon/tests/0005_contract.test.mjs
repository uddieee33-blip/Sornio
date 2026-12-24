import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

import { setupNeonFixture, asFixtureRole, ids, neon, A, B, pendingLegacy, pendingNeon, pendingSid, token } from './fixture.mjs';
const profile = { owner_name:'Fixture Owner',owner_phone:'+91 98123 45678',owner_email:'',gstin:'',business_name:'Fixture Shop',
  description:'',template_id:'retail',currency:'INR',timezone:'Asia/Kolkata',upi_id:null,bank:{},setup_complete:false,updated_at:'2026-12-24T00:00:00Z' };
test('exact staged mutation functions on local PostgreSQL engine, including forced RLS and role gates', async () => {
  const db = new PGlite();
  try {
    await setupNeonFixture(db);
    const credentialChecks = readFileSync(new URL('./0009_live_negative.sql', import.meta.url), 'utf8');
    for (const { rows } of await db.exec(credentialChecks)) {
      assert.equal(rows.length, 1);
      for (const [check, result] of Object.entries(rows[0])) assert.equal(result, true, check);
    }
    const as=(role,statement,args=[])=>asFixtureRole(db,role,statement,args);
    // Qualification with a synthetic pending mapping and a real SQL transaction.
    // This is not a live provider session or a real user email.
    await db.query('INSERT INTO neon_auth."user" VALUES($1,$2,true,false)',[pendingNeon,'pending@example.invalid']);
    await db.query('INSERT INTO neon_auth.session VALUES($1,$2,$3,now()+interval \'1 hour\',NULL)',[pendingSid,pendingNeon,token('pending')]);
    await db.query('INSERT INTO neon_auth.account VALUES($1,\'credential\',\'synthetic-no-real-password\')',[pendingNeon]);
    const complete=(sid)=>as('sornio_neon_enrollment_owner','SELECT sornio_api.complete_re_enrollment_bound($1,$2,$3) AS result',[token('pending'),pendingNeon,sid]);
    assert.equal(await complete(B),'denied');
    assert.equal((await db.query('SELECT re_enrollment_state FROM sornio_identity.principals WHERE id=$1',[pendingLegacy])).rows[0].re_enrollment_state,'pending');
    assert.equal(await complete(pendingSid),'active');
    assert.equal(await complete(pendingSid),'active');
    assert.equal((await db.query('SELECT re_enrollment_state FROM sornio_identity.principals WHERE id=$1',[pendingLegacy])).rows[0].re_enrollment_state,'active');
    assert.equal((await db.query('SELECT count(*)::int n FROM sornio_migration_private.enrollment_audit WHERE legacy_user_id=$1 AND provider_session_id=$2',[pendingLegacy,pendingSid])).rows[0].n,1);
    const sessionIds=Object.fromEntries((await db.query('SELECT id,"userId" FROM neon_auth.session')).rows.map(row=>[row.userId,row.id]));
    const sessionArgs=(k,b,role=k==='other'?'owner':k==='staff'?'cashier':k)=>[token(k),neon[k],b,sessionIds[neon[k]],ids[k],role];
    const mutation=(statement,args)=>as('sornio_neon_mutation_owner',statement,args);
    const boundProfile=(args,p,step=false)=>mutation('SELECT sornio_api.write_owner_profile_bound($1,$2,$3,$4,$5,$6,$7,$8) AS result',[...args,JSON.stringify(p),step]);
    const profileCall=(k,b,p,step=false)=>boundProfile(sessionArgs(k,b),p,step);
    const boundSync=(args,g,changes)=>mutation('SELECT sornio_api.sync_operating_records_bound($1,$2,$3,$4,$5,$6,$7,$8) AS result',[...args,g,JSON.stringify(changes)]);
    const sync=(k,b,g,changes)=>boundSync(sessionArgs(k,b),g,changes);
    const boundPlan=(args,action,hash=null,step=false)=>mutation('SELECT sornio_api.change_business_plan_bound($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result',[...args,action,hash,step]);
    const plan=(k,b,action,hash=null,step=false)=>boundPlan(sessionArgs(k,b),action,hash,step);
    const denied=(promise,code)=>assert.rejects(promise,e=>e.code===code);
    await denied(as('sornio_neon_server','SELECT sornio_api.write_owner_profile($1,$2,$3,$4,$5) AS result',[token('owner'),neon.owner,A,JSON.stringify(profile),false]),'42501');
    await denied(as('sornio_neon_server','SELECT * FROM public.owner_profiles'),'42501');
    await denied(as('sornio_neon_server','SELECT sornio_api.write_owner_profile_bound($1,$2,$3,$4,$5,$6,$7,$8) AS result',[...sessionArgs('owner',A),JSON.stringify(profile),true]),'42501');
    await denied(as('sornio_neon_server','SELECT sornio_api.complete_re_enrollment_bound($1,$2,$3) AS result',[token('owner'),neon.owner,sessionIds[neon.owner]]),'42501');
    const enroll=(sid)=>as('sornio_neon_enrollment_owner','SELECT sornio_api.complete_re_enrollment_bound($1,$2,$3) AS result',[token('owner'),neon.owner,sid]);
    assert.equal(await enroll(sessionIds[neon.manager]),'denied');
    const correct=sessionArgs('owner',A);
    const invalids=[{index:2,value:B},{index:3,value:sessionIds[neon.manager]},{index:4,value:ids.manager},{index:5,value:'manager'},{index:5,value:null}];
    for (const {index,value} of invalids) {
      const args=[...correct]; args[index]=value;
      await denied(boundProfile(args,profile,true),'42501');
      await denied(boundSync(args,0,[]),'42501');
      await denied(boundPlan(args,'start-trial'),'42501');
    }
    assert.equal((await db.query('SELECT count(*)::int n FROM public.audit_logs')).rows[0].n,0);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.owner_profiles')).rows[0].n,0);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.business_plan_records')).rows[0].n,0);

    await denied(profileCall('other',A,profile),'42501');
    await denied(profileCall('staff',A,profile),'42501');
    const saved=await profileCall('owner',A,profile);
    assert.equal(saved.businessId,A); assert.equal(saved.profile.setup_complete,true);
    assert.equal(saved.profile.user_id,ids.owner);
    assert.equal(saved.profile.owner_phone,profile.owner_phone);
    await denied(profileCall('owner',A,{...profile,bank:{upiId:'different@bank'}},true),'22023');
    await denied(profileCall('manager',A,{...profile,upi_id:'fixture@bank'}),'P0428');
    assert.equal((await profileCall('manager',A,{...profile,upi_id:'fixture@bank'},true)).profile.upi_id,'fixture@bank');
    assert.equal((await profileCall('manager',A,{...profile,upi_id:'fixture@bank'},false)).profile.user_id,ids.owner);
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action LIKE 'profile.%'")).rows[0].n,2);
    assert.equal((await db.query('SELECT name FROM public.businesses WHERE id=$1',[B])).rows[0].name,'B');
    // Exact same-statement binding protects reads even if the SDK session changed.
    const sessionId=(await db.query('SELECT id FROM neon_auth.session WHERE "userId"=$1',[neon.owner])).rows[0].id;
    const staffSid=(await db.query('SELECT id FROM neon_auth.session WHERE "userId"=$1',[neon.staff])).rows[0].id;
    const bound=[token('owner'),neon.owner,A,sessionId,ids.owner,'owner'];
    const readBound=(args,kind)=>as('sornio_neon_server','SELECT sornio_api.read_bound($1,$2,$3,$4,$5,$6,$7) AS result',[...args,kind]);
    assert.equal((await readBound(bound,'profile')).businessId,A);
    for(const invalid of [[...bound.slice(0,2),B,...bound.slice(3)], [...bound.slice(0,3),staffSid,...bound.slice(4)], [...bound.slice(0,4),ids.staff,'owner'], [...bound.slice(0,5),'manager']])
      assert.equal(await readBound(invalid,'profile'),null);
    assert.equal(await readBound([token('staff'),neon.staff,A,staffSid,ids.staff,'cashier'],'profile'),null);
    assert.equal((await readBound([token('staff'),neon.staff,A,staffSid,ids.staff,'cashier'],'plan')).businessId,A);
    const team=(args)=>as('sornio_neon_team_owner','SELECT sornio_api.read_team($1,$2,$3,$4,$5,$6) AS result',args);
    const change=(args,action,target,nextRole,proof)=>as('sornio_neon_team_owner','SELECT sornio_api.change_team_member($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',[...args,action,target,nextRole,proof]);
    await denied(as('sornio_neon_server','SELECT sornio_api.read_team($1,$2,$3,$4,$5,$6) AS result',bound),'42501');
    assert.equal((await team(bound)).members.length,3);
    assert.equal(await team([token('staff'),neon.staff,A,staffSid,ids.staff,'cashier']),null);
    await denied(change(bound,'role',ids.staff,'manager',false),'P0428');
    await denied(change(bound,'role',ids.staff,'owner',true),'22023');
    await denied(change(bound,'remove',ids.owner,null,true),'42501');
    await denied(change(bound,'remove',ids.other,null,true),'42501');
    assert.equal((await change(bound,'role',ids.staff,'viewer',true)).changed,true);
    assert.equal((await change(bound,'role',ids.staff,'viewer',true)).changed,false);
    assert.equal(await readBound([token('staff'),neon.staff,A,staffSid,ids.staff,'cashier'],'plan'),null);
    assert.equal((await readBound([token('staff'),neon.staff,A,staffSid,ids.staff,'auditor'],'plan')).businessId,A);
    assert.equal((await change(bound,'role',ids.staff,'staff',true)).changed,true);
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action='team.role_changed'")).rows[0].n,2);
    // A context obtained before demotion cannot authorize a later database mutation.
    const staleManager=sessionArgs('manager',A);
    assert.equal((await change(bound,'role',ids.manager,'viewer',true)).changed,true);
    await denied(boundProfile(staleManager,profile,true),'42501');
    await denied(boundSync(staleManager,0,[]),'42501');
    await denied(boundPlan(staleManager,'start-trial'),'42501');
    assert.equal((await change(bound,'role',ids.manager,'manager',true)).changed,true);

    assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sornio_neon_runtime' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls")).rows[0].n,1);
    assert.equal((await db.query("SELECT pg_has_role('sornio_neon_runtime','sornio_neon_server','MEMBER') AND NOT pg_has_role('sornio_neon_runtime','sornio_neon_server','USAGE') AS ok")).rows[0].ok,true);
    const product={kind:'products',id:'fixture-product',revision:0,data:{id:'fixture-product',name:'Product'}};
    const opening={kind:'stockMovements',id:'opening',revision:0,data:{id:'opening',productId:product.id,delta:3,reason:'opening'}};
    assert.equal((await sync('owner',A,0,[product,opening])).records.length,2);
    assert.equal((await sync('owner',A,0,[product,opening])).records.length,2);
    const movement=(id,delta)=>({kind:'stockMovements',id,revision:0,data:{id,productId:product.id,delta,reason:'sale'}});
    await denied(sync('owner',A,0,[movement('sale-too-many',-4)]),'40001');
    // Simulate the server receiving a partial local batch containing a later conflict.
    // A failed batch must leave neither the earlier append nor an audit behind.
    await denied(sync('owner',A,0,[movement('rollback-before-conflict',-1),movement('sale-still-too-many',-4)]),'40001');
    assert.equal((await db.query("SELECT count(*)::int n FROM public.operating_records WHERE record_id IN ('rollback-before-conflict','sale-still-too-many')")).rows[0].n,0);

    assert.equal((await sync('owner',A,0,[movement('sale',-2)])).records.length,3);
    // Lost response / reconnect: identical stale-revision retry must not duplicate stock or audit.
    assert.equal((await sync('owner',A,0,[movement('sale',-2)])).records.length,3);
    assert.equal((await db.query("SELECT count(*)::int n FROM public.operating_records WHERE kind='stockMovements' AND record_id='sale'")).rows[0].n,1);

    await denied(sync('owner',A,0,[movement('sale',-1)]),'40001');
    await denied(sync('owner',A,1,[product]),'40001');
    await denied(sync('staff',A,0,[product]),'42501');
    await denied(sync('other',A,0,[product]),'42501');
    await denied(sync('owner',A,0,[{...product,id:'cross',data:{id:'cross',businessId:B}}]),'42501');
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action='records.synced'")).rows[0].n,2);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.operating_records WHERE business_id=$1',[B])).rows[0].n,0);
    assert.equal((await plan('owner',A,'start-trial')).record.planId,'trial');
    await denied(plan('owner',A,'start-trial'),'23505');
    await denied(plan('staff',A,'choose-plan'),'42501');
    const hash='a'.repeat(64);
    await db.query("INSERT INTO public.plan_activation_keys(code_hash,business_id,plan_id,months,payment_reference,expires_at) VALUES($1,$2,'growth',3,'fixture-payment',now()+interval '1 day')",[hash,A]);
    await denied(plan('owner',A,'activate',hash),'P0428');
    await denied(plan('other',B,'activate',hash,true),'22023');
    assert.equal((await plan('owner',A,'activate',hash,true)).record.planId,'growth');
    assert.equal((await plan('owner',A,'activate',hash,true)).record.planId,'growth');
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action='plan.activate'")).rows[0].n,1);
    assert.equal((await change(bound,'remove',ids.staff,null,true)).changed,true);
    assert.equal((await team(bound)).members.length,2);
    assert.equal(await readBound([token('staff'),neon.staff,A,staffSid,ids.staff,'cashier'],'plan'),null);
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE action='team.removed'")).rows[0].n,1);
    assert.equal((await db.query('SELECT count(*)::int n FROM public.business_members WHERE business_id=$1',[B])).rows[0].n,1);
    // Native publisher credential lifecycle against the exact locked migration.
    const deviceRole='sornio_neon_device_owner';
    const deviceId='fixture-publisher-01';
    const nativeA='fixture-native-01',nativeB='fixture-native-02',gen='gen-1';
    const firstHash='d'.repeat(64),secondHash='e'.repeat(64),thirdHash='f'.repeat(64);
    const ownerDeviceArgs=sessionArgs('owner',A).slice(0,5);
    const otherDeviceArgs=sessionArgs('other',B).slice(0,5);
    const issue=(args=ownerDeviceArgs,device=deviceId,generation=gen,hash=firstHash,revision=0,step=true,role=deviceRole)=>
      as(role,'SELECT sornio_api.issue_native_publisher($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',[...args,device,generation,hash,revision,step]);
    const revoke=(args=ownerDeviceArgs,device=deviceId,step=true,role=deviceRole)=>
      as(role,'SELECT sornio_api.revoke_native_publisher($1,$2,$3,$4,$5,$6,$7) AS result',[...args,device,step]);
    const resolve=(hash=firstHash,business=nativeA,device=deviceId,generation=gen,role=deviceRole)=>
      as(role,'SELECT sornio_api.resolve_native_publisher($1,$2,$3,$4) AS result',[hash,business,device,generation]);
    await denied(issue(),'42501'); // no administrator-approved native/hosted link
    await db.query("INSERT INTO native_replication.businesses(business_id,business_name,portal_id) VALUES($1,'Fixture A','general'),($2,'Fixture B','general')",[nativeA,nativeB]);
    await denied(as(deviceRole,'INSERT INTO native_replication.tenant_links VALUES($1,$2)',[A,nativeA]),'42501');
    await db.query('INSERT INTO native_replication.tenant_links VALUES($1,$2),($3,$4)',[A,nativeA,B,nativeB]);
    await denied(issue(ownerDeviceArgs,deviceId,gen,firstHash,0,true,'sornio_neon_server'),'42501');
    await denied(resolve(firstHash,nativeA,deviceId,gen,'sornio_neon_server'),'42501');
    await denied(as('sornio_neon_server','SELECT * FROM native_replication.publisher_credentials'),'42501');
    await denied(as(deviceRole,'SELECT * FROM native_replication.events'),'42501');
    await denied(issue(sessionArgs('manager',A).slice(0,5)),'42501');
    await denied(issue([token('owner'),neon.owner,B,sessionIds[neon.owner],ids.owner]),'42501');
    await denied(issue([token('owner'),neon.owner,A,sessionIds[neon.manager],ids.owner]),'42501');
    await denied(issue(ownerDeviceArgs,deviceId,gen,firstHash,0,false),'P0428');
    await denied(issue(ownerDeviceArgs,deviceId,gen,'plaintext',0),'22023');
    const created=await issue();
    assert.equal(created.businessId,A); assert.equal(created.nativeBusinessId,nativeA);
    assert.equal(created.revision,1); assert.equal(created.deviceId,deviceId);
    assert.ok(created.expiresAtMs>Date.now()); assert.ok(!JSON.stringify(created).includes(firstHash));
    const principal=await resolve(); assert.equal(principal.role,'publisher');
    assert.equal(principal.businessId,nativeA); assert.equal(principal.deviceId,deviceId);
    assert.equal(principal.restoreGeneration,gen); assert.ok(!JSON.stringify(principal).includes(firstHash));
    assert.equal(await resolve(secondHash),null); assert.equal(await resolve(firstHash,nativeB),null);
    assert.equal(await resolve(firstHash,nativeA,'other-device-01'),null);
    assert.equal(await resolve(firstHash,nativeA,deviceId,'gen-2'),null);
    await denied(issue(otherDeviceArgs),'42501');
    await denied(revoke(otherDeviceArgs),'42501');
    await denied(issue(ownerDeviceArgs,'fixture-publisher-02',gen,secondHash,0),'23505');
    await denied(issue(ownerDeviceArgs,deviceId,gen,secondHash,0),'40001');
    const rotated=await issue(ownerDeviceArgs,deviceId,gen,secondHash,1);
    assert.equal(rotated.revision,2); assert.equal(await resolve(),null);
    assert.equal((await resolve(secondHash)).deviceId,deviceId);
    await denied(issue(ownerDeviceArgs,deviceId,gen,thirdHash,1),'40001');
    await denied(issue(ownerDeviceArgs,deviceId,gen,secondHash,2),'40001');
    await db.query('UPDATE neon_auth."user" SET banned=true WHERE id=$1',[neon.owner]);
    assert.equal(await resolve(secondHash),null);
    await db.query('UPDATE neon_auth."user" SET banned=false WHERE id=$1',[neon.owner]);
    await db.query("UPDATE native_replication.publisher_credentials SET issued_at=now()-interval '1 day',expires_at=now()-interval '1 hour' WHERE device_id=$1",[deviceId]);
    assert.equal(await resolve(secondHash),null);
    const renewed=await issue(ownerDeviceArgs,deviceId,gen,thirdHash,2);
    assert.equal(renewed.revision,3); assert.equal((await resolve(thirdHash)).deviceId,deviceId);
    await db.query("INSERT INTO native_replication.projection_cursor(business_id,restore_generation,cursor) VALUES($1,'gen-other','1')",[nativeA]);
    // Existing unreconciled projections cannot be relabelled by credential renewal.
    assert.equal(await resolve(thirdHash),null);
    await denied(issue(ownerDeviceArgs,deviceId,gen,'a'.repeat(64),3),'40001');
    await denied(revoke(ownerDeviceArgs,deviceId,false),'P0428');
    assert.equal((await revoke()).changed,true); assert.equal((await revoke()).changed,false);
    assert.equal(await resolve(thirdHash),null);
    await denied(issue(ownerDeviceArgs,deviceId,gen,'a'.repeat(64),3),'40001');
    await db.query('DELETE FROM native_replication.projection_cursor WHERE business_id=$1',[nativeA]);
    await denied(issue(ownerDeviceArgs,deviceId,gen,'a'.repeat(64),3),'42501');
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE entity_type='native_publisher'")).rows[0].n,4);
    assert.equal((await db.query("SELECT count(*)::int n FROM public.audit_logs WHERE entity_type='native_publisher' AND details::text LIKE $1",['%'+thirdHash+'%'])).rows[0].n,0);
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='native_replication' AND c.relname IN ('tenant_links','publisher_credentials') AND c.relrowsecurity AND c.relforcerowsecurity")).rows[0].n,2);
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sornio_neon_device_owner' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls")).rows[0].n,1);
    await db.query('UPDATE neon_auth.session SET "expiresAt"=now()-interval \'1 minute\' WHERE "userId"=$1',[neon.owner]);
    await denied(profileCall('owner',A,profile,true),'42501');
    await denied(sync('owner',A,0,[product]),'42501');
    await denied(plan('owner',A,'choose-plan'),'42501');

    assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sornio_neon_mutation_owner' AND NOT rolcanlogin AND NOT rolbypassrls")).rows[0].n,1);
  } finally { await db.close(); }
});
