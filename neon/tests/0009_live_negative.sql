-- Run on the isolated migration branch as its migration administrator, before
-- granting any runtime access. Read catalogs only; no sessions or data rows.
SELECT count(*) = 1 AND bool_and(NOT rolcanlogin AND NOT rolinherit AND
  NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls) AS device_definer_locked
FROM pg_roles WHERE rolname = 'sornio_neon_device_owner';

SELECT count(*) = 4 AND bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'] AND
  p.proowner = 'sornio_neon_device_owner'::regrole AND
  NOT has_function_privilege('sornio_neon_server', p.oid, 'EXECUTE') AND
  NOT has_function_privilege('sornio_neon_runtime', p.oid, 'EXECUTE') AND NOT EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  )) AS native_functions_locked
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'sornio_api' AND p.proname IN (
  '_lock_native_owner', 'issue_native_publisher', 'revoke_native_publisher', 'resolve_native_publisher'
);

SELECT count(*) = 2 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity AND
  NOT has_table_privilege('sornio_neon_server', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AND
  NOT has_any_column_privilege('sornio_neon_server', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') AND
  NOT has_table_privilege('sornio_neon_runtime', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AND
  NOT has_any_column_privilege('sornio_neon_runtime', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
) AS native_tables_locked
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'native_replication' AND c.relname IN ('tenant_links', 'publisher_credentials');

SELECT NOT pg_has_role('sornio_neon_runtime', 'sornio_neon_device_owner', 'MEMBER') AND
  NOT pg_has_role('sornio_neon_server', 'sornio_neon_device_owner', 'MEMBER') AND
  NOT has_schema_privilege('sornio_neon_device_owner', 'sornio_api', 'CREATE') AS no_runtime_definer_access;
