/**
 * R29 review edge protection.
 *
 * Optional HTTP Basic Auth in front of the static review bundle. It is enabled
 * only when REVIEW_BASIC_AUTH=1 and both credentials are set, so the same bundle
 * can be served without edge auth (local review, or a host that applies its own
 * protection). The in-page passphrase remains as a second layer.
 *
 * This protects a synthetic review page. It is not an authentication system for
 * real users and there is no real data behind it.
 */

const REALM = 'Sornio R29 review';

function safeEqual(left, right) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  const length = Math.max(a.length, b.length);
  let difference = a.length === b.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function unauthorized() {
  return new Response('Review access required.', {
    status: 401,
    headers: {
      'WWW-Authenticate': `Basic realm="${REALM}"`,
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}

export default function middleware(request) {
  if (process.env.REVIEW_BASIC_AUTH !== '1') return undefined;
  const user = process.env.REVIEW_BASIC_USER || '';
  const pass = process.env.REVIEW_BASIC_PASS || '';
  if (!user || !pass) return undefined;
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Basic ')) return unauthorized();
  // Edge runtime has atob; a malformed value must be refused, not thrown.
  let decoded = '';
  try { decoded = atob(header.slice(6)); } catch { return unauthorized(); }
  const separator = decoded.indexOf(':');
  if (separator <= 0) return unauthorized();
  if (safeEqual(decoded.slice(0, separator), user) && safeEqual(decoded.slice(separator + 1), pass)) return undefined;
  return unauthorized();
}

export const config = { matcher: '/:path*' };
