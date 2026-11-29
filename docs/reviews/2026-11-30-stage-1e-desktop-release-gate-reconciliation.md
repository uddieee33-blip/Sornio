# Stage 1E — Desktop Release Gate Reconciliation & Windows Native Acceptance

**Date:** 2026-11-30 (Europe/UTC; branch timestamps 2026-11-29 UTC)
**Repository:** https://github.com/uddieee33-blip/Sornio
**Branch:** `arena/ba287d8e-sornio` — HEAD at report time `43c41d0327182d929420fb7cda4b4c373a7a21ec` (`43c41d0`) — PR #205 OPEN, **DRAFT**, base `main` (`1cc5c798d1eada9a16463213b0776c01e99d36f9`)
**Authorized scope:** read-only investigation + this documentation. No application code, test, harness, workflow, branch-protection, or PR-status changes were made by this stage. PR #205 is not merged. Nothing is claimed for physical Windows hardware.
**Evidence classes used:** VERIFIED (reproduced/observed this session or unambiguous CI artifacts), PARTIALLY VERIFIED (bounded/qualified evidence), NOT VERIFIED (no evidence), BLOCKED (prevents a gate claim now), NOT APPLICABLE (outside this product/release).

**Framing decision up front (the thesis of this report):** Sornio is an offline-first Windows desktop product (Tauri + Rust + SQLCipher), not a web application. The browser acceptance lane proves things about the **Next.js web build**; it does not launch, install, or exercise the Tauri product. A green browser run must never be read as native Windows acceptance, and a red one must never be read as product failure. Neither belief is supported by any artifact in this repository. The real release evidence for the product is the Windows lane (installer + offline lifecycle on `windows-latest`), the Rust native suite (debug+release on Windows and Ubuntu), and — completely absent today — physical hardware and shop acceptance.

---

## 1. Executive summary

1. **Browser acceptance does not gate PR #205 and is not a desktop release gate.** `main` has **no required status checks** — the only active ruleset (`Uddieee`, id `24486631`) enforces `deletion` and `non_fast_forward` only; branch protection is off; no PR review is required. [VERIFIED] The browser lane's mergeState signal (`UNSTABLE`) is informational, never enforced at the repository level.
2. **The browser lane cannot prove, and does not touch, the Sornio product**: no Tauri shell, no WebView2, no NSIS installer, no Windows Credential Manager, no SQLCipher, no offline-firewall path, no filesystem persistence, no hardware. It drives a headless chromium against `next start` on a Next.js production build with seeded browser-localStorage fixtures. [VERIFIED]
3. **What IS verified about the product** (all on GitHub-hosted `windows-latest`, cloud — never physical hardware): Windows release+debug Rust suites green; NSIS installer builds; silent install; **outbound-firewalled installed-app launch (fully offline) passes**; stopped-data snapshot; uninstall preserves data; same-version reinstall; vault reopen with original credentials; final uninstall preserves data; SHA-256 provenance manifest; screenshots. [VERIFIED at `51d11b6`, `7446bb5`, `77253f7`, `ac403f2`, `43c41d0` — §8]
4. **What remains unproven**: upgrades from a previous version (same-version reinstall only), offline install on a WebView2-runtime-absent machine, physical printer/scanner/cash-drawer behavior, hard power-cut durability on real hardware, Windows 10/11 hardware matrix, localization rendering on Windows fonts, any financial/shop pilot. [NOT VERIFIED]
5. **PR #205 is suitable for owner review** — it repairs real, evidence-backed failures (stale fixtures, fail-closed workflow exit codes, Windows Perl/OpenSSL) and adds fail-closed Windows durability and restore verification. It is **not** suitable to merge until the owner records D1–D6 decisions (§13), primarily the browser-lane policy decision. [VERIFIED / owner decision BLOCKED]
6. **Recommended next milestone** is not "make the browser test green." It is a **physical Windows hardware pilot gate** (§14), with a separately owner-authorized, one-line browser readiness fix so the supplementary lane stops generating noise. [Owner decision BLOCKED]

---

## 2. Live repository baseline (verified 2026-11-30, this session)

