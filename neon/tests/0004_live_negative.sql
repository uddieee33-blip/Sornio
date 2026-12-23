-- R31.2: live negative tests on staged migration branch only.
-- No session token, real identity, original email or source payload returned.
BEGIN;
SELECT set_config('sornio.r31_test_user',(SELECT neon_user_id::text FROM sornio_migration_private.identity_map LIMIT 1),true) IS NOT NULL AS mapped_id_selected;

SET LOCAL ROLE sornio_neon_enrollment_owner;

SELECT sornio_api.complete_re_enrollment(repeat('x',32),current_setting('sornio.r31_test_user')::uuid)='denied' AS forged_activation_denied,(SELECT count(source_table) FROM sornio_migration_private.source_snapshot)=1 AS only_identity_snapshot_visible;

RESET ROLE;

SET LOCAL ROLE sornio_neon_server;

DO $$ BEGIN BEGIN PERFORM sornio_api.complete_re_enrollment(repeat('x',32),current_setting('sornio.r31_test_user')::uuid); RAISE EXCEPTION 'server can activate before integration gate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;

RESET ROLE;

SELECT count(*) AS pending_principals,(SELECT count(*) FROM sornio_migration_private.identity_map WHERE re_enrollment_state='pending') AS pending_mapping,(SELECT count(*) FROM sornio_migration_private.enrollment_audit) AS completed_audits,(SELECT count(*) FROM neon_auth.session) AS sessions,(SELECT count(*) FROM neon_auth."user" WHERE "emailVerified") AS verified_users FROM sornio_identity.principals WHERE re_enrollment_state='pending';

SELECT NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AS enrollment_role_hardened, NOT pg_has_role('sornio_neon_server','sornio_neon_enrollment_owner','MEMBER') AS no_server_role_membership, NOT has_schema_privilege('sornio_neon_enrollment_owner','sornio_api','CREATE') AS no_schema_create FROM pg_roles WHERE rolname='sornio_neon_enrollment_owner';

SELECT NOT has_function_privilege('sornio_neon_server','sornio_api.complete_re_enrollment(text,uuid)','EXECUTE') AS activation_ungranted,
p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'] AND r.rolname='sornio_neon_enrollment_owner' AS hardened,
NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS no_public_grant
FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='sornio_api.complete_re_enrollment(text,uuid)'::regprocedure;

SELECT c.relrowsecurity AND c.relforcerowsecurity AS forced_rls, EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=c.oid AND t.tgname='enrollment_audit_immutable' AND t.tgenabled='O') AS immutable_trigger FROM pg_class c WHERE c.oid='sornio_migration_private.enrollment_audit'::regclass;
ROLLBACK;
