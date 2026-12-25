-- R31.1: staged branch adversarial tests. No source values returned.
-- Use the existing administrative role on the dedicated migration branch only.
-- The two test GUCs are selectors for fake-token tests, never authorization.
BEGIN;
SELECT set_config('sornio.r31_test_user',(SELECT neon_user_id::text FROM sornio_migration_private.identity_map LIMIT 1),true) IS NOT NULL AS mapped_id_selected;

SELECT set_config('sornio.r31_test_business',(SELECT business_id::text FROM sornio_migration_private.tenant_attribution WHERE source_table='public.products'),true) IS NOT NULL AS business_id_selected;

SET LOCAL ROLE sornio_neon_server;

SELECT current_user='sornio_neon_server' AS server_role, sornio_api.enrollment_status(repeat('x',32),current_setting('sornio.r31_test_user')::uuid)='denied' AS forged_reenroll_denied,
sornio_api.session_context(repeat('x',32),current_setting('sornio.r31_test_user')::uuid) IS NULL AS forged_session_denied,
sornio_api.read_business_plan(repeat('x',32),current_setting('sornio.r31_test_user')::uuid,current_setting('sornio.r31_test_business')::uuid) IS NULL AS forged_plan_denied,
sornio_api.read_owner_profile(repeat('x',32),current_setting('sornio.r31_test_user')::uuid,current_setting('sornio.r31_test_business')::uuid) IS NULL AS forged_profile_denied,
sornio_api.read_operating_snapshot(repeat('x',32),current_setting('sornio.r31_test_user')::uuid,current_setting('sornio.r31_test_business')::uuid) IS NULL AS forged_snapshot_denied;

SELECT set_config('sornio.verified_neon_user_id',current_setting('sornio.r31_test_user'),true) IS NOT NULL AS injected_guc_set;

SELECT sornio_api.session_context(NULL,current_setting('sornio.r31_test_user')::uuid) IS NULL AS injected_identity_denied, sornio_api.enrollment_status('',current_setting('sornio.r31_test_user')::uuid)='denied' AS blank_token_denied;

DO $$ BEGIN
  BEGIN PERFORM id FROM public.products LIMIT 1; RAISE EXCEPTION 'direct product access allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM neon_user_id FROM sornio_migration_private.identity_map LIMIT 1; RAISE EXCEPTION 'direct private map access allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM token FROM neon_auth.session LIMIT 1; RAISE EXCEPTION 'direct auth token access allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM sornio_api._session_subject(repeat('x',32),current_setting('sornio.r31_test_user')::uuid); RAISE EXCEPTION 'private helper callable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

RESET ROLE;

SELECT count(*)::int AS functions,count(*) FILTER (WHERE p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'] AND r.rolname='sornio_neon_gateway_owner')::int AS hardened,count(*) FILTER (WHERE has_function_privilege('sornio_neon_server',p.oid,'EXECUTE'))::int AS server_callable,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0))::int AS public_callable FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='sornio_api';

SELECT count(*)::int AS no_login_no_bypass_roles FROM pg_roles WHERE rolname IN ('sornio_neon_gateway_owner','sornio_neon_server') AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb;

SELECT pg_has_role('sornio_neon_server','sornio_neon_gateway_owner','MEMBER') AS gateway_membership, pg_has_role('sornio_neon_server','sornio_owner','MEMBER') AS admin_membership;

SELECT (SELECT count(*) FROM sornio_identity.principals WHERE re_enrollment_state='pending') AS pending,(SELECT count(*) FROM neon_auth.session) AS sessions,(SELECT count(*) FROM neon_auth."user" WHERE "emailVerified") AS verified_users;
ROLLBACK;
