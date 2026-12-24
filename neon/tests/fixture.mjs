import { readFileSync } from 'node:fs';

// Synthetic fixture only. Never connect to a live provider or database.
const sql = name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
export const ids = {
  owner: '10000000-0000-4000-8000-000000000001',
  manager: '10000000-0000-4000-8000-000000000002',
  staff: '10000000-0000-4000-8000-000000000003',
  other: '10000000-0000-4000-8000-000000000004',
};
export const neon = Object.fromEntries(Object.entries(ids).map(([k,v]) => [k, v.replace(/^1/, '2')]));
export const A = '30000000-0000-4000-8000-000000000001';
export const B = '30000000-0000-4000-8000-000000000002';
export const pendingLegacy = '10000000-0000-4000-8000-000000000005';
export const pendingNeon = '20000000-0000-4000-8000-000000000005';
export const pendingSid = '40000000-0000-4000-8000-000000000005';
export const token = k => 'synthetic-only-token-neon-fixture-' + k;

export async function setupNeonFixture(db) {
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
  await db.query('INSERT INTO sornio_migration_private.identity_map VALUES($1,$2,$3)',[pendingLegacy,pendingNeon,'pending']);
  const archive=JSON.stringify([{id:pendingLegacy,email:'pending@example.invalid'}]);
  await db.query('INSERT INTO sornio_migration_private.source_snapshot VALUES($1,$2,md5($2),1)',['auth.users.identity_metadata',archive]);
  // Execute the canonical schema DDL before real source-snapshot imports;
  // only pgcrypto extension is skipped (gen_random_uuid is in PostgreSQL).
  const base=sql('0001_locked_relational_foundation.sql');
  await db.exec(base.slice(0,base.indexOf('INSERT INTO public.businesses (id,name,slug,status')).replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', '')+'\nCOMMIT;');
  await db.exec(sql('0002_locked_native_replication.sql'));
  await db.exec(sql('0003_read_gateway.sql'));
  await db.exec(sql('0004_gated_re_enrollment.sql'));
  await db.exec(sql('0005_gated_atomic_mutations.sql'));
  await db.exec(sql('0006_profile_input_compatibility.sql'));
  await db.exec(sql('0007_bound_reads_and_team.sql'));
  await db.exec(sql('0008_bound_mutations.sql'));
  await db.exec(sql('0009_locked_native_device_credentials.sql'));
  for (const k of Object.keys(ids)) {
    await db.query('UPDATE sornio_migration_private.identity_map SET re_enrollment_state=$1 WHERE legacy_user_id=$2',['verified',ids[k]]);
    await db.query('UPDATE sornio_identity.principals SET re_enrollment_state=$1 WHERE id=$2',['active',ids[k]]);
    await db.query('INSERT INTO neon_auth."user" VALUES($1,$2,true,false)',[neon[k],k+'@example.invalid']);
    await db.query('INSERT INTO neon_auth.session VALUES(gen_random_uuid(),$1,$2,now()+interval \'1 hour\',NULL)',[neon[k],token(k)]);
    await db.query('INSERT INTO neon_auth.account VALUES($1,\'credential\',\'synthetic-no-real-password\')',[neon[k]]);
  }
  await db.query('INSERT INTO public.businesses(id,name,owner_id) VALUES($1,\'A\',$2),($3,\'B\',$4)',[A,ids.owner,B,ids.other]);
  for(const k of Object.keys(ids)) await db.query('INSERT INTO public.business_members(business_id,user_id,role) VALUES($1,$2,$3)',[k==='other'?B:A,ids[k],k==='other'?'owner':k]);
}

export async function asFixtureRole(db, role, statement, args = []) {
  if (!/^sornio_neon_[a-z_]+$/.test(role)) throw new Error('Invalid fixture role');
  await db.exec('BEGIN');
  try {
    await db.exec('SET LOCAL ROLE ' + role);
    const result = await db.query(statement, args);
    await db.exec('COMMIT');
    return result.rows[0]?.result;
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
}
