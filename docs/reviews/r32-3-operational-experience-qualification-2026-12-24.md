# Sornio R32.3 — Operational Experience Excellence: qualification record (2026-12-24)

**Repository:** `uddieee33-blip/Sornio`
**Base verified before any change:** `main` at `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`
**R32.2 head preserved by ancestry:** `5bb80621ffa7abdd4ce59a2b09f5280c687b78ef` (PR #240, draft, head `arena/3726b7f3-sornio`)
**This work:** commits on top of `5bb8062` on this session's branch (`arena/9bb81606-sornio`, fast-forwarded to `5bb8062` before editing so no R32.1/R32.2 work was restarted or lost). Arena sessions push only to their session branch, so this branch — not `arena/3726b7f3-sornio` — carries the R32.3 commits; it contains the exact PR #240 ancestry plus this work. PR #239 (R31 recovery) was verified open/draft and is untouched. No merge, deploy, signing, or production change was performed. `AGENTS.md` contains only the Next.js agent-rules block; `CLAUDE.md` is `@AGENTS.md`.

Environment caveat: this sandbox runs Node 22 (repo `engines` and CI use Node 24; `npm ci` warns `EBADENGINE` and proceeds). GitHub CI on Node 24 remains authoritative for that gate.

---

## 1. Skill preparation (audited, applied manually)

No Arena skill installer or local `SKILL.md` exists in this session, and the product repository must not gain agent-tooling scripts. Candidate collections were verified against the GitHub API (pinnable, zero-cost), read at pinned revisions, and **applied manually**; nothing was copied into the repo and no third-party code was executed.

| Skill (pinned revision) | Licence | Script/network audit | Decision |
|---|---|---|---|
| `vercel-labs/agent-skills` `react-best-practices` + `web-design-guidelines` @ `18e8440f8e9eebe072fe1617bf19af957e942a97` | Skill declares MIT (repo has no root `LICENSE`) | Markdown only; guidelines snapshot pinned to upstream `434b7f9…` with SHA-256 | **Applied manually**: focus-visible/aria-live/`role=status|alert` discipline, semantic controls, no `div onClick` |
| `addyosmani/web-quality-skills` `accessibility`, `performance`, `best-practices` @ `afa8da942115f2961fdbfa80807ea0b232ff6c00` | MIT | `web-quality-audit/scripts/analyze.sh` read in full: read-only `grep` over HTML, requires `jq`, no network/mutation — not run (React app; DOM/browser evidence used instead) | **Applied manually**: WCAG keyboard/focus/target checks, evidence-led perf (measure, don't claim field CWV), security findings kept separate from style |
| `obra/superpowers` `systematic-debugging`, `verification-before-completion` @ `522986dabe61efd8bee711a6ffe30df679cf6195` | MIT | Markdown only | **Applied manually**: root-cause-before-fix for every workflow/product failure; no completion claim below is made without a fresh command's output |
| `anthropics/skills` `webapp-testing` @ `719bc4d770751e89b8937629f83a2f87bcdef070` | "Complete terms in LICENSE.txt" | Helper script deliberately not fetched/run as a black box | **Not installed.** The repo's own Playwright harness (`scripts/verify-workspace-browser.cjs`) is the supported local mechanism and was extended instead |

## 2. R32.2 workflow qualification for `5bb8062` (verified live, no re-triggers)

| Workflow (run) | Result for `5bb8062` | Root cause / evidence |
|---|---|---|
| CI — push `51656266425`, PR `51656271575` | ✅ success (lint/types/build, dependency audit, historical SQLCipher) | — |
| Replication PostgreSQL `51656271550` | ✅ success | — |
| Historical SQLCipher `51656271538` | ✅ success | — |
| Native local-store `51656271621` | ✅ success (completed 20:10 UTC) | Debug tests passed 19:51–20:01, release tests completed after |
| Workspace browser review `51656266379` (push), `51656271577` (PR) | ⏳ in progress at last check 20:20 UTC, **progressing, not hung** | Step-level evidence: both jobs finished the long native-billing step and were in `npm ci` / `npm run build` at 20:20 UTC. Prior heads took 22–34 min for this workflow |
| Windows local workspace `51656271740` | ⏳ in progress (job started 20:02 UTC) | Prior heads took 2–3 h 19 m on this workflow; no failure evidence |
| macOS desktop workspace `51656271587` | ❌ run conclusion *failure*, job *cancelled*, **0 steps, no runner assigned** | **Infrastructure, not product code.** Check annotation: *"The job was not acquired by Runner of type hosted even after multiple attempts"* + *"Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times."* No retry was triggered (no changed condition) |
| Supabase Preview | ⏭ skipped (by design) | — |

R32.2's hydration gating, error surfacing, focus handover and 44px banner fixes are preserved unchanged (this diff is built on `5bb8062`).

## 3. Coverage gap closed: appointments & check-ins entitlement fixtures

Root cause of the R32.2 redirect: `/appointments` and `/check-ins` are **Growth modules** (`lib/plans/catalogue.ts:GROWTH_MODULES`). On the default free/Starter entitlement the Edge gate in `proxy.ts` (`checkPlanAccess`) redirects to `/subscription?locked=appointments|checkins` before render. Production authorization was **not** changed (`proxy.ts`, `lib/plans/*`, `lib/security/rbac.ts` are untouched in this diff).

`scripts/verify-workspace-browser.cjs` now proves both halves with the same isolated signed-fixture pattern the subscription checks already used (the script asserts a loopback hostname before signing anything, and the server verifies the signature against its own test secret):

- **Denied (verified):** Starter + salon → `/subscription?locked=appointments`; Starter + gym → `/subscription?locked=checkins`. The subscription page itself explains the pause and offers the trial — actionable, not silent.
- **Permitted (verified in a real browser):** signed Growth cookie + salon → day-book journey booked → arrived → completed, plus empty-name save announcing *"A name is required for the booking."*; Growth + gym → check in → still inside → check out with recorded duration.
- **Denied action, announced (verified):** signed Growth + **auditor** session (read-only role lacks `appointments.manage`/`attendance.manage`) → Complete/Check-in fail with the alert *"Your current role cannot change these records."* and the record is provably unchanged.

## 4. Defects found by rendered journeys, and corrections

| # | Defect (confirmed in browser before fix) | Correction |
|---|---|---|
| P1 | Products **Archive/Reactivate** was silent on denial and stale on success: `toggleProductStatus` was typed `void` so the wrapper's role-denial result was discarded, and the detail panel held a snapshot object, so a successful archive left the button reading "Archive (deactivate)" | `toggleProductStatus`/`loadDemoBusiness` now return `ActionResult` (store); the panel derives the selected product live by id; outcomes are announced **inside** the panel via `Message` (`detailFeedback`), including *"‹item› archived/reactivated."* |
| P2 | **Mint internal code** failure announced only in the page-level message, which renders behind the panel backdrop — invisible | Mint failures now use the same in-panel `detailFeedback`; success keeps the page message after the panel closes. This exposed the string to the i18n extractor (see §5) |
| P3 | Product detail panel at phone width sat at `z-50`, tied with the fixed mobile bottom nav (`z-50`, later in DOM): Playwright reported the nav intercepting the Archive button and real taps on its lower edge would be stolen | Panel raised to `z-[70]`, matching the existing modal convention (`collect-payment.tsx`); harness now clicks Archive/Reactivate at 390px |
| T1 | Row actions below the console's own 44px standard: measured Arrived 36px, Check in 36px, Check out 32px | Appointments Arrived/Complete/Cancel and check-ins Check in/out are now `min-h-11`/`h-11 w-11` touch targets; harness asserts ≥44px rendered height at 390px |
| B1 | Welcome banner **Load demo business** could still fail silently after hydration (e.g. while a reset is busy) | Result is captured; failures render as `role="alert"` text in the banner. Pre-hydration behaviour (disabled + `role="status"` *"Preparing your workspace…"*) is unchanged |

Reviewed and intentionally **not** changed: `recordScan` (high-frequency scan log, not an operator mutation), `recordPlanEvent`/`recordConsoleEvent` (already hydration-gated in R32.2; internal audit writes have no UI channel), `leaveDemo`/`resetDemo` (no reachable failure from their buttons; reset is owner-password gated first). The similar `z-50` owner-gate sheet (`components/settings/owner-gate.tsx`) was noted but not changed without a reproduced failure.

## 5. i18n review of the R32.2 loading status

`"Preparing your workspace…"` shipped English-verbatim in all 22 catalogues. Now: **English unchanged; Punjabi translated** (`ਤੁਹਾਡਾ ਵਰਕਸਪੀਸ ਤਿਆਰ ਕੀਤਾ ਜਾ ਰਿਹਾ ਹੈ…`, matching existing catalogue style such as `ਤੁਹਾਡੀ ਟੀਮ ਲੋਡ ਹੋ ਰਹੀ ਹੈ…`), plus Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Nepali, Odia, Tamil, Telugu and Urdu. The remaining 10 catalogues (`as, brx, doi, kok, ks, mai, mni, sa, sat, sd`) keep the English fallback — no verified translation was available in this sandbox (no paid APIs; the generator endpoint is unreachable here, as recorded in R32.2) and no existing translation was altered. The mint-success phrase newly extracted by the §4 change (`Internal code minted — print its label from the Scan Station.`, 2750 → **2751** phrases) received the same treatment. `verify:i18n` passes: 22 × 2751.

## 6. Screenshots and usability inspection

Genuine captures from the local production build (1440px and 390px, both paints across the full harness run; 48 files). Inspected directly: salon day book (desktop + mobile), gym check-ins (mobile), locked Starter desks, auditor-denied alert, Products panel after archive/reactivate with the in-panel confirmation visible above the button. No horizontal overflow, no clipped stat values, and no layout break from the 44px row targets at either width. Browser tooling note: Playwright's chromium CDN is outside this sandbox's network allowlist, so captures used the npm-distributed Chromium via the harness's existing `SORNIO_CHROMIUM_EXECUTABLE` support (tooling only; nothing added to the product).

## 7. Performance (lab only, this sandbox)

Local production build, headless Chromium, warm assets, time from navigation start until the console's *"Loading business…"* state clears: `/appointments` 426ms, `/products` 213ms, `/dashboard` 462ms, `/customers` 259ms (document transfers 12.8–70KB). Single-run lab figures under sandbox conditions — directional evidence that these operator routes are interactive quickly; **not** field Core Web Vitals.

## 8. Gates run on this head (fresh output, exit codes)

| Gate | Result |
|---|---|
| `npm run typecheck` (TS 6.0.3) | ✅ exit 0, no errors |
| `npm run lint` | ✅ exit 0 — 0 errors, 8 pre-existing warnings (unchanged from R32.2) |
| `npm run i18n:check` / `verify:i18n` | ✅ 2751 phrases, 22 catalogues complete |
| `npm run verify` (33 aggregate gates) | ✅ exit 0 |
| `npm run build` | ✅ exit 0 |
| `verify-workspace-browser.cjs` (extended harness, local prod server) | ✅ exit 0 in 38s — 8 portals, responsive/modal-focus/subscription checks, **plus** locked desks, Growth day-book & check-in journeys, auditor denials, Products archive toggle at 390px; no page errors, no non-prefetch 429s |

## 9. Qualification matrix

| Journey / surface | Tested | How | Blocked / residual |
|---|---|---|---|
| Onboarding/navigation, 8 portals | ✅ | Existing harness portal loop (1440/390, two paints) | Real-device rendering not tested here |
| Inventory search/edit/stock, Products detail | ✅ | Harness routes + new archive/reactivate/mint browser checks; `verify:inventory`, `verify:workspace` | — |
| Customers selection/management | ✅ | Existing harness add-customer + dialog focus test | — |
| Sales entry/invoice | ✅ (logic) | `verify:billing`, `verify:business-domain`, native invoice/checkout contracts in `npm run verify` | Full counter typing journey not re-driven in browser this session (no changed sales code) |
| Transactions, payments, refunds | ✅ (logic) | Aggregate verify gates (accounting, money, owner-plans); R32.1 code untouched | No refund UI change was in scope or made |
| Suppliers/purchasing entry points | ✅ (logic) | Aggregate gates; R32.1 *Goods inward* shortcut unchanged | Native purchasing crash session is part of the still-running GitHub browser workflow |
| Reports/audit visibility | ✅ (logic) | `verify:accounting`, `verify:replication`, audit gates in aggregate; R32.2 hydration fixes preserved | — |
| Appointments (salon) | ✅ | New browser fixtures: locked → Growth journey → failed-save alert → auditor denial | — |
| Check-ins (gym) | ✅ | New browser fixtures: locked → Growth check-in/out → auditor denial | Fingerprint hardware path stays CI/native-only |
| Café/general retail portals | ✅ | Existing 8-portal harness loop includes café/kirana/general homes | Deep café-specific entry not in scope of changed code |
| Loading / empty / failed-read / denied / retry states | ✅ | Empty states in harness, corrupt-vault + hydration failure from R32.2 preserved and re-verified by aggregate gates, denied states above | Failed-read *retry* button flow is R32.2's surfaced-error path; unchanged |
| Native Windows/macOS contracts | ⏳ | GitHub workflows for `5bb8062` (see §2); this head re-triggers them on push | macOS runner capacity (infra); Windows run duration; no local native toolchain in sandbox |
| Hosted/Supabase sync | ⏭ | Not exercised (local-first mode by design in tests) | Requires hosted credentials; out of scope and ₹0 constraint respected |

## 10. Remaining blockers and next steps (for a human)

1. **PR #240 vs this branch:** this session could only push its own branch. This head contains PR #240's exact ancestry (`5bb8062`) plus R32.3; a maintainer should choose to supersede #240 with this draft PR (and close #240) or cherry-pick — the agent must not merge either.
2. **GitHub qualification of this head** (browser/native/Windows/macOS) is pending CI after push; macOS may again hit runner capacity — re-run only when capacity changes.
3. **Native-speaker review** of the new Punjabi (priority) and 11 other translations, and a maintainer run of `i18n:generate` with network access for the 10 fallback catalogues.
4. No financial, RBAC, plan-gate, offline/SQLCipher, or R31/Neon code was modified; `git diff` against `5bb8062` touches only the files in §4–§5 plus the browser harness and this record.
