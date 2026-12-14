#!/usr/bin/env node
/*
 * Builds the review-only static bundle for persistent hosting.
 *
 * `npm run build` in apps/desktop produces the native app and the review page
 * side by side in dist/. A hosted review deployment must not publish the native
 * shell (index.html) at all, so this copies only what review.html actually
 * loads: the review entry, the polyfill, the shared stylesheet and the fonts.
 *
 * The output is framework-free static files. Vercel (or any static host) serves
 * it as-is; the access control is the in-page passphrase plus whatever edge
 * protection the host applies. Nothing here is native evidence.
 *
 * Usage (from apps/desktop):  node review/build-static.mjs
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = join(root, 'dist');
const outDir = join(root, 'review-dist');

if (!existsSync(join(dist, 'review.html'))) {
  throw new Error('dist/review.html is missing — run `npm run build` in apps/desktop first.');
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'assets'), { recursive: true });
mkdirSync(join(outDir, 'fonts'), { recursive: true });

const reviewHtml = readFileSync(join(dist, 'review.html'), 'utf8');
cpSync(join(dist, 'review.html'), join(outDir, 'review.html'));
// Absolute paths are correct at a domain root, and the review page is the only
// document published here.
const referenced = [...reviewHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
const cssReference = [...reviewHtml.matchAll(/href="(\/assets\/[^"]+\.css)"/g)].map(match => match[1]);
const stylesheet = readdirSync(join(dist, 'assets')).find(name => /^main-.*\.css$/.test(name));
if (!stylesheet) throw new Error('the shared stylesheet was not found in dist/assets.');

// The review entry shares the application chunk with the native shell
// (assets/main-*.js), so the whole asset directory is published. It is all
// frontend code that already ships inside the native app; no native bridge,
// credential or data file is in dist.
const assetNames = readdirSync(join(dist, 'assets'));
const polyfill = assetNames.find(name => /^modulepreload-polyfill-.*\.js$/.test(name));
if (!polyfill) throw new Error('the modulepreload polyfill was not found in dist/assets.');
const assets = new Set([...referenced, ...cssReference, `/assets/${stylesheet}`, `/assets/${polyfill}`]);
for (const name of assetNames) {
  cpSync(join(dist, 'assets', name), join(outDir, 'assets', name));
  assets.add(`/assets/${name}`);
}

// The stylesheet loads fonts by absolute path; copy the whole font directory so
// nothing 404s on a hosted origin.
for (const file of readdirSync(join(dist, 'fonts'))) {
  cpSync(join(dist, 'fonts', file), join(outDir, 'fonts', file));
}

// A tiny manifest so a reviewer can see exactly what was published and that it
// is simulation-only. It is also what a deployment check can assert against.
// Optional edge Basic Auth, enabled by REVIEW_BASIC_AUTH at the host.
cpSync(join(here, 'middleware.js'), join(outDir, 'middleware.js'));

const manifest = {
  kind: 'sornio-r29-review-static',
  synthetic: true,
  entry: 'review.html',
  edgeProtection: 'optional HTTP Basic Auth (REVIEW_BASIC_AUTH=1)',
  assets: [...assets].sort(),
  fonts: readdirSync(join(outDir, 'fonts')).sort(),
  note: 'Browser simulation of the shared desktop frontend. Not the installed Windows application, not SQLCipher, not native evidence.',
};
writeFileSync(join(outDir, 'review-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// The deployment root must serve the review page at `/` as well as at
// /review.html, without publishing the native shell.
writeFileSync(join(outDir, 'vercel.json'), JSON.stringify({
  $schema: 'https://openapi.vercel.sh/vercel.json',
  cleanUrls: false,
  trailingSlash: false,
  headers: [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Content-Security-Policy', value: "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    },
  ],
  rewrites: [{ source: '/', destination: '/review.html' }],
}, null, 2));

console.log(`review-dist written: ${assets.size} assets, ${manifest.fonts.length} fonts, review.html at / and /review.html`);
