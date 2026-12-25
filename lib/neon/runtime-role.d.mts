export function runtimeRoleIsRestricted(client: {
  query(sql: string): Promise<{ rows: { valid?: unknown }[] }>;
}): Promise<boolean>;
