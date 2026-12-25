-- Safe staging-only catalog and negative permission checks; no private rows returned.
BEGIN;
SET LOCAL ROLE sornio_neon_mutation_owner;
DO $$ BEGIN
  BEGIN PERFORM sornio_api.write_owner_profile(repeat('x',32),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','{}',true); RAISE EXCEPTION 'forged profile accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM sornio_api.sync_operating_records(repeat('x',32),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',0,'[]'); RAISE EXCEPTION 'forged sync accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM sornio_api.change_business_plan(repeat('x',32),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','choose-plan',NULL,true); RAISE EXCEPTION 'forged plan accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT p.proname, p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'] AND r.rolname='sornio_neon_mutation_owner' AS hardened, NOT has_function_privilege('sornio_neon_server',p.oid,'EXECUTE') AS server_locked, NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS no_public_grant FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='sornio_api' AND p.proname IN ('write_owner_profile','sync_operating_records','change_business_plan');
SELECT NOT rolcanlogin AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AS mutation_role_hardened, NOT pg_has_role('sornio_neon_server','sornio_neon_mutation_owner','MEMBER') AS no_server_role_membership, NOT has_schema_privilege('sornio_neon_mutation_owner','sornio_api','CREATE') AS no_schema_create FROM pg_roles WHERE rolname='sornio_neon_mutation_owner';
SELECT count(*) AS businesses,(SELECT count(*) FROM public.operating_records WHERE kind='products') AS products,(SELECT count(*) FROM neon_auth.session) AS sessions,(SELECT count(*) FROM sornio_migration_private.identity_map WHERE re_enrollment_state='pending') AS pending FROM public.businesses;
ROLLBACK;
