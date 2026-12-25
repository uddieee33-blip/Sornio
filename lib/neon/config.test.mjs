import assert from 'node:assert/strict';
import test from 'node:test';
import { neonApiAllowed, isNeonHosted } from './config.ts';
test('production always selects Neon and development demo requires no hosted selection', () => {
  const prior = process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE, priorEnv = process.env.NODE_ENV;
  try {
    delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
    process.env.NODE_ENV = 'development';
    assert.equal(isNeonHosted(), false);
    process.env.NODE_ENV = 'production';
    assert.equal(isNeonHosted(), true);
    process.env.NODE_ENV = 'development';
    process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = 'neon';
    assert.equal(isNeonHosted(), true);
  } finally {
    if (priorEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = priorEnv;
    if (prior === undefined) delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
    else process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = prior;
  }
});
test('only staged read and session endpoints are permitted', () => {
  for (const route of ['/api/profile','/api/sync','/api/subscription']) {
    assert.equal(neonApiAllowed(route, 'GET'), true);
    for (const method of ['POST','PUT','DELETE','PATCH']) assert.equal(neonApiAllowed(route, method), false);
  }
  for (const route of ['/api/team','/api/master','/api/platform/keys','/api/portal','/api/unknown']) {
    for (const method of ['GET','POST','PUT','DELETE','PATCH']) assert.equal(neonApiAllowed(route, method), false);
  }
  for (const route of ['/api/auth/step-up','/api/auth/reset','/api/auth/password']) {
    assert.equal(neonApiAllowed(route, 'POST'), true);
    for (const method of ['GET','PUT','DELETE','PATCH']) assert.equal(neonApiAllowed(route, method), false);
  }
  for (const method of ['GET','POST','DELETE']) assert.equal(neonApiAllowed('/api/auth/session', method), true);
  assert.equal(neonApiAllowed('/api/auth/callback','GET'),true);
  assert.equal(neonApiAllowed('/api/auth/callback','POST'),false);
});

test('write switch only exposes the three intended mutations; destructive reset stays locked', () => {
  const priorMode=process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE, priorFlag=process.env.SORNIO_NEON_WRITES_ENABLED;
  try {
    process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE='neon';
    process.env.SORNIO_NEON_WRITES_ENABLED='1';
    for (const [route,method] of [['/api/profile','PUT'],['/api/sync','POST'],['/api/subscription','POST']]) assert.equal(neonApiAllowed(route, method),true);
    for (const [route,method] of [['/api/profile','DELETE'],['/api/sync','DELETE'],['/api/team','POST'],['/api/platform/keys','POST']]) assert.equal(neonApiAllowed(route,method),false);
    delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE;
    assert.equal(neonApiAllowed('/api/profile','PUT'),false);
  } finally {
    if (priorMode===undefined) delete process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE; else process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE=priorMode;
    if (priorFlag===undefined) delete process.env.SORNIO_NEON_WRITES_ENABLED; else process.env.SORNIO_NEON_WRITES_ENABLED=priorFlag;
  }
});

test('team access requires separate qualification; invitations are never enabled', () => {
  const prior={...process.env};
  try {
    process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE='neon';
    delete process.env.SORNIO_NEON_WRITES_ENABLED;
    process.env.SORNIO_NEON_TEAM_ENABLED='1';
    assert.equal(neonApiAllowed('/api/team','GET'),true);
    assert.equal(neonApiAllowed('/api/team','POST'),false);
    process.env.SORNIO_NEON_WRITES_ENABLED='1';
    assert.equal(neonApiAllowed('/api/team','POST'),true);
    assert.equal(neonApiAllowed('/api/team/redeem','POST'),false);
    assert.equal(neonApiAllowed('/api/team','DELETE'),false);
    delete process.env.SORNIO_NEON_TEAM_ENABLED;
    assert.equal(neonApiAllowed('/api/team','GET'),false);
    assert.equal(neonApiAllowed('/api/team','POST'),false);
  } finally { for(const key of ['NEXT_PUBLIC_SORNIO_HOSTED_MODE','SORNIO_NEON_WRITES_ENABLED','SORNIO_NEON_TEAM_ENABLED']) {
    if(prior[key]===undefined) delete process.env[key]; else process.env[key]=prior[key];
  }}
});