| Fact | Value | Class |
|---|---|---|
| Repo | `github.com/uddieee33-blip/Sornio` | fact |
| Current branch | `arena/ba287d8e-sornio`; tracking `origin/arena/ba287d8e-sornio`; working tree **clean** | VERIFIED |
| HEAD | `43c41d0327182d929420fb7cda4b4c373a7a21ec` (`43c41d0`) — *do not trust older SHAs; re-verified live* | VERIFIED |
| `origin/main` / merge-base | `1cc5c798d1eada9a16463213b0776c01e99d36f9` (PR #145 merge) | VERIFIED |
| PR #205 | OPEN, **DRAFT**, mergeable=MERGEABLE, `mergeStateStatus=UNSTABLE` (local-windows was pending at query time; **completed success** by report time), `reviewDecision` empty, 81 commits, **88 files**, +7706/−661 | VERIFIED |
| PR title | `Stage 2+3: fail-closed restore verifier + discounts (DRAFT — repaired CI is genuinely red: Windows 34 test failures; …)` — **stale**: all named failures were root-caused and repaired; the title now misdescribes the branch | VERIFIED (observation) |
| Branch protection | `main`: `protected=false`; `required_status_checks=null`; `required_pull_request_reviews=null`; `enforce_admins=null` | VERIFIED (API) |
| Rulesets | one active — id `24486631`, name `Uddieee`, rules: `deletion`, `non_fast_forward`; no status-check rule, no review rule, no bypass actors; created 2026-10-05 | VERIFIED (API) |
| Protection detail endpoint | `403 Resource not accessible by integration` (needs admin scope; the branch-level `protected=false` above is authoritative for merges) | VERIFIED (limitation noted) |
| Supabase Preview | always `skipped` on this branch | VERIFIED (check runs) |
| CI at HEAD `43c41d0` (docs-only delta vs `77253f7`) | Lint/types/build `141495058786` ✔ (run `46310338411`); Dependency audit `141495059217` ✔; Real PostgreSQL `141495058907` ✔ (run `46310338433`); browser `141495058746` ✔ (run `46310338417`); local-windows `141495059004` ✔ (run `46310338410`); Supabase Preview skipped | VERIFIED |
| Windows run at HEAD | completed **success** at 2026-11-29 ~21:45 UTC; steps: fmt ✔, Strawberry-Perl guard ✔, release tests ✔, debug tests ✔, aggregation gate ✔, installer build ✔, offline-firewall lifecycle acceptance ✔, evidence verification ✔, artifacts ✔ | VERIFIED |
| Browser run at HEAD | completed **success** 21:07→~21:2x — the lane is 6 green / 5 red across 2026-11-29 (11 runs); flipping on `networkidle` timing only | VERIFIED |

---

## 3. Sornio architecture and the product acceptance model

**Architecture (actual, verified against the tree):**

```
┌─ Next.js 16 web frontend (React + TypeScript, app/, components/, lib/)
│    web console (browser-hosted UX shell; also served by `next start`)
├─ apps/desktop — the product: Tauri 2 shell (Rust + WebView2)
│    └─ src-tauri/src/main.rs — command surface over the native Workspace
│    └─ bundle: NSIS current-user installer, WebView2 offlineInstaller,
│       productName "Sornio Local Review", identifier com.sornio.localreview
├─ packages/local-store — the native core (Rust): SQLCipher (AES-256) store,
│    identity/roles, billing, payments (cash/upi/card/credit), customers,
│    catalog/inventory, recovery (backup/restore with fail-closed checks),
│    LAN authority, replication outbox
├─ packages/business-domain — exact-decimal invoice math (paise integers)
└─ Supabase (optional, hosted) — never required to boot, bill, or restore
```

**What "product ready" means for Sornio (the acceptance model this review applies):**

- **L0 Static / build** — lint, both type compilers (tsc + tsgo), i18n catalogue verification, Next build reproducibility, dependency audits. [web-scale evidence only]
- **L1 Web E2E (supplementary)** — browser renders the web console, navigates, modals trap focus, plan cookies are signed/enforced server-side. [supplementary, never release proof]
- **L2 Native unit/integration (Rust)** — financial invariants, migrations, backup/restore, concurrency, crash-subprocess recovery, date boundaries. Runs debug+release on Ubuntu and Windows. [engineering acceptance]
- **L3 Desktop-UI checks (Linux bridge)** — React UI ⇄ real Rust `cashier_review_bridge` over stdio JSON-RPC, headless chromium, Ubuntu. [engineering integration evidence]
- **L4 Windows cloud acceptance** — `windows-latest`: compile, NSIS installer, **offline-firewall installed-app lifecycle**, artifact evidence contract (SHA-256, screenshots, Authenticode observation). [engineering acceptance, same-version, ephemeral]
- **L5 Physical acceptance** — real Windows PCs, printers, scanners, power, staff procedures. [none exists — BLOCKED]
- **L6 Financial/shop pilot** — supervised real sales. [explicitly blocked by `check-windows-evidence.py`: `consumerPilotDecision: 'blocked'`] [BLOCKED BY DESIGN]

A gate is only as strong as its level. Nothing in L0–L4 substitutes for L5/L6. Conversely, L5's absence does not impugn L2/L4 — it scopes them.

---

## 4. Browser workflow forensic analysis (Stage 1E §2)

**Workflow:** `.github/workflows/workspace-browser.yml` — name *Workspace browser review*. Trigger: `pull_request` to `main` and named integration branches, `paths:` limited to `app/**`, `components/**`, `apps/desktop/**`, `packages/business-domain/**`, `packages/local-store/**`, `scripts/verify-workspace-browser.cjs`, the workflow itself; plus `workflow_dispatch`. Runner: `ubuntu-latest`, timeout 30 min.

**Execution path (exact):**

1. `actions/checkout` + `setup-node` v24 (cache npm) + Rust stable + `rust-cache` (`packages/local-store`).
2. **fmt gate** (annotated, aggregated).
3. **Rust test gate** — `cargo test --all-targets` debug **and** `--release`, with failure annotations and an `if: always()` aggregation step. [This is real engineering evidence — for Rust, not for the browser.]
4. Build `cashier_review_bridge` (debug) + `check-native-scale.py` synthetic scale recovery verify.
5. `npm ci` → `npm run build` (Next production build).
6. Install **Playwright 1.62.1** into `$RUNNER_TEMP` (no package lock), download its bundled **chromium** (`--with-deps`). Browser version = Playwright 1.62.1's pinned chromium build; not a pinned system Chrome.
7. Start `npm run start` (Next **production** server on 127.0.0.1:3000), wait for `/api/health`, run `node scripts/verify-workspace-browser.cjs` with `NODE_PATH`=the isolated playwright install.
8. Then build + dev-serve `apps/desktop` on 127.0.0.1:1420 and run the twelve `check-*.cjs` review checks with the same chromium.
9. Upload screenshots/logs as `Sornio-workspace-review` artifact (7-day retention).

**What `verify-workspace-browser.cjs` does (the failing step):**

- Mints a local session cookie itself: HMAC-SHA256 over a base64url payload (`tenantId/userId 'local_theme_review'`, role `owner`, 1h expiry), signed with the workflow-only secret `sornio-local-browser-review-only-2026`. Never a hosted session; `DUKAANOS_SESSION_SECRET` is labeled CI-only in the YAML.
- Sets `dukaan.session`, `dukaan.portal`, `dukaan.look` cookies + a **seeded localStorage fixture** (`encrypted:false`, empty products, demo profile) — the page's "database" in this test is browser-localStorage. No SQLCipher, no Rust, no Tauri, no filesystem persistence.
- Visits `/home` across 8 portals × {monsoon|graphite} × {1440|390} px, then 4 widths × {`/customers`,`/products`,`/billing/new`}, asserts `.console-workspace` visible, exact redirect equality, horizontal overflow ≤ 1px, zero `pageerror`s, and full-page screenshots.
- Exercises the **Import CSV** dialog (native `<dialog>` modality, 15× Tab / Shift+Tab containment, Escape, focus return to trigger).
- Runs a signed **subscription** flow: free→growth (signed plan cookie), cancel-to-Starter review keeping Growth, invalid activation key refused server-side (`POST /api/subscription` ≥ 400), assertions on `record.planId` via `/api/subscription`. This exercises **real server-side code** (the plan cookie is HMAC-sealed; there is no mock of the billing logic) — in local-first mode (Supabase unconfigured in CI), which is a supported product mode.
- Asserts no download link exists before a release URL is configured; public marketing pages fit viewport.

**Precise answers:**

| Question | Answer | Class |
|---|---|---|
| Does it launch the Tauri application? | **No.** | VERIFIED |
| Does it use a browser-hosted dev server? | It uses a **production** `next start` build (not `next dev`); desktop checks use `vite dev` on :1420. Neither is the Tauri shell (`tauri dev`/`.exe`). | VERIFIED |
| Mocked or real backend? | Real Next.js server-side routes; the data layer is a browser-localStorage fixture. The subscription logic is real, server-side, HMAC-cookie based. **No mocks of the web backend; no native backend at all.** | VERIFIED |
| Is Rust compiled? | Yes — fmt gate, `cargo test` debug+release, bridge build, native-scale verify. [But Rust never talks to the browser test.] | VERIFIED |
| Real SQLite/SQLCipher used? | **No** — not by the browser acceptance step. (The 10 bridged desktop checks *do* exercise the real SQLCipher store via `cashier_review_bridge`, on Linux.) | VERIFIED |
| Native Windows functionality? | **None.** No WebView2, no Credential Manager, no NSIS, no firewall-isolated offline launch, no Windows fonts/driver stack. | VERIFIED |
| Validates frontend behavior only? | For the browser step: **yes**, plus server-side plan API semantics. The 12 desktop checks in the same job extend it to real-Rust integration (10/12) and in-page UI stubs (2/12). | VERIFIED |
| Duplicates other coverage? | Web-navigation/modal/subscription E2E is **unique to this lane** (no other lane covers web UI). Rust coverage duplicates nothing. Desktop-bridge checks partially overlap L2 but at UI+integration level. | VERIFIED |
| Browser version | Playwright 1.62.1 bundled chromium (unpinned system build) | VERIFIED |

**What the browser lane proves:** the Next.js production console builds, serves, renders every portal/theme/width without exceptions or layout overflow; the Import-CSV dialog is a real modal with correct focus containment and focus return; server-side plan state transitions (choose/cancel/activate-key) are enforced by signed cookies with no client-side bypass; the public pages and the install page render correctly. **What it cannot prove:** anything about the Tauri/Windows product, its installer, offline behavior, persistence, data safety, money correctness (Rust gates own that), hardware, or shop usability. [VERIFIED]

**Runtime behavior 2026-11-29:** the lane alternated red (17:13, 17:27, 17:34, 18:39, 20:37 — identical `page.goto /products networkidle 30000ms` signature, healthy `next start` logs) and green (13:30, 13:47, 14:11, 19:20, 19:33, 21:07/43c41d0). Cause classification remains: **B (harness readiness model) primary, A (runner/network variance) unexcluded; C (app defect) excluded** (byte-identical code across red/green; all prior routes pass; no request errors). [VERIFIED for signature; PARTIALLY VERIFIED for attribution — no request traces obtainable]

---

## 5. Complete CI classification (Stage 1E §3)

Categories: **A** core engineering gates · **B** Windows desktop acceptance · **C** supplementary frontend acceptance · **D** platform-specific (Android/mobile) · **T** tooling/maintenance (not a gate).

| Workflow | Triggers / runner | What it actually tests | Actual product relevance | Release classification |
|---|---|---|---|---|
| `ci.yml` — **CI** | push `main` + PRs to named branches; `ubuntu-latest` | Lint; tsc + tsgo typechecks; `verify` (blueprints/theme/security/i18n catalogues); Next production build; `npm audit --audit-level=high` (root + desktop); `cargo audit` (both native lockfiles) | Web build reproducibility + dependency hygiene; i18n anti-drift. Not native code. | **A** — engineering gate (web scope). Keep. |
| `windows-local.yml` — **Windows local workspace** | PRs to named branches; `windows-latest`; timeout 120 min | fmt; Strawberry-Perl guard (fail-closed); **Rust tests release+debug** (both must pass, independent); aggregation gate; NSIS installer build (`tauri build --bundles nsis`, offline WebView2); native scale fixture; ciphertext-preservation + evidence-contract helper tests; **installed-app offline lifecycle acceptance** (firewall-block outbound for app+WebView2 → install → launch → snapshot → uninstall-preserves-data → same-version reinstall → vault reopen w/ original credentials → final uninstall); SHA-256 manifest; screenshots; uploads | **The product.** The only lane that installs and runs the actual Windows application offline. | **B** — the Windows engineering acceptance gate. Candidate for required check (§6). Keep. |
| `workspace-browser.yml` — **Workspace browser review** | PRs to named branches (path-filtered); `ubuntu-latest`; 30 min | fmt gate; Rust debug+release tests; bridge build; native-scale verify; Next build; **browser acceptance** (Playwright chromium, L1); 12 desktop UI checks (10 real-Rust-bridge on Linux, 2 in-page UI) | Web console E2E + Linux desktop-UI⇄native integration. Never touches Windows/Tauri/installer. | **A + C** mixed — contains real A (Rust) and the only C (web E2E). **Engineering evidence, not a desktop release gate.** Keep, re-scope (§11). |
| `replication-postgres.yml` — **Replication PostgreSQL** | PRs (path-filtered: `packages/replication-cloud/**`, `packages/local-store/**`, scripts); `ubuntu-latest` + postgres:16 service | Real PostgreSQL ingest races; native SQLCipher outbox export; native envelopes over TLS into PG; ack application to native sidecar | Cloud replication path correctness (optional online sync). Core data-integrity technology. | **A** — specialized core (replication). Keep. |
| `windows-desktop.yml` — **Windows hosted preview (ONLINE ONLY — not the product)** | `workflow_dispatch` **only**; `ubuntu-latest` + `windows-latest` | Builds `desktop/windows` — an **online-only WebView2 shell around the hosted web app**; NavigationTests; Inno Setup packaging; install/uninstall preservation of profile | Not the product; must never be handed to a shop (self-declared, and guarded by `verify-windows-release.mjs`). | **C/D** — explicitly **not a release artifact**; online preview only. Keep manual-only. |
| `android-review.yml` — **Android review package** | PRs (path-filtered `mobile/android/**`); `ubuntu-latest` | `javac`/`java` NavigationPolicyTest; gradle `assembleDebug` + lint; APK artifact | Android companion navigation boundary + build. | **D** — Android acceptance. Keep path-filtered. |
| `mobile.yml` — **Mobile companion** | PRs (path-filtered); `ubuntu-latest` | Companion contracts/types/security; typechecks contracts | Expo/React-Native companion contracts. | **D** — mobile acceptance. Keep path-filtered. |
| `refresh-catalogues.yml` — **Refresh localization catalogues** | push to `fix/i18n-*` review branches; writer: `contents: write` | Regenerates localization catalogues from source | Maintenance bot; never on `main` directly (commits for review) | **T** — tooling. Not a gate. |
| `repair-security-locales.yml` — **Repair dependency and locale catalogues** | `workflow_dispatch` + push to `fix/optional-payments-business-onboarding`; owner-pinned repo/branch | Mechanical dependency/locale repair | Maintenance bot, owner-pinned, inert elsewhere | **T** — tooling. Not a gate. |

**Absent (note honestly):** no iOS/iPadOS workflow; no macOS workflow (product is Windows-first — NOT APPLICABLE by design); no physical-hardware harness (none can exist in CI — §9); no signed-release workflow (Authenticode is *observed*, never *asserted valid* — see §7-F).

**Classification principle applied:** existence of a workflow earns it nothing; green earns it only what its artifacts prove; release significance comes from §3's hierarchy, not from the CI dashboard.

---

## 6. Required checks vs release gates (Stage 1E §4)

**Does browser acceptance block PR #205 via repository branch protection? — NO.** [VERIFIED]

The repository has **zero required checks**: `main` is unprotected; no `required_status_checks`; no required reviews; the single ruleset `Uddieee` (id `24486631`) enforces deletion and non-fast-forward only; `enforce_admins` unset; the protection endpoint requires admin scope this integration does not hold (403), which is why the branch-level `protected=false` flag and the ruleset listing are the authoritative evidence here. Consequences:

- Browser-acceptance red **does not technically block** PR #205 from merging (nor would any other check). The only enforced constraints: no branch deletion, no force-push to `main`.
- `mergeStateStatus=UNSTABLE` is GitHub's informational "some checks not green/pending" hint — not an enforced gate.
- The PR is also **DRAFT**, which blocks merging in the GitHub UI until converted — an owner process choice, not repository law.
- Discipline, not configuration, is what currently prevents merging on red. That is weaker than protection, and worth stating.

**Technical justification analysis** (if a required-check policy were proposed):

- *Browser acceptance as a required check: unjustified for this product today.* It proves web-console behavior only; its 5-of-11 red rate would then hard-block every merge on noise; and — after §4 — it never exercised native code on any run. Its value is caught by *path-filtered, informational* status, or (after an owner-authorized readiness fix) as a meaningful web E2E signal.
- *Windows local workspace as a required check: strongly justified* for any PR touching native code (it is the only installer/lifecycle evidence), accepting its ~20–40 min cost and flake-resistant design (independent release+debug legs, fail-closed aggregation).
- *CI (web) as a required check: justified* for PRs touching web scope; cheap (~4–7 min).
- *Replication PostgreSQL: justified path-filtered* (only when replication paths change).
- No check substitutes for L5/L6 (§3); no green check licenses a consumer pilot.

**Recommended future policy (owner decision, not enacted):** on `main`, require `CI` + `Windows local workspace` (and `Replication PostgreSQL` path-filtered); keep `Workspace browser review` **non-required** until its readiness model is repaired and its flake rate is measured <5% over ≥10 consecutive runs, then re-evaluate; never use it as release proof; add one required approving review if the owner wants process discipline beyond checks. **This stage changed nothing** — no protection, no rulesets, no required checks (§0.7).

**A green browser run must never be presented as native Windows acceptance — and a red one must never be presented as product failure.** Both errors are currently easy to make and both are made in casual traffic (including in earlier stage docs, corrected there).

---

## 7. Windows desktop acceptance matrix (Stage 1E §5-A/D/F)

Levels: L4 = GitHub-hosted `windows-latest` engineering acceptance (cloud). L5 = physical hardware. Legend: ✔ VERIFIED · ◐ PARTIALLY VERIFIED · ✘ NOT VERIFIED · — BLOCKED/NA.

### A. Native application

| Gate | Existing implementation | Tests | Evidence now | Missing | Hardware? |
|---|---|---|---|---|---|
| Compiles on Windows | Rust crate → `tauri build` | fmt + both profiles | ✔ L4 (every head since `51d11b6`) | — | No |
| NSIS installer builds | `tauri build --bundles nsis`, `webviewInstallMode: offlineInstaller` | build step | ✔ L4 | signed consumer installer | No (signing cert) |
| Installed app launches | `check-installer.ps1` → launches installed `sornio-desktop.exe` | L4 offline fixture | ✔ L4 | physical PC matrix | Yes (L5) |
| Starts without internet | outbound firewall rules (app + **all** located WebView2 runtimes) during installed launch | L4 | ✔ L4 (`51d11b6…43c41d0`) | runtime-**absent** offline install | Partial |
| WebView2 dependency handled | offline installer embedded in NSIS; CSP + capability set; `devCsp` dev-only; `object-src 'none'` | config inspection + L4 | ✔ (config+L4); **bootstrapper-free machine UNTESTED** (declared `runtimeAbsentOfflineInstall` in `REQUIRED_UNTESTED`) | L5 runtime-absent install | Yes |
| App restarts | `device::initialize` (Windows Credential Manager) + vault reopen w/ original credentials | Rust "Windows vault and restart behavior" + L4 reopen | ✔ L4/L2 | physical restart | Partial |
| Recovers from unexpected termination | crash-subprocess tests (kill mid-write): inventory, payments, checkout, recovery worker | Rust (debug+release) | ✔ L2/L4 | **installed-app force-kill / power cut on hardware** | Yes (L5) |
| Evidence integrity | SHA-256 manifest (installer/exe/artifact), screenshots PNG-verified, Authenticode **observed** (not asserted), `signedConsumerReleaseVerified:false` hard-coded in verifier | `check-windows-evidence.py` | ✔ L4 | valid Authenticode signature on consumer artifact | No |

### D. Offline operation

| Gate | Evidence | Class |
|---|---|---|
| No mandatory internet (boot, open store, bill) | Outbound-firewalled installed launch + full lifecycle | VERIFIED (L4) |
| Billing without internet | L2 offline tests + L4 lifecycle native checks (billing path executed in installed app) | VERIFIED (L4/L2) |
| Inventory access without internet | same | VERIFIED (L4/L2) |
| Local data persistence | snapshot/byte-compare across uninstall + reinstall | VERIFIED (L4) |
| Restart while offline | vault reopen with original credentials under firewall block | VERIFIED (L4) |
| No accidental cloud dependence | local-first by architecture; Supabase optional; plan cookie HMAC local; sync is outbox-based and degrades silently (`catch(() => null)`) | VERIFIED (design + L2/L4) |
| LAN sync path | outbox → PostgreSQL TLS verified in replication lane; two-machine LAN authority tests in Rust | PARTIALLY VERIFIED (no live 2-PC LAN drill) |

### F. Security and permissions

| Gate | Evidence | Class |
|---|---|---|
| Owner/Manager/Assistant/Cashier roles | `identity` module; `authorization_tests.rs`, `access.rs`; role-scoped command surface in `main.rs` (`AccessStatus`, session-scoped workspace) | VERIFIED (L2) |
| Session/auth behavior | `credential_tests.rs` — incl. restore-between-login-commit-and-session-publication cannot unlock; revocation propagation | VERIFIED (L2) |
| Unauthorized operation rejection | authorization tests; desktop checks assert `locked` for all workspace commands pre-auth; plan-change role gate (owner/manager) server-enforced | VERIFIED (L2/L3/L1) |
| Local DB protection (SQLCipher) | bundled SQLCipher AES-256 vendored OpenSSL; keys via Windows Credential Manager (`device::initialize`, cfg windows); ciphertext-preservation helper test in CI | VERIFIED (L2/L4) |
| Recovery password / backup isolation | backup format v6..v11; wrong-password/wrong-business/tamper refused; fail-closed `financial_verify` | VERIFIED (L2) |
| Audit integrity | immutable audit tables + tests (`recovery_audit_is_immutable…`), actor attribution, local_identity_audit separate sequence | VERIFIED (L2) |
| Physical key extraction resistance | Credential Manager + ciphertext at rest; no TPM/Secure Enclave claim made or tested | NOT VERIFIED (L5) |
| Authenticode-signed release | signature recorded as `NotSigned`/observation only; verifier hard-blocks "signed consumer" claim | BLOCKED (needs cert) |
| Node/TLS supply chain | `cargo audit` + `npm audit --audit-level=high` both green at HEAD | VERIFIED (L0) |

**Hardware column summary:** every L5 item is NOT VERIFIED today; none of L0–L4 can substitute. [BLOCKED — §9]

---

## 8. Financial and database acceptance matrix (Stage 1E §5-B/C)

Rust-native, run debug+release on Ubuntu **and** Windows (Windows legs: L4). 253 `#[test]` functions (6 `#[ignore]` — subprocess crash workers invoked by parent tests, plus 2 replication tests exercised in the PostgreSQL lane).

### B. Financial correctness

| Gate | Implementation | Tests (examples) | Class |
|---|---|---|---|
| Atomic checkout | single transaction: stock + invoice + ledger + audit + outbox | `billing_reliability_tests`, `phase3_reliability_tests` (process-death mid-commit) | VERIFIED (L2/L4) |
| Integer-paise monetary math | `i64` paise; exact-decimal TS mirror (`packages/business-domain`) | property tests; shared contract fixtures (`verify-native-*.mjs`) | VERIFIED (L2/L0) |
| Tax and discount correctness | tax on pre-discount base; discount capped `< subtotal`; revenue nets discount | `billing.rs`; discount fixtures; `date_boundary_tests` | VERIFIED (L2) |
| Mixed tender payments | cash/upi/card/credit parts; parts must sum exactly to total | `payments_tests` (split sales, `CheckoutActive` fence) | VERIFIED (L2) |
| Customer credit | limit with compare-and-swap serialization; repayment proration | `concurrent_credit_limit_never_exceeds_customer_cap` (debt==40000) | VERIFIED (L2) |
| Returns and refunds | proration net of discount; `refund_payable` ledger; process-death retry | `payments_tests` refund matrix; `damaged_return…` recovery test | VERIFIED (L2) |
| Stock consistency | `expected_revision` compare-and-swap; multi-row UPDATE guard (`StatementChangedRows`) | `inventory_recovery_tests` | VERIFIED (L2) |
| Idempotent operations | `operation_id` + `local_*_canceled`/`pending`/`ops` dedupe; `OperationConflict` on replay | `ignored_required_writes_must_abort_the_sale`, replay tests | VERIFIED (L2) |
| Audit history | append-only audit + outbox; `sqlite_sequence` ordering | recovery/audit tests | VERIFIED (L2) |
| **Supplier purchasing / payables** | **No module exists.** `tax_payable`/`refund_payable` are ledger accounts; `lib/business-data.ts` supplier rows are demo data | — | **NOT APPLICABLE / NOT IMPLEMENTED** |
| GST classification / compliance engine | Explicitly not a GST engine (documented in `invoice-calculation.ts`) | — | NOT APPLICABLE (out of scope) |

### C. Database durability

| Gate | Implementation | Tests (examples) | Class |
|---|---|---|---|
| SQLCipher integrity | bundled AES-256 via `bundled-sqlcipher-vendored-openssl` | suite incl. migration from frozen v11 schema | VERIFIED (L2/L4) |
| Schema migrations | versioned `*_schema.sql`; frozen-fixture compare via `canonical_schema` (CRLF-normalized) | `migration_from_frozen_v11_preserves_records_and_rejects_partial_schema_collision` | VERIFIED (L2) |
| Upgrade compatibility | v6→…→v11 paths; internal-name lookalikes & manifest-named triggers distrusted | `legacy_v6_archive…`, `internal_name_lookalikes…` | VERIFIED (L2, archive-level) |
| Backup creation | atomic publish: temp-file flush → `persist_noclobber` rename → parent-directory flush (Unix `fsync`; **Windows `FlushFileBuffers` on `FILE_FLAG_BACKUP_SEMANTICS` handle**) | publish-fault injection tests (flush/rename/dir-sync) | VERIFIED (L2/L4) |
| Backup restoration | preview → swap → `financial_verify` fail-closed (bookkeeping must balance **before** destructive import); business identity match | `restore_refuses_a_financially_broken_archive_swapped_after_preview`, `full_target_database_rolls_restore_back_without_losing_current_data` | VERIFIED (L2/L4) |
| WAL consistency | SQLite WAL; fenced by transaction discipline + single-writer pattern; `sync_parent_directory` for rename durability | implicitly covered by crash tests | PARTIALLY VERIFIED (no `wal_checkpoint` corruption fuzz) |
| Recovery after interruption | committed-bill crash worker; inventory/payment/checkout death tests; `PUBLISH_FAULT` fault points (`#[cfg(test)]` only) | process-death subprocess tests | VERIFIED (L2) |
| Date-boundary correctness | `BUSINESS_DAY_UTC_OFFSET` (UTC+05:30 pinned); `date()` arithmetic; IST boundary regressions | `date_boundary_tests` | VERIFIED (L2) |
| Reconciliation after restart | reopen → committed state identical (`state()` compare across reopen) | `reopened.post_invoice … assert_eq!(state, committed)` style tests across suites | VERIFIED (L2) |
| Power-cut durability (Windows) | `FlushFileBuffers` best effort; docs explicitly disclaim power-loss proof | — | **NOT VERIFIED (hardware)** |
| Windows-created backups on Unix/macOS | `canonical_schema` normalization | migration tests | PARTIALLY VERIFIED |

**Ledger self-check:** `∑ ledger paise == 0` asserted per invoice family (`cash_credit_and_zero_tax_ledgers_are_correct_per_invoice`). [VERIFIED]

---

## 9. Hardware acceptance requirements (Stage 1E §5-E) — all unexecuted

Nothing in this repository can execute these; CI cannot substitute. Classification: BLOCKED (requires physical bench), with the exact physical test spelled out.

| Item | Product support today | Physical acceptance required | Class |
|---|---|---|---|
| USB barcode scanner (keyboard wedge) | Frontend wedge-capture (fast-burst keystroke detection) — implemented, never bench-tested | ₹800-class wedge scanner on the target Windows PC; 10k-scan burst; keyboard coexistence; no double-fire; focus-invisible capture on the sales screen | BLOCKED |
| Thermal receipt printer (58/80mm) | Print CSS via `window.print()` (`receipt-print.ts`); 58/80/A4 widths; code itself states paper output is unproven | 3 printer models (USB/BT/network) via Windows drivers; layout fidelity; cutter; Telugu/Gurmukhi glyph rendering; reprint-after-crash | BLOCKED |
| Cash drawer | **Not implemented** (no RJ11 kick, no OPOS/ESC-POS) | Requires product decision: kick via printer (ESC/POS 0x1B0x70) or skip | BLOCKED / decision needed |
| Camera scanner | `getUserMedia` path in web components; untested | permission flow on Windows + Chromium/WebView2 parity | BLOCKED |
| Physical backup media | Export → `.sorniobackup` to arbitrary path (user-chosen USB drive) | export→copy→restore on second PC from USB stick | BLOCKED |
| Windows keyboard/input | Layouts/IME (Hindi/Telugu/Gurmukhi), Alt codes, scanner-as-keyboard contention | shop staff typing test | BLOCKED |
| Target hardware matrix | — | ≥2 physical PCs: Windows 10 + Windows 11, Home + Pro, WebView2 present **and absent** | BLOCKED |
| Power-cut drill | — | UPS-less hard kill during: checkout commit, backup export, restore; verify refuse/rollback semantics | BLOCKED |
| WebView2 runtime-absent install | mode configured (`offlineInstaller`) | clean Windows without runtime → offline install → full launch | BLOCKED (declared `runtimeAbsentOfflineInstall` untested) |
| Upgrade install | — | install v0.2.x → upgrade v0.3.0 NSIS → data preserved | BLOCKED (declared `actualVersionUpgrade` untested) |
| Shop usability (L6) | — | supervised real retail day; then financial pilot authorization | BLOCKED (evidence verifier: `consumerPilotDecision: blocked`) |

Minimum L5 gate to claim "works in a shop": matrix rows 1–3, 5, 7, 8, 9 above, executed and recorded. Everything else is valuable, not gating.

---

## 10. PR #205 assessment (Stage 1E §6)

| # | Question | Answer | Class |
|---|---|---|---|
| 1 | Does the Windows recovery materially improve the engineering foundation? | Yes — honest fail-closed gates (exit-code propagation), independent release+debug Windows legs, installer lifecycle now a real signal, Perl/OpenSSL root-cause repair, Windows directory-durability fix, fail-closed `financial_verify` on restore | VERIFIED |
| 2 | Are the Perl/OpenSSL fixes correctly implemented? | Yes — fail-closed detection (MSWin32 + core modules), loud refusal otherwise, synthetic guard simulation passes (usable/cygwin/missing), plus 4 consecutive green Windows heads with the guard active; caveat: pwsh candidate probing not executed locally (no Windows host in this environment) | VERIFIED (cloud) / PARTIALLY VERIFIED (local) |
| 3 | Is the installed-app lifecycle lane meaningful evidence? | Yes — real NSIS install, firewall-isolated **offline** launch, data snapshot/byte-compare, uninstall+reinstall with vault reopen, SHA-256 provenance, decoded-PNG screenshots. It is engineering acceptance for **same-version, ephemeral, cloud** only — verifier itself declares consumer pilot blocked and lists upgrade/runtime-absent/hardware as untested | VERIFIED (scope-bounded) |
| 4 | What desktop acceptance remains unproven? | L5 entirely: hardware (scanner/printer/drawer), power-cut, runtime-absent offline install, upgrade path, signed installer, Windows 10/11 matrix, physical backup media, L6 shop pilot | NOT VERIFIED |
| 5 | Is the browser failure independent of the native Windows acceptance gates? | Yes, fully — proven by architecture (§3) and by data (browser red/green on byte-identical code; Windows lane stayed green through all browser reds; the lanes share no execution) | VERIFIED |
| 6 | Does the browser lane test anything critical not covered elsewhere? | Yes — web-console E2E (navigation, Portal rendering, Import-CSV modal focus discipline, server-enforced plan transitions with anti-bypass assertions). Coverage overlap with native lanes: none of it. It is *supplementary*, mis-weighted — not useless, and not a product gate | VERIFIED |
| 7 | Is PR #205 otherwise suitable for owner review? | Yes, with decisions outstanding: D1 (`cash_credit` KEEP — from Stage 1D, still the pending call), D2 (browser lane policy), D3 (merge posture), D4–D6, plus the PR's **stale title** ("Windows 34 test failures" — repaired) which the owner may wish to refresh | PARTIALLY VERIFIED / owner decisions |

**Merge-blocker audit (anti-manufactured):** no correctness defect in shipped code found by Stage 1D; no failing non-browser gate at any recent head; branch repairs verified end-to-end on Windows. **Genuine open item (not manufactured, also not hidable):** the browser lane currently flakes at 5-of-11 runs with the *only* failing assertion being a discouraged readiness predicate; merging with `main` discipline ("never merge on red") therefore requires either the owner-authorized one-line readiness change or explicit recorded acceptance of flake. Neither is this stage's to apply. PR **stays OPEN and DRAFT**. [VERIFIED / BLOCKED on owner]

---

## 11. Proposed CI architecture (Stage 1E §7) — proposal only, NOT implemented

**Principles:** one purpose per workflow; no redundant builds; cache everything cacheable; no test disabled to prettify a dashboard; readiness predicates that are deterministic; physical gates are checklists with artifacts, never PR jobs.

**Core CI (every PR, path-aware where cheap):**
`ci.yml` (lint, both typechecks, verify:i18n/theme/security, Next build, audits) — keep, mark **required** (owner). Rust fmt+tests debug+release live in the Windows lane for Windows and in workspace-browser for Ubuntu — **consolidate to one Linux Rust job + one Windows Rust job** (§11.2) to remove double builds: target dirs cached (`rust-cache` already configured).

**Windows Desktop CI (every PR touching `packages/local-store`, `apps/desktop`, installer paths — else manual):** `windows-local.yml` as-is (perl guard, both profiles, aggregation gate, installer lifecycle). Mark **required** (owner) for native-path PRs. This is the release-candidate evidence source.

**Frontend Supplementary CI (every PR touching web paths):** split `workspace-browser.yml` into
(a) `web-e2e` — Next build + Playwright acceptance **with `networkidle`→`load`** (owner-approved one-liner; post-fix, non-required until ≥10/10 green over 2 weeks, then required for web PRs);
(b) `desktop-ui-bridge` — the 12 checks (keep as-is; Linux-bridge evidence; non-required, informational artifact).
Never presents green as product proof; lane renamed/described accordingly ("web console supplementary acceptance").

**Replication CI:** `replication-postgres.yml` — keep path-filtered required.

**Windows hosted preview:** keep manual-only; keep `verify-windows-release.mjs` guard (it fails if the file gains an automatic trigger).

**Maintenance bots** (`refresh-catalogues`, `repair-security-locales`): keep branch-pinned and manual; never required.

**Physical Acceptance (`physical-acceptance`, workflow_dispatch or scheduled, **never** on PR):** a checklist-driven run on a **self-hosted Windows workbench runner** (or lab PC): installer on clean machine (WebView2 absent), upgrade from previous release, scanner burst test, printer layout test + draw kick (if D-drawer approved), power-cut drill, artifact upload (photos/videos/logs) → feeds the release sign-off record. No product code runs differently; it's evidence collection.

**Retire? Nothing without owner.** Consolidations proposed (not enacted): (1) merge the two Rust test executions into per-OS single legs with `--all-targets` only once the Windows debug cache hit-rate stabilizes; (2) drop `ubuntu` duplicate of release+debug if matrix cost is measured >12 min — data first, then decision; (3) delete nothing else.

**What this proposal deliberately rejects:** disabling the browser lane (it catches real web regressions — modal focus, plan anti-bypass — just not at the right weight); adding retries to mask flake; required browser checks; physical-hardware jobs on GitHub-hosted runners (meaningless); any claim of "all gates green = ready to sell."

**Required-check policy (owner decision, §6):** `main` → require `CI`, `Windows local workspace`, `Replication PostgreSQL` (path-filtered). Everything else informational.

---

## 12. Outstanding risks (Stage 1E §12)

1. **Browser lane flakiness (5 red of 11 runs)** — noise today; if left required-by-discipline, it blocks honest merges and trains people to ignore red. Mitigation: D2 (§13). [PARTIALLY VERIFIED]
2. **No branch protection** — discipline-only main; any collaborator can merge anything green-or-not. Owner should decide protection (§13 D7). [VERIFIED]
3. **Runtime-absent offline install untested** — the single install path most likely to fail in the field (WebView2 missing on older PCs); `offlineInstaller` mode configured, bench unproven. [NOT VERIFIED]
4. **No upgrade path proof** — same-version reinstall only; a real shop upgrades. [NOT VERIFIED]
5. **No physical hardware anything** — scanner/printer/power/layout all unrun; L6 pilot explicitly blocked by the evidence verifier. [BLOCKED]
6. **Signing** — consumer artifact unsigned; SmartScreen will warn at first run. Not a correctness risk; an adoption and trust risk. [BLOCKED]
7. **Windows evidence is cloud + same-version only** — do not extrapolate to Windows 10/11 Home/Pro diversity. [VERIFIED limitation]
8. **Report drift** — three review docs now disagree on browser status (stage-zero §8 stale → corrected by Stage 1D → superseded by this doc). Future docs must link, not re-state. [PROCESS]
9. **Debug-leg timeout coupling** — 120 min is load-bearing (OpenSSL reconfigure); accidental reduction re-breaks debug. [VERIFIED]
10. **Supabase Preview always skipped** — expected for this branch; any future Supabase-configured release must prove the hosted path separately. [NOT APPLICABLE today]
11. **Local verification limits** — this review environment has no Rust toolchain/crates egress; all native execution evidence is CI-derived. [VERIFIED limitation]
12. **Cash drawer unimplemented** — silent product gap vs "complete POS" expectations; needs an explicit scope decision (§13 D8). [VERIFIED]
13. **The PR title** misstates the branch's current state; owners reading the list view get the wrong picture. [VERIFIED]

---

## 13. Owner decisions (Stage 1E §9 kickoff; policy decisions)

- **D1 — `cash_credit` fixture:** confirm Stage 1D recommendation KEEP (§5 there), or direct otherwise. Still open.
- **D2 — Browser lane remedy (now empirically mandatory):** (a) authorize the one-line `waitUntil → 'load'` (recommended); (b) accept the observed 5-of-11 flake rate explicitly and document; (c) instrument request tracing for one diagnostic run then decide. Until decided, no browser green means anything.
- **D3 — PR #205 merge posture:** keep DRAFT until D1+D2 recorded and a final all-green (or D2(b)-accepted) head is verified; then convert and merge on owner's explicit instruction. Not authorized to self-merge.
- **D4 — Stage-zero report §8:** formally superseded by Stage 1D + this doc (no rewrite requested; owner may direct one).
- **D5 — Release claim language:** all Windows acceptance claims must carry "GitHub-hosted windows-latest, cloud CI, same-version engineering review" — never "tested on Windows" unqualified.
- **D6 — Windows debug timeout:** keep 120 min.
- **D7 — Branch protection on `main`:** decide the policy in §6/§11 (require `CI` + `Windows local workspace` (+ path-filtered replication); browser non-required). This stage is forbidden to change it.
- **D8 — Cash drawer scope:** approve ESC/POS drawer kick via receipt printer, or explicitly descope from v0.3 targets (and say so in shop-facing docs).
- **D9 — WebView2 runtime-absent offline install test:** authorize a dedicated clean-VM/self-hosted job or accept as open risk for the pilot.
- **D10 — Upgrade-path test (v0.2.x → v0.3.0):** authorize creation of the upgrade fixture/job (not done here).
- **D11 — PR title refresh:** owner may update the stale title to reflect repaired CI.
- **D12 — Next milestone selection:** see §14.

---

## 14. Recommended next engineering milestone (Stage 1E §10/§14)

**Milestone: "Physical Bench Gate" — the first L5 hardware acceptance pass, executed on real Windows PCs.**

Scope (bounded, ~1 bench session + artifacts):
1. Clean Windows 11 Pro machine **without** WebView2 preinstalled → NSIS offline install → launch → full billing flow → backup export → restore. [closes D9]
2. Upgrade drill: install previous release (tag `v0.2.*` off `main`) → upgrade NSIS → open store → records intact; then uninstall. [closes D10]
3. Hardware: wedge scanner burst test on the sales screen; 58mm and 80mm printer layout check on two drivers; drawer kick **only if** D8=approve; USB-stick export/restore on second PC.
4. Power drill: hard kill during checkout commit and during backup export; verify refusal/rollback behavior and restore-from-backup on relaunch.
5. Record everything as artifacts attached to the PR or a release checklist (photos/video/logs); update the evidence verifier's `REQUIRED_UNTESTED` set only with the owner's sign-off.

**Exit criteria:** all five legs pass or are explicitly descoped in writing → then, and only then, a supervised in-shop day, then financial pilot authorization.

**Explicitly not the next milestone:** making the browser test green; chasing the 5-of-11 flake with more retries; Windows code changes; any merge of PR #205 before D1–D3 are recorded and final CI is green-or-accepted. **The browser lane is a supplement, not a gate; the bench is the gate the product actually needs.**

---

## Evidence index (quick reference)

- Live API/git reads, 2026-11-30: branch tip `43c41d0`; check-runs at HEAD (all ✔ except Supabase skipped + local-windows confirmed ✔ at ~21:45Z); `gh run list` for all heads `9777133`→`43c41d0`; ruleset `24486631`; `main` protection `protected=false`.
- Stage 0–1D artifacts: `docs/reviews/2026-11-29-windows-ci-recovery.md`, `docs/reviews/2026-11-30-stage-1d-final-adversarial-review.md`, Windows perl root cause (`aded9c8`/`1c432f6` annotations), synthetic guard simulation (usable/cygwin/missing), browser red/green matrix, `c6fcd5c` fail-closed PIPESTATUS fix.
- Code-of-record: `.github/workflows/{ci,windows-local,workspace-browser,replication-postgres,windows-desktop,android-review,mobile,refresh-catalogues,repair-security-locales}.yml`; `apps/desktop/check-installer.ps1`, `check-windows-evidence.py`, `check-*.cjs` (12), `cashier_review_bridge.rs`; `scripts/verify-workspace-browser.cjs`; `apps/desktop/src-tauri/tauri.conf.json` (`webviewInstallMode: offlineInstaller`); `packages/local-store/src` (253 tests, 6 `#[ignore]` crash workers).
