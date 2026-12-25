-- Read-only release evidence on the isolated migration branch. Never query PII.
SELECT count(*)=1 AS runtime_role_locked FROM pg_roles
 WHERE rolname='sornio_neon_runtime' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole
 AND NOT rolcreatedb AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit;
SELECT pg_has_role('sornio_neon_runtime','sornio_neon_server','MEMBER')
 AND NOT pg_has_role('sornio_neon_runtime','sornio_neon_server','USAGE')
 AND NOT pg_has_role('sornio_neon_runtime','sornio_neon_gateway_owner','MEMBER')
 AND NOT pg_has_role('sornio_neon_runtime','sornio_neon_team_owner','MEMBER')
 AND NOT pg_has_role('sornio_neon_runtime','sornio_owner','MEMBER') AS role_boundary;
SELECT has_function_privilege('sornio_neon_server','sornio_api.read_bound(text,uuid,uuid,uuid,uuid,text,text)','EXECUTE')
 AND NOT has_function_privilege('sornio_neon_server','sornio_api._bound_scope(text,uuid,uuid,uuid,uuid,text)','EXECUTE')
 AND NOT has_function_privilege('sornio_neon_server','sornio_api.read_team(text,uuid,uuid,uuid,uuid,text)','EXECUTE')
 AND NOT has_function_privilege('sornio_neon_server','sornio_api.change_team_member(text,uuid,uuid,uuid,uuid,text,text,uuid,text,boolean)','EXECUTE') AS grants_locked;
SELECT NOT EXISTS(
 SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,
 LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='sornio_api' AND a.grantee=0 AND a.privilege_type='EXECUTE'
) AS no_public_execute;
SELECT NOT EXISTS(
 SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','sornio_identity','sornio_migration_private','neon_auth','native_replication')
 AND c.relkind IN ('r','p','v','m','f')
 AND (has_table_privilege('sornio_neon_runtime',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('sornio_neon_runtime',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('sornio_neon_server',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('sornio_neon_server',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
) AS no_direct_table_access;
SELECT count(*)=4 AND bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']) AS fixed_definers
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='sornio_api' AND p.proname IN ('_bound_scope','read_bound','read_team','change_team_member');
SET LOCAL ROLE sornio_neon_server;
SELECT sornio_api.read_bound('synthetic-no-live-session-token','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','owner','profile') IS NULL AS forged_session_denied;
RESET ROLE;
