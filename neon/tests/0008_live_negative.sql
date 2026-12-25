-- Read-only isolated-branch checks. Do not query provider credential data.
SELECT count(*)=5 AND bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']) AS bound_definers
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='sornio_api' AND p.proname IN ('_require_bound_mutation','write_owner_profile_bound','sync_operating_records_bound','change_business_plan_bound','complete_re_enrollment_bound');
SELECT count(*)=5 AND bool_and(NOT has_function_privilege('sornio_neon_server',p.oid,'EXECUTE')
 AND NOT has_function_privilege('sornio_neon_runtime',p.oid,'EXECUTE')) AS new_entrypoints_locked
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='sornio_api' AND p.proname IN ('_require_bound_mutation','write_owner_profile_bound','sync_operating_records_bound','change_business_plan_bound','complete_re_enrollment_bound');
SELECT count(*)=4 AND bool_and(NOT has_function_privilege('sornio_neon_server',p.oid,'EXECUTE')) AS old_entrypoints_locked
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='sornio_api' AND p.proname IN ('write_owner_profile','sync_operating_records','change_business_plan','complete_re_enrollment');
SELECT NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,
 LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='sornio_api' AND a.grantee=0 AND a.privilege_type='EXECUTE') AS no_public_execute;
SELECT NOT has_schema_privilege('sornio_neon_mutation_owner','sornio_api','CREATE')
 AND NOT has_schema_privilege('sornio_neon_enrollment_owner','sornio_api','CREATE') AS definer_create_revoked;
SELECT NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AS runtime_stays_locked FROM pg_roles WHERE rolname='sornio_neon_runtime';
