/** Hosted invitations and roster mutations are intentionally unavailable in this stage. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { neonApiAllowed } from '../lib/neon/config.ts';
process.env.NEXT_PUBLIC_SORNIO_HOSTED_MODE = 'neon';
process.env.SORNIO_NEON_WRITES_ENABLED = '1';
for (const route of ['/api/team','/api/team/redeem','/api/platform/keys']) {
  for (const method of ['GET','POST','PATCH','PUT','DELETE']) assert.equal(neonApiAllowed(route,method),false);
  assert.match(readFileSync('app'+route+'/route.ts','utf8'), /hostedOperationUnavailable/);
}
assert.match(readFileSync('lib/neon/unavailable.ts','utf8'), /status: 503/);
console.log('Unqualified hosted team and key operations fail closed.');
