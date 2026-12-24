/** Team route qualification is independent of pre-existing write enablement. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { neonApiAllowed } from '../lib/neon/config.ts';
process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = 'neon';
process.env.SORNIO_NEON_WRITES_ENABLED = '1';
delete process.env.SORNIO_NEON_TEAM_ENABLED;
for (const route of ['/api/team','/api/team/redeem','/api/platform/keys']) {
  for (const method of ['GET','POST','PATCH','PUT','DELETE']) assert.equal(neonApiAllowed(route,method),false);
  assert.match(readFileSync('app'+route+'/route.ts','utf8'), /hostedOperationUnavailable/);
}
process.env.SORNIO_NEON_TEAM_ENABLED='1';
assert.equal(neonApiAllowed('/api/team','GET'),true);
assert.equal(neonApiAllowed('/api/team','POST'),true);
assert.equal(neonApiAllowed('/api/team/redeem','POST'),false);
assert.equal(neonApiAllowed('/api/platform/keys','POST'),false);
const team=readFileSync('app/api/team/route.ts','utf8');
assert.match(team, /!isNeonHosted\(\) \|\| !neonTeamEnabled\(\) \|\| !neonWritesEnabled\(\)/);
assert.match(team, /hasFreshStepUp\(identity.userId\)/);
assert.match(team, /identity.role !== 'owner'/);
assert.match(team, /body.action === 'invite' \|\| body.action === 'revoke'/);
assert.match(readFileSync('lib/neon/unavailable.ts','utf8'), /status: 503/);
console.log('Team access has independent gates and owner/proof checks; unported operations remain closed.');
