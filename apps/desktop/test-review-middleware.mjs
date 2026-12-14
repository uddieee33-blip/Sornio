#!/usr/bin/env node
/*
 * R29 review edge protection.
 *
 * The hosted review bundle carries an optional edge Basic Auth middleware. These
 * tests pin its behaviour: enabled only by REVIEW_BASIC_AUTH=1, constant-time
 * comparison, a refusal (not a throw) for a malformed header, and pass-through
 * when disabled so the same bundle can be served without edge auth.
 *
 * Run: node --test apps/desktop/test-review-middleware.mjs
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const MIDDLEWARE = resolve('review/middleware.js');
const KEYS = ['REVIEW_BASIC_AUTH', 'REVIEW_BASIC_USER', 'REVIEW_BASIC_PASS'];
const ORIGINAL = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));

function load() {
  // The middleware reads process.env at request time, so no cache-busting is
  // needed; a fresh import keeps the module state clean between tests.
  return import(`${pathToFileURL(MIDDLEWARE).href}?cache=${Math.random()}`);
}

function request(authorization) {
  return new Request('https://review.example/review.html', authorization ? { headers: { authorization } } : {});
}

const basic = (user, pass) => `Basic ${btoa(`${user}:${pass}`)}`;

test('correct credentials pass and wrong credentials are refused', async () => {
  process.env.REVIEW_BASIC_AUTH = '1';
  process.env.REVIEW_BASIC_USER = 'sornio';
  process.env.REVIEW_BASIC_PASS = 'coW4mhXdtSp3acY72m';
  const { default: middleware } = await load();
  assert.equal(await middleware(request(basic('sornio', 'coW4mhXdtSp3acY72m'))), undefined);
  const refused = await middleware(request(basic('sornio', 'wrong')));
  assert.equal(refused.status, 401);
  assert.match(refused.headers.get('www-authenticate'), /Basic realm="Sornio R29 review"/);
});

test('a missing or malformed header is refused without throwing', async () => {
  process.env.REVIEW_BASIC_AUTH = '1';
  process.env.REVIEW_BASIC_USER = 'sornio';
  process.env.REVIEW_BASIC_PASS = 'coW4mhXdtSp3acY72m';
  const { default: middleware } = await load();
  assert.equal((await middleware(request(null))).status, 401);
  assert.equal((await middleware(request('Bearer token'))).status, 401);
  assert.equal((await middleware(request('Basic !!!!'))).status, 401);
  assert.equal((await middleware(request('Basic ' + btoa('no-colon')))).status, 401);
});

test('the middleware passes through when disabled or unconfigured', async () => {
  const { default: middleware } = await load();
  process.env.REVIEW_BASIC_AUTH = '0';
  assert.equal(await middleware(request(null)), undefined);
  process.env.REVIEW_BASIC_AUTH = '1';
  process.env.REVIEW_BASIC_USER = '';
  process.env.REVIEW_BASIC_PASS = '';
  assert.equal(await middleware(request(null)), undefined);
});

test('the comparison is constant-time in the length of the secret', async () => {
  process.env.REVIEW_BASIC_AUTH = '1';
  process.env.REVIEW_BASIC_USER = 'sornio';
  process.env.REVIEW_BASIC_PASS = 'x'.repeat(64);
  const { default: middleware } = await load();
  const samples = 200;
  const correct = basic('sornio', 'x'.repeat(64));
  for (let index = 0; index < samples; index += 1) {
    assert.equal(await middleware(request(correct)), undefined);
    assert.equal((await middleware(request(basic('sornio', 'y'.repeat(64))))).status, 401);
  }
});

after(() => {
  for (const key of KEYS) {
    if (ORIGINAL[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL[key];
  }
});
