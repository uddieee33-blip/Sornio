import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const paths = execFileSync('git', ['ls-files', '-co', '--exclude-standard'],{encoding:'utf8'}).split('\n').filter(Boolean);
const active = paths.filter(p => /^(app\/|components\/|lib\/|locales\/|public\/locales\/|\.github\/workflows\/|proxy\.ts$|\.env\.example$)/.test(p) && fs.existsSync(p) && fs.statSync(p).isFile());
for (const p of active) assert.doesNotMatch(fs.readFileSync(p,'utf8'), /supabase/i, p);
assert.equal(paths.some(p => /^(supabase|lib\/supabase)\//.test(p) && fs.existsSync(p)), false);
const pkg = JSON.parse(fs.readFileSync('package.json','utf8'));
for (const name of Object.keys({...pkg.dependencies,...pkg.devDependencies})) assert.doesNotMatch(name,/supabase/i);
const lock = JSON.parse(fs.readFileSync('package-lock.json','utf8'));
for (const name of Object.keys(lock.packages)) {
  if (/supabase/i.test(name)) assert.equal(name,'node_modules/@neon/auth/node_modules/@supabase/auth-js','only the pinned official Neon SDK internal dependency is allowed');
}
console.log('Neon-only active source and dependency guard passed.');
