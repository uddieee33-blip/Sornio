#!/usr/bin/env node

/**
 * Neon staging configuration preflight — shape only, never values.
 *
 * Run before any staging deployment is attempted:
 * `npm run verify:neon:staging-config`
 *
 * It reads the documented environment (shell env or `process.env`), runs the
 * same pure validator `lib/neon/hosted.ts` enforces at request time plus the
 * staging-only checks (session secret, HTTPS app URL, hosted mode), and
 * prints check names with pass/fail — never secrets or URLs. Exit 1 means
 * "do not deploy yet"; it can never mean "the provider works", because this
 * script makes no network calls and touches no database.
 *
 * With `--local` it validates the local-development shape instead (the
 * localhost app URL is acceptable, hosted mode is not required).
 */
import { validateNeonStagingConfig } from '../lib/neon/staging-config.mjs';

const report = validateNeonStagingConfig(process.env, {
  requireStaging: !process.argv.includes('--local'),
});

for (const check of report.checks) {
  console.log(`${check.ok ? 'ok  ' : 'FAIL'}  ${check.name} (${check.severity})`);
}
for (const [flag, enabled] of Object.entries(report.flags)) {
  console.log(`info  SORNIO_NEON_${flag.toUpperCase()}_ENABLED ${enabled ? 'on' : 'off'}`);
}
console.log(report.ok
  ? 'Neon staging configuration shape is complete. This proves shape only — no provider, database or account-holder evidence.'
  : 'Configuration shape is incomplete. Fill the FAIL lines in the staging environment; do not deploy until this passes.');
process.exit(report.ok ? 0 : 1);
