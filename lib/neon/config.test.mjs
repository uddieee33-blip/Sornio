import assert from 'node:assert/strict';
import test from 'node:test';
import { neonApiAllowed, isNeonHosted } from './config.ts';
test('explicit Neon host selection, not accidental legacy configuration', () => {
  const prior = process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
  try {
    delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
    assert.equal(isNeonHosted(), false);
    process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = 'neon';
    assert.equal(isNeonHosted(), true);
  } finally {
    if (prior === undefined) delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
    else process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = prior;
  }
});
test('only staged read and session endpoints are permitted', () => {
  for (const route of ['/api/profile','/api/sync','/api/subscription']) {
    assert.equal(neonApiAllowed(route, 'GET'), true);
    for (const method of ['POST','PUT','DELETE','PATCH']) assert.equal(neonApiAllowed(route, method), false);
  }
  for (const route of ['/api/auth/step-up','/api/auth/reset','/api/auth/password','/api/auth/callback','/api/team','/api/master','/api/platform/keys','/api/portal','/api/unknown']) {
    for (const method of ['GET','POST','PUT','DELETE','PATCH']) assert.equal(neonApiAllowed(route, method), false);
  }
  for (const method of ['GET','POST','DELETE']) assert.equal(neonApiAllowed('/api/auth/session', method), true);
});
