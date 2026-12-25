# F01 Track F — local verification evidence

**Round date:** 2026-12-25 (UTC)
**Branch:** `arena/e3fec14f-sornio`
**Base/HEAD at the start of the round:** `31e7103e4ca7185927ced907631ed80013afdcef`
**Evidence class:** synthetic local browser fixtures and repository checks; not a production deployment, managed-Neon qualification, physical-device test, screen-reader test, or native linguistic approval.

## Files

- `focused-results.json` — focused Chromium results for the dashboard, populated Products table, native Add Item disclosure, query-string opening, keyboard scrolling, Chromium AX-tree names, and Punjabi catalogue render. The ambiguous legacy disclosure field was removed; see the explicit keyboard result below.
- `disclosure-keyboard.json` — repeated Enter/Space disclosure sequence with explicit open/closed and focus-retention results.
- `navigation-geometry.json` — 320px and 390px viewport geometry, including sticky-header/footer clearance and focus measurements. Closed disclosure content is excluded from the visible-content calculation.
- `transactions-audit.json` — Punjabi `/transactions` render with a synthetic stock-adjustment fixture; the raw type key is not visible and the localized `Stock` label is present.
- `skill-provenance.json` — complete pinned-tree blob comparisons and local-only license files for all five scoped skills.
- `skill-script-audit.json` — static Python script audit summary, including the executable-helper boundary.
- `verification-summary.json` — concise machine-readable record of the separate original-F01 and combined R34.8+F01 Node 24 checks, browser results, warning dispositions, and blocked checks. Full generated logs are intentionally not committed because this repository ignores `*.log`.
- `integration-rehearsal.json` — detached-worktree method, R34.8 head, path comparison, conflict result, preserved changes, and integration limitations.
- `tooling-reproducibility.json` — exact temporary Node/Playwright/Chromium versions, registry integrity values, archive and binary hashes, launch environment, and license/security boundaries. No tooling binary is committed.
- `dashboard-1440.png` — desktop owner dashboard with ledger-backed cards and no synthetic sparkline series.
- `products-populated-390.png` — populated mobile Products page; full-page capture, so fixed navigation appears at its document position.
- `products-form-open-390.png` — Products form after the synthetic add flow.
- `products-query-form-1440.png` — `/products?new=1` opens the Add Item disclosure.
- `products-table-viewport-390.png` — viewport capture of the 760px table in its horizontal scroll region.
- `products-punjabi-390.png` — Punjabi render using the bundled Gurmukhi regular/bold fallback.
- `products-bottom-320.png`, `products-bottom-390.png` — viewport captures at the bottom of the page for fixed-navigation clearance review.

## Commands and results

F01.1 reran the relevant checks with the direct temporary Node `24.24.0` binary at `/tmp/sornio-node24/node_modules/node-linux-x64/bin/node`. The original tree is `/home/user/Sornio`; the disposable combined tree is `/tmp/sornio-f01-r348-rehearsal-20261225`. No repository dependency or lockfile change resulted. Exact commands and machine-readable results are in `verification-summary.json`.

| Tree | Check | Runtime | Result |
| --- | --- | --- | --- |
| Original F01 | TypeScript compiler, ESLint, web i18n, desktop i18n | Node `24.24.0` | exit 0; 2,741 phrases / 22 catalogues and 17 desktop checks passed |
| Original F01 | `node node_modules/next/dist/bin/next build --webpack` | Node `24.24.0` | exit 0; production build completed |
| Original F01 | `npm run verify` | Node `24.24.0` | exit 0; 31 Neon tests and 245 replication checks passed |
| Original F01 | `node scripts/verify-workspace-browser.cjs --local-workspace` | Node `24.24.0`, temporary Chromium | exit 0; eight portals, responsive pages, bidirectional modal focus, subscription transitions, and Growth entitlement journeys passed |
| Combined R34.8+F01 | `npm ci --ignore-scripts --no-audit --no-fund` | Node `24.24.0` npm CLI | exit 0; 447 packages added; existing peer warnings only |
| Combined R34.8+F01 | TypeScript compiler, ESLint, web i18n, desktop i18n | Node `24.24.0` | exit 0; same catalogue and desktop counts |
| Combined R34.8+F01 | `node node_modules/next/dist/bin/next build --webpack` | Node `24.24.0` | exit 0; production build completed |
| Combined R34.8+F01 | `npm run verify` | Node `24.24.0` | exit 0; 40 Neon tests and 245 replication checks passed |
| Combined R34.8+F01 | Same browser assertions with console/HTTP logging | Node `24.24.0`, temporary Chromium | exit 0; all journeys passed |
| Combined rehearsal | `git apply --check` and `git apply` | detached worktree at `9572279` | passed; no text conflicts or conflict markers |
| Both trees | `git diff --check` | — | passed |

