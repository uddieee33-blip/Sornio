import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
const ids = {
  owner: '10000000-0000-4000-8000-000000000001',
  manager: '10000000-0000-4000-8000-000000000002',
  staff: '10000000-0000-4000-8000-000000000003',
  other: '10000000-0000-4000-8000-000000000004',
};
const neon = Object.fromEntries(Object.entries(ids).map(([k,v]) => [k, v.replace(/^1/, '2')]));
const A = '30000000-0000-4000-8000-000000000001';
const B = '30000000-0000-4000-8000-000000000002';
const token = k => 'synthetic-only-token-neon-fixture-' + k;
const profile = { owner_name:'Fixture Owner',owner_phone:'+91 98123 45678',owner_email:'',gstin:'',business_name:'Fixture Shop',
  description:'',template_id:'retail',currency:'INR',timezone:'Asia/Kolkata',upi_id:null,bank:{},setup_complete:false,updated_at:'2026-12-24T00:00:00Z' };
test('exact staged mutation functions on local PostgreSQL engine, including forced RLS and role gates', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE SCHEMA sornio_migration_private;
      CREATE TABLE sornio_migration_private.source_snapshot(source_table text PRIMARY KEY,payload text,source_md5 text,record_count integer);
      CREATE TABLE sornio_migration_private.identity_map(legacy_user_id uuid PRIMARY KEY,neon_user_id uuid UNIQUE,re_enrollment_state text);
      ALTER TABLE sornio_migration_private.source_snapshot ENABLE ROW LEVEL SECURITY;
      ALTER TABLE sornio_migration_private.source_snapshot FORCE ROW LEVEL SECURITY;
      ALTER TABLE sornio_migration_private.identity_map ENABLE ROW LEVEL SECURITY;
      ALTER TABLE sornio_migration_private.identity_map FORCE ROW LEVEL SECURITY;
      CREATE SCHEMA neon_auth;
      CREATE TABLE neon_auth.session(id uuid PRIMARY KEY,"userId" uuid,token text,"expiresAt" timestamptz,"impersonatedBy" text);
      CREATE TABLE neon_auth."user"(id uuid PRIMARY KEY,email text,"emailVerified" boolean,banned boolean);
      CREATE TABLE neon_auth.account("userId" uuid,"providerId" text,password text);
      SET sornio.migration_approved_business_id='30000000-0000-4000-8000-000000000001';`);
    for (const k of Object.keys(ids)) await db.query('INSERT INTO sornio_migration_private.identity_map VALUES($1,$2,$3)', [ids[k],neon[k],'pending']);
    // Execute the canonical schema DDL before real source-snapshot imports;
    // only pgcrypto extension is skipped (gen_random_uuid is in PostgreSQL).
    const base=sql('0001_locked_relational_foundation.sql');
    await db.exec(base.slice(0,base.indexOf('INSERT INTO public.businesses (id,name,slug,status')).replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', '')+'\nCOMMIT;');
    await db.exec(sql('0003_read_gateway.sql'));
    await db.exec(sql('0004_gated_re_enrollment.sql'));
    await db.exec(sql('0005_gated_atomic_mutations.sql'));
    await db.exec(sql('0006_profile_input_compatibility.sql'));
    await db.exec(sql('0007_bound_reads_and_team.sql'));
    for (const k of Object.keys(ids)) {
      await db.query('UPDATE sornio_migration_private.identity_map SET re_enrollment_state=$1 WHERE legacy_user_id=$2',['verified',ids[k]]);
      await db.query('UPDATE sornio_identity.principals SET re_enrollment_state=$1 WHERE id=$2',['active',ids[k]]);
      await db.query('INSERT INTO neon_auth."user" VALUES($1,$2,true,false)',[neon[k],k+'@example.invalid']);
      await db.query('INSERT INTO neon_auth.session VALUES(gen_random_uuid(),$1,$2,now()+interval \'1 hour\',NULL)',[neon[k],token(k)]);
      await db.query('INSERT INTO neon_auth.account VALUES($1,\'credential\',\'synthetic-no-real-password\')',[neon[k]]);
    }
    await db.query('INSERT INTO public.businesses(id,name,owner_id) VALUES($1,\'A\',$2),($3,\'B\',$4)',[A,ids.owner,B,ids.other]);
    for(const k of Object.keys(ids)) await db.query('INSERT INTO public.business_members(business_id,user_id,role) VALUES($1,$2,$3)',[k==='other'?B:A,ids[k],k==='other'?'owner':k]);
    const as=async (role, statement, args=[])=>{
      await db.exec('BEGIN'); try {
        await db.exec('SET LOCAL ROLE '+role);
        const r=await db.query(statement,args); await db.exec('COMMIT');return r.rows[0]?.result;
      } catch(e){await db.exec('ROLLBACK');throw e;}
    };
    const mutation=(statement,args)=>as('sornio_neon_mutation_owner',statement,args);
    const profileCall=(k,b,p,step=false)=>mutation('SELECT sornio_api.write_owner_profile($1,$2,$3,$4,$5) AS result',[token(k),neon[k],b,JSON.stringify(p),step]);
    const sync=(k,b,g,changes)=>mutation('SELECT sornio_api.sync_operating_records($1,$2,$3,$4,$5) AS result',[token(k),neon[k],b,g,JSON.stringify(changes)]);
    const plan=(k,b,action,hash=null,step=false)=>mutation('SELECT sornio_api.change_business_plan($1,$2,$3,$4,$5,$6) AS result',[token(k),neon[k],b,action,hash,step]);
    const denied=(promise,code)=>assert.rejects(promise,e=>e.code===code);
    await denied(as('sornio_neon_server','SELECT sornio_api.write_owner_profile($1,$2,$3,$4,$5) AS result',[token('owner'),neon.owner,A,JSON.stringify(profile),false]),'42501');
    await denied(as('sornio_neon_server','SELECT * FROM public.owner_profiles'),'42501');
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
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sornio_neon_runtime' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls")).rows[0].n,1);
    assert.equal((await db.query("SELECT pg_has_role('sornio_neon_runtime','sornio_neon_server','MEMBER') AND NOT pg_has_role('sornio_neon_runtime','sornio_neon_server','USAGE') AS ok")).rows[0].ok,true);
    const product={kind:'products',id:'fixture-product',revision:0,data:{id:'fixture-product',name:'Product'}};
    const opening={kind:'stockMovements',id:'opening',revision:0,data:{id:'opening',productId:product.id,delta:3,reason:'opening'}};
    assert.equal((await sync('owner',A,0,[product,opening])).records.length,2);
    assert.equal((await sync('owner',A,0,[product,opening])).records.length,2);
    const movement=(id,delta)=>({kind:'stockMovements',id,revision:0,data:{id,productId:product.id,delta,reason:'sale'}});
    await denied(sync('owner',A,0,[movement('sale-too-many',-4)]),'40001');
    assert.equal((await sync('owner',A,0,[movement('sale',-2)])).records.length,3);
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
    await db.query('UPDATE neon_auth.session SET "expiresAt"=now()-interval \'1 minute\' WHERE "userId"=$1',[neon.owner]);
    await denied(profileCall('owner',A,profile,true),'42501');
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sornio_neon_mutation_owner' AND NOT rolcanlogin AND NOT rolbypassrls")).rows[0].n,1);
  } finally { await db.close(); }
});
