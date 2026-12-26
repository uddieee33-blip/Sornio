# F01.1 — preservation, integration, and readiness report

- **Date:** 2026-12-25 (UTC)
- **Delivery branch:** `arena/e3fec14f-sornio`
- **Original base:** `31e7103e4ca7185927ced907631ed80013afdcef`
- **R34.8 comparison head:** `9572279b056c96c2efcb9b8da70c1c0b747c4c61`
- **Evidence:** [`artifacts/f01-review/README.md`](../../artifacts/f01-review/README.md), [`verification-summary.json`](../../artifacts/f01-review/verification-summary.json), [`integration-rehearsal.json`](../../artifacts/f01-review/integration-rehearsal.json), and [`tooling-reproducibility.json`](../../artifacts/f01-review/tooling-reproducibility.json)

1. **Continuity and scope were preserved.** The current dedicated branch remains based on `31e7103`; PR #265 is an open draft at `9572279`, diverged from the merge base `877a3c9` by 9 ahead/1 behind. The original F01 and R34.8 workstreams were not reset, overwritten, force-pushed, merged, or used as a deployment target. F02 was not started.

2. **Reviewed F01 behavior remains present.** The fabricated-trend removal, dashboard `businessDate`, accurate ledger presentation, product disclosure and direct-add navigation, responsive accessible table scrolling, Gurmukhi fallback, keyboard behavior, localization pruning, and skill notices are retained. `lib/trend.ts` remains deleted and the dashboard no longer imports it.

3. **Evidence was retained and cleaned without manufacturing results.** The focused JSON and eight PNG captures remain; PNG signatures/dimensions and JSON parsing were checked. Credentials, session values, temporary tooling, generated logs, and browser binaries are not deliverables. Synthetic captures are labeled as such, and the missing `verification-summary.json` reference is now backed by a real summary.

4. **Existing skills were reviewed without reinstallation.** The five scoped skill file comparisons remain 89/89, 76/76, 2/2, 2/2, and 6/6. The static Python audit remains recorded, and no unreviewed script was executed. The complete pinned `vercel-labs/agent-skills` tree has 479 entries but no LICENSE/NOTICE/COPYING file or copyright attribution; the React license gap remains open, with no invented attribution and no further reliance on that material.

5. **Temporary tooling provenance and security were audited.** Node `24.24.0` came from the direct `node-linux-x64` package rather than the wrapper with a preinstall script. Playwright `1.62.1` and `@sparticuz/chromium` `158.0.1` were installed with `--ignore-scripts`; no install/postinstall lifecycle scripts were found. Wrapper license notices were inspected, but bundled Chromium/third-party redistribution clearance is incomplete, so tooling remains local-only and outside Git. No additional expenditure or hosted service was used.

6. **Chromium reproduction is explicit.** The record distinguishes package `158.0.1` from binary `Chromium 158.0.8127.0`, and retains npm integrity values, compressed-archive SHA-256 values, extracted-binary SHA-256, the `/tmp/al2023/lib` library path, extraction command, launch arguments, and acceptance-command template. Repository manifests and lockfiles were not changed.

7. **The React hydration warning was root-caused and fixed in the test harness.** Playwright's default screenshot caret hiding temporarily writes `caret-color: transparent` onto inputs during streamed hydration. All eight screenshot calls now use `caret: "initial"`; no product warning suppression or UI change was made. The instrumented rerun and fresh original/combined probes had no hydration warnings.

8. **The other warnings were separated honestly.** Clean original and combined logs and fresh `/install` probes did not reproduce the former destination-stream warning. The subscription 503 was confirmed by response body as the intentional activation-disabled refusal when `DUKAANOS_ACTIVATION_SECRET` is absent. Node 24's `MODULE_TYPELESS_PACKAGE_JSON` performance warning for `tailwind.config.ts` and `lib/neon/config.ts` remains documented rather than suppressed or hidden by a package-wide module change.

9. **Original-F01 Node 24 checks passed independently.** Typecheck, ESLint, web/desktop i18n, production build, and full `npm run verify` exited 0, including 31 Neon tests and 245 replication checks. The original working-tree browser acceptance passed all eight portals, responsive pages, modal focus, subscription transitions, and Growth entitlement journeys. These results are not attributed to the combined tree or to PR #265's historical claims.

10. **R34.8 integration was rehearsed only in a disposable detached worktree.** At `9572279`, the complete F01 patch passed `git apply --check` and `git apply`, with no text conflicts or conflict markers. R34.8's 16 changed paths had no overlap with F01's tracked paths. The migration `0010_customer_tenant_lookup_index.sql`, staging configuration/tests, package scripts, and billing/auth changes were preserved while F01's trend deletion and locale pruning were applied explicitly.

11. **Combined-tree checks passed separately.** The rehearsal installed 447 packages with Node 24 and `--ignore-scripts`; typecheck, ESLint, both i18n checks, production build, and full verification passed, including 40 Neon tests and 245 replication checks. Combined browser acceptance and fresh `/subscription`/`/install` probes passed. Real PostgreSQL replication was not run without a database URL, and the staging preflight failed closed on missing configuration; neither is claimed as a pass.

12. **Readiness remains NO-GO.** F01.1 changes are committed on `arena/e3fec14f-sornio` and pushed only to that dedicated branch; PR #265 was not updated and there was no merge into `main`, deployment, production database change, infrastructure modification, force-push, or F02 implementation. Human visual/native linguistic review, real assistive technology, React license clearance, real-PostgreSQL/staging qualification, physical native/signing checks, and other external release gates remain pending.
