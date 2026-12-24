/** Check the real connection before SET LOCAL ROLE. A named denylist gets
 * stale every time a migration adds a privileged role. Allow only the one
 * direct SET-only bridge, and no role reached through that bridge. */
const CHECK_RUNTIME_ROLE = `
  SELECT session_user = 'sornio_neon_runtime' AND current_user = 'sornio_neon_runtime'
    AND runtime.rolcanlogin AND NOT runtime.rolsuper AND NOT runtime.rolcreaterole
    AND NOT runtime.rolcreatedb AND NOT runtime.rolbypassrls AND NOT runtime.rolreplication
    AND NOT runtime.rolinherit
    AND NOT server.rolcanlogin AND NOT server.rolsuper AND NOT server.rolcreaterole
    AND NOT server.rolcreatedb AND NOT server.rolbypassrls AND NOT server.rolreplication
    AND NOT server.rolinherit
    AND membership.set_option AND NOT membership.inherit_option AND NOT membership.admin_option
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_auth_members AS other
      WHERE (other.member = runtime.oid AND other.roleid <> server.oid) OR other.member = server.oid
    ) AS valid
  FROM pg_catalog.pg_roles AS runtime
  JOIN pg_catalog.pg_auth_members AS membership ON membership.member = runtime.oid
  JOIN pg_catalog.pg_roles AS server ON server.oid = membership.roleid AND server.rolname = 'sornio_neon_server'
  WHERE runtime.rolname = current_user
`;

export async function runtimeRoleIsRestricted(client) {
  const { rows } = await client.query(CHECK_RUNTIME_ROLE);
  return rows.length === 1 && rows[0]?.valid === true;
}
