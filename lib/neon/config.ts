/** Explicit staging selection; missing credentials never imply local mode. */
export function isNeonHosted(): boolean {
  return process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE === 'neon' || process.env.NODE_ENV === 'production';
}

export function neonWritesEnabled(): boolean {
  return isNeonHosted() && process.env.SORNIO_NEON_WRITES_ENABLED === '1';
}
export function neonEnrollmentEnabled(): boolean {
  return isNeonHosted() && process.env.SORNIO_NEON_ENROLLMENT_ENABLED === '1';
}
export function neonTeamEnabled(): boolean {
  return isNeonHosted() && process.env.SORNIO_NEON_TEAM_ENABLED === '1';
}
/** Staged mutation endpoints are independently gated; destructive reset stays locked. */
export function neonApiAllowed(path: string, method: string): boolean {
  const allowed: Record<string, readonly string[]> = {
    '/api/auth/session': ['GET', 'POST', 'DELETE'],
    '/api/auth/callback': ['GET'],
    '/api/auth/reset': ['POST'],
    '/api/auth/password': ['POST'],
    '/api/auth/step-up': ['POST'],
    '/api/profile': ['GET'],
    '/api/sync': ['GET'],
    '/api/subscription': ['GET'],
    '/api/health': ['GET'],
    '/api/report': ['POST'],
  };
  if (path === '/api/team') return neonTeamEnabled() && (method === 'GET' || (method === 'POST' && neonWritesEnabled()));
  if (neonWritesEnabled() && ((path === '/api/profile' && method === 'PUT') ||
      (['/api/sync','/api/subscription'].includes(path) && method === 'POST'))) return true;
  return allowed[path]?.includes(method) === true;
}

export type SyncMode = 'local' | 'neon';
export function currentSyncMode(): SyncMode { return isNeonHosted() ? 'neon' : 'local'; }
