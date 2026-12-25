#!/usr/bin/env node
/*
 * R29 protected review server.
 *
 * Serves the production build of the shared desktop frontend with the R29
 * founder review page. This is the non-production environment the founder opens
 * on an iPad: the real components, synthetic data, no native bridge.
 *
 * Protection is layered, and none of it is a security boundary:
 *   1. optional HTTP Basic Auth (SORNIO_REVIEW_USER / SORNIO_REVIEW_PASS),
 *   2. the in-page review passphrase (SORNIO-R29-Review),
 *   3. the preview host itself, which must be shared only with the reviewer.
 * There is no SQLCipher, no encryption, no native permissions and no real
 * customer or financial data here.
 *
 * Usage:
 *   npm run build
 *   node apps/desktop/review/serve.mjs [port]
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = resolve(here, '../dist');
const port = Number(process.argv[2] || process.env.PORT || 1421);
const user = process.env.SORNIO_REVIEW_USER || '';
const pass = process.env.SORNIO_REVIEW_PASS || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function authorized(request) {
  if (!user && !pass) return true;
  const header = request.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  return separator > 0 && decoded.slice(0, separator) === user && decoded.slice(separator + 1) === pass;
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'",
    ...headers,
  });
  response.end(body);
}

const server = createServer((request, response) => {
  if (!authorized(request)) {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="Sornio R29 review"', 'content-type': 'text/plain; charset=utf-8' });
    response.end('Review access required.');
    return;
  }
  const url = new URL(request.url, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  // Never let a request escape dist, and never serve a directory listing.
  const target = normalize(join(dist, pathname));
  if (target !== dist && !target.startsWith(dist + sep)) return send(response, 404, 'Not found.');
  if (!existsSync(target) || !statSync(target).isFile()) return send(response, 404, 'Not found.');
  response.writeHead(200, {
    'content-type': MIME[extname(target)] ?? 'application/octet-stream',
    'content-length': statSync(target).size,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  createReadStream(target).pipe(response);
});

server.listen(port, '0.0.0.0', () => {
  const auth = user || pass ? 'HTTP Basic Auth enabled' : 'no HTTP Basic Auth (in-page passphrase only)';
  console.log(`Sornio R29 review server on http://0.0.0.0:${port} — ${auth}`);
  console.log('Synthetic browser review environment. Not the installed Windows app.');
});