The browser runner required a freshly generated local test secret in both server and runner environments. The secret value is intentionally not reproduced here. The temporary Chromium/Playwright setup was outside the repository; no repository dependency changed. See `tooling-reproducibility.json` for the exact package and binary reproduction record.

## Focused browser observations

At a 390px viewport:

- document and body scroll width: `380px` (no page-level horizontal overflow);
- Products table: `760px` wide, computed `min-width: 760px`;
- scroll region: `clientWidth=314`, `scrollWidth=760`, `role=region`, `aria-label="Product list"`, `tabIndex=0`;
- Add Item summary: `44px` high and initially closed;
- synthetic add flow: passed; `/products?new=1`: opened the form;
- keyboard Enter/Space opened and closed the native disclosure;
- ArrowRight on the focused table region moved `scrollLeft` to `40`;
- Chromium AX tree exposed a named `region`, `table`, and `DisclosureTriangle` for Add Item;
- focused Import CSV and table-region checks were clear of the sticky header and fixed footer;
- the focused capture harness recorded no page or console errors for those captures.

At the bottom of the Products page:

| Viewport | Last visible content bottom | Fixed nav top | Clearance |
| --- | ---: | ---: | ---: |
| 320×900 | 815.94px | 822px | 6.06px |
| 390×900 | 815.56px | 822px | 6.44px |

The product card itself ends at approximately 799.9px, leaving about 22px before the navigation. At initial scroll position, the main region starts at `67px`, exactly below the `67px` sticky header. These are Chromium geometry measurements, not a claim about every device or safe-area configuration.

Punjabi browser evidence: `html lang="pa-IN"`, `/locales/pa.json` returned 200 with 2,741 phrases, and the final screenshot was visually reviewed after adding the bundled Gurmukhi fallback. Some source copy remains English in the current catalogues; native linguistic review is still required.

The earlier `focused-results.json` field named `closedWithKeyboard` was misleading: its value was `details.open`, so `false` meant closed. That ambiguous field has been removed from the retained JSON. A fresh unambiguous run in `disclosure-keyboard.json` confirmed Enter opens, Space closes, Space reopens, and Enter closes again, with summary focus retained and no page or console errors.

The focused `/transactions` audit also passed with the stock-adjustment fixture: `stock_adjustment` was not visible as raw text, the localized `Stock` label was present, and no page or console errors were recorded. This confirms that pruning the old locale key did not remove the transaction label.

## Warning disposition

- **React hydration:** the server diff showed `caret-color:"transparent"` being added to inputs. Playwright's default screenshot caret hiding was mutating the DOM while React was hydrating. All eight screenshot calls in `scripts/verify-workspace-browser.cjs` now use `caret: "initial"`. The instrumented rerun and clean probes had no hydration warnings; no product warning suppression was added.
- **`/install` destination stream:** the old warning was not reproduced in clean original or combined server logs or in fresh `/install` probes. It is not claimed to be a product fix because no product change was made.
- **Subscription 503:** a focused response-body probe confirmed the expected local negative path: activation is not enabled because `DUKAANOS_ACTIVATION_SECRET` is not configured. The acceptance test submits an invalid key and verifies that it cannot grant access.
- **Node module-type warning:** Node 24 still emits `MODULE_TYPELESS_PACKAGE_JSON` performance warnings for `tailwind.config.ts` during Next dev/build and `lib/neon/config.ts` during verification in both trees. No package-wide module change or warning suppression was made.

## Explicit limits and pending acceptance

- No NVDA, JAWS, VoiceOver, TalkBack, or other real assistive-technology run was available. The Chromium AX-tree inspection is supporting evidence only.
- No human visual design approval or native Punjabi linguistic review was performed. The Punjabi capture visibly mixes Punjabi headings/labels with English explanatory text.
- Full-page screenshots are not used to claim fixed-navigation clearance; use the viewport captures and geometry JSON above.
- Captures contain synthetic fixture data and are not production evidence.
- The React skill's pinned repository tree still has no standalone LICENSE/NOTICE/COPYING file or copyright attribution. The discrepancy remains open; no attribution was invented and the uncleared skill material was not used for further changes.
- Real managed-Neon, production deployment, physical-device, installed-native, release-signing, and real-PostgreSQL acceptance remain separate gates. The staging preflight failed closed on missing configuration and was not represented as a pass.
