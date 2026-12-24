/** Explicit staging selection; missing credentials never imply local mode. */
export function isNeonHosted(): boolean {
  return process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE === 'neon';
}

/** The deliberately small, read-only hosted qualification surface. */
export function neonApiAllowed(path: string, method: string): boolean {
  const allowed: Record<string, readonly string[]> = {
    '/api/auth/session': ['GET', 'POST', 'DELETE'],
    '/api/profile': ['GET'],
    '/api/sync': ['GET'],
    '/api/subscription': ['GET'],
    '/api/health': ['GET'],
    '/api/report': ['POST'],
  };
  return allowed[path]?.includes(method) === true;
}
