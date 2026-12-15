#!/usr/bin/env node

/**
 * Run the cloud audit controls in Postgres, not just against their SQL text.
 *
 * Both installation paths matter:
 *   1. a deployed database receives the forward migration;
 *   2. a fresh project receives the complete, mirrored schema.sql.
 *
 * The checks pin the properties a reader of the ledger relies on: an
 * authenticated insert cannot name another actor or claim database provenance,
 * rows cannot be changed or removed even by a privileged server role, and plan
 * grants write their audit record in the same transaction as the plan change.
 *
 *   npm run verify:audit-integrity
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const root = fileURLToPath(new URL('..', import.meta.url));
const schema = readFileSync(join(root, 'supabase/schema.sql'), 'utf8');
const migration = readFileSync(join(root, 'supabase/migrations/20261215000000_audit_integrity.sql'), 'utf8');
const teamRedeemMigration = readFileSync(join(root, 'supabase/migrations/20261215000100_team_redeem_audit_path.sql'), 'utf8');
const mirrorMarker = '-- Mirrors supabase/migrations/20261215000000_audit_integrity.sql';
const teamRedeemMarker = '-- Mirrors supabase/migrations/20261215000100_team_redeem_audit_path.sql';
const mirrorAt = schema.indexOf(mirrorMarker);
const teamRedeemMirrorAt = schema.indexOf(teamRedeemMarker);
assert.notEqual(mirrorAt, -1, 'schema.sql must mirror the audit migration after the team migration');
assert.notEqual(teamRedeemMirrorAt, -1, 'schema.sql must mirror the team/redeem audit correction');
assert.ok(teamRedeemMirrorAt > mirrorAt, 'the team/redeem audit correction follows audit integrity');
assert.equal(schema.slice(teamRedeemMirrorAt + teamRedeemMarker.length).trim(), teamRedeemMigration.trim(), 'the fresh schema mirrors the exact forward migration');
assert.equal(schema.indexOf('-- Increment 11 (October 2026)'), schema.lastIndexOf('-- Increment 11 (October 2026)'), 'the Increment 11 marker remains a single, stable slice boundary');

const SHIM = `
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
`;

let checks = 0;
function check(label, condition) {
  assert.ok(condition, label);
  checks += 1;
  console.log(`  ok    ${label}`);
}

async function install(sql) {
  const db = new PGlite();
  await db.exec(SHIM);
  await db.exec(sql.replace(/CREATE EXTENSION[^;]*;/g, '-- extension skipped (PGlite)'));
  // Supabase's service_role has the table grants needed by the active
  // SECURITY INVOKER redemption RPC. PGlite does not apply Supabase default
  // privileges automatically, so reproduce that role contract explicitly.
  await db.exec('GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_members TO service_role');
  return db;
}

async function as(db, userId, sql, params = [], role = 'authenticated') {
  await db.exec('BEGIN');
  try {
    await db.exec(`SET LOCAL ROLE ${role}`);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const result = await db.query(sql, params);
    await db.exec('COMMIT');
    return { ok: true, rows: result.rows };
  } catch (error) {
    await db.exec('ROLLBACK');
    return { ok: false, code: error.code, error: error.message };
  }
}

async function exercise(db, label) {
  const owner = '00000000-0000-0000-0000-0000000000a1';
  const forged = '00000000-0000-0000-0000-0000000000b2';
  const business = '11111111-1111-4111-8111-1111111111c3';
  await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)', [owner, forged]);
  await db.query('INSERT INTO public.businesses(id,name,owner_id) VALUES ($1,$2,$3)', [business, 'Audit Test Shop', owner]);

  const inserted = await as(db, owner, `
    INSERT INTO public.audit_logs(
      business_id, actor_user_id, entity_type, action, details, source
    ) VALUES ($1, $2, 'profile', 'profile.updated', '{}'::jsonb, 'database')
    RETURNING id, actor_user_id, source
  `, [business, forged]);
  check(`${label}: authenticated audit inserts succeed for a member`, inserted.ok);
  const row = inserted.rows[0];
  check(`${label}: authenticated actor is forcibly bound to auth.uid()`, row?.actor_user_id === owner);
  check(`${label}: authenticated source cannot be forged as database`, row?.source === 'application');

  // Exercise the trigger as the table owner so the test reaches the trigger
  // itself rather than stopping at a PostgREST role's missing UPDATE/DELETE grant.
  const update = await db.query(`UPDATE public.audit_logs SET action='rewritten' WHERE id=$1`, [row.id]).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, code: error.code }),
  );
  check(`${label}: BEFORE UPDATE rejects even table-owner rewrites`, !update.ok && update.code === '55000');
  const remove = await db.query(`DELETE FROM public.audit_logs WHERE id=$1`, [row.id]).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, code: error.code }),
  );
  check(`${label}: BEFORE DELETE rejects even table-owner removal`, !remove.ok && remove.code === '55000');

  const privileges = await db.query(`SELECT
    has_table_privilege('authenticated','public.audit_logs','INSERT') AS member_insert,
    has_table_privilege('authenticated','public.audit_logs','UPDATE') AS member_update,
    has_table_privilege('authenticated','public.audit_logs','DELETE') AS member_delete,
    has_table_privilege('service_role','public.audit_logs','INSERT') AS server_insert,
    has_table_privilege('service_role','public.audit_logs','UPDATE') AS server_update,
    has_table_privilege('service_role','public.audit_logs','DELETE') AS server_delete,
    has_table_privilege('service_role','public.audit_logs','TRUNCATE') AS server_truncate`);
  const p = privileges.rows[0];
  check(`${label}: app roles can append but neither app role can mutate history`,
    p.member_insert && !p.member_update && !p.member_delete && p.server_insert && !p.server_update && !p.server_delete && !p.server_truncate);

  const trial = await as(db, owner, "SELECT public.change_business_plan('start-trial') AS record");
  check(`${label}: the plan RPC succeeds for the owner`, trial.ok && trial.rows[0]?.record?.planId === 'trial');
  const planEvent = await db.query(`
    SELECT actor_user_id, entity_type, entity_id, action, details, source
    FROM public.audit_logs
    WHERE business_id=$1 AND action='plan.start-trial'
  `, [business]);
  check(`${label}: plan changes create a database-sourced audit row atomically`,
    planEvent.rows.length === 1 && planEvent.rows[0].actor_user_id === owner &&
    planEvent.rows[0].entity_type === 'business_plan' && planEvent.rows[0].entity_id === business &&
    planEvent.rows[0].details.planId === 'trial' && planEvent.rows[0].source === 'database');

  const hash = 'a'.repeat(64);
  await db.query(`
    INSERT INTO public.plan_activation_keys(code_hash,business_id,plan_id,months,payment_reference,expires_at)
    VALUES ($1,$2,'growth',3,'AUDIT-TEST-1',now()+interval '1 day')
  `, [hash, business]);
  const activation = await as(db, owner, "SELECT public.change_business_plan('activate',$1) AS record", [hash]);
  check(`${label}: activation still grants the validated plan`, activation.ok && activation.rows[0]?.record?.planId === 'growth');
  const beforeRetry = await db.query("SELECT count(*)::int AS n FROM public.audit_logs WHERE business_id=$1 AND action='plan.activate'", [business]);
  const retry = await as(db, owner, "SELECT public.change_business_plan('activate',$1) AS record", [hash]);
  const afterRetry = await db.query("SELECT count(*)::int AS n FROM public.audit_logs WHERE business_id=$1 AND action='plan.activate'", [business]);
  check(`${label}: idempotent activation retries do not duplicate audit events`,
    retry.ok && beforeRetry.rows[0].n === 1 && afterRetry.rows[0].n === 1);

  const teammate = '00000000-0000-0000-0000-0000000000d4';
  const inviteHash = 'b'.repeat(64);
  await db.query('INSERT INTO auth.users(id) VALUES ($1)', [teammate]);
  await db.query(`INSERT INTO public.team_invites(business_id,role,code_hash,expires_at)
    VALUES ($1,'staff',$2,now()+interval '1 day')`, [business, inviteHash]);
  const redeemed = await as(db, teammate,
    'SELECT public.redeem_team_invite_atomic($1,$2) AS result', [inviteHash, teammate], 'service_role');
  const beforeTeamNote = await db.query("SELECT count(*)::int AS n FROM public.audit_logs WHERE business_id=$1 AND action='team.member.joined'", [business]);
  check(`${label}: atomic team redemption creates membership but no duplicate audit note`,
    redeemed.ok && redeemed.rows[0]?.result?.status === 'joined' && beforeTeamNote.rows[0].n === 0);
  await as(db, teammate, `INSERT INTO public.audit_logs(
    business_id,actor_user_id,entity_type,action,details,source
  ) VALUES ($1,$2,'team','team.member.joined','{"role":"staff"}'::jsonb,'application')`, [business, teammate], 'service_role');
  const teamNote = await db.query(`SELECT actor_user_id,source FROM public.audit_logs
    WHERE business_id=$1 AND action='team.member.joined'`, [business]);
  check(`${label}: the application records exactly one join note with the verified actor`,
    teamNote.rows.length === 1 && teamNote.rows[0].actor_user_id === teammate && teamNote.rows[0].source === 'application');
  const legacyRedeem = await db.query(`SELECT prosrc FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='redeem_team_invite'`);
  check(`${label}: the retired redeem RPC no longer inserts an unattributed audit row`,
    legacyRedeem.rows.length === 1 && !/audit_logs/i.test(legacyRedeem.rows[0].prosrc));
}

console.log('Forward migration path:');
const historicalSchema = schema.slice(0, mirrorAt);
const upgraded = await install(historicalSchema);
await upgraded.exec(migration);
await upgraded.exec(teamRedeemMigration);
check('the forward migration adds source and both audit triggers',
  (await upgraded.query(`SELECT
    (SELECT count(*)=1 FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='source') AS source_column,
    (SELECT count(*)=2 FROM pg_trigger WHERE tgrelid='public.audit_logs'::regclass AND NOT tgisinternal) AS triggers`)).rows[0].source_column &&
  (await upgraded.query(`SELECT count(*)=2 AS ok FROM pg_trigger WHERE tgrelid='public.audit_logs'::regclass AND NOT tgisinternal`)).rows[0].ok);
await exercise(upgraded, 'forward migration');
await upgraded.close();

console.log('\nFresh full schema.sql path:');
const fresh = await install(schema);
check('the complete schema.sql installs with its appended audit mirror', true);
await exercise(fresh, 'fresh schema');
await fresh.close();

console.log(`\n${checks} audit-integrity assertions passed.`);
