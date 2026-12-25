# F01 Track F — skill provenance, license, and application record

**Date:** 2026-12-25 (UTC)
**Scope:** read-only review of the vendored guidance already present in `.claude/skills/`; no skill installer, hook, remote server, or paid service was run.

## 1. Provenance and license register

The complete local file sets were compared with the pinned upstream Git trees using Git blob SHA-1 values. This is stronger than comparing only `SKILL.md`: every upstream file in each scoped skill directory was accounted for.

| Skill | Pinned upstream revision | Complete file comparison | License evidence and disposition |
| --- | --- | --- | --- |
| UI/UX Pro Max | `nextlevelbuilder/ui-ux-pro-max-skill@95b29e8302d486bb41278b3e0d3602637d7e059a` | **89/89 upstream files match**; no missing or mismatched files | Repository and skill snapshot are MIT. The upstream root `LICENSE` was restored as `.claude/skills/ui-ux-pro-max/LICENSE`; it is byte-identical to the pinned file (SHA-256 `738f69dfa83db5c347c678fb9d90e560877059f0de93a327c39001bff92dc014`). |
| React best practices | `vercel-labs/agent-skills@18e8440f8e9eebe072fe1617bf19af957e942a97` | **76/76 upstream files match**; no missing or mismatched files | `README.md` ends with `## License / MIT`, and `SKILL.md` declares `license: MIT`. The pinned repository tree (**479 entries, not truncated**) also has **no standalone LICENSE/NOTICE/COPYING file and no copyright holder attribution**; the root README repeats only the MIT declaration. `UPSTREAM-LICENSE.txt` preserves that declaration and its limitation; it is not represented as a replacement grant. Full redistribution clearance remains pending upstream license-text confirmation. |
| Web design guidelines | `vercel-labs/agent-skills@18e8440f8e9eebe072fe1617bf19af957e942a97`; bundled rules source `vercel-labs/web-interface-guidelines@434b7f91364665f2f733b310ec54809bf8f37937` | **2/2 upstream skill files match** | The guidelines repository reports MIT and provides a license file. The exact upstream MIT text is vendored as `.claude/skills/web-design-guidelines/LICENSE` (copyright 2025 Vercel Labs). |
| Frontend design | `anthropics/skills@c82f95bc9d46711013adb11f692bcd915f559ce0` | **2/2 upstream files match** | Apache-2.0 `LICENSE.txt` matches the pinned upstream file byte-for-byte. |
| Webapp testing | `anthropics/skills@c82f95bc9d46711013adb11f692bcd915f559ce0` | **6/6 upstream files match** | Apache-2.0 `LICENSE.txt` matches the pinned upstream file byte-for-byte. |

The only local-only files in the compared skill trees are the license/provenance notices just described. Generated Python bytecode was removed after the audit. No vendored runtime source file was edited. Machine-readable results are retained in `artifacts/f01-review/skill-provenance.json` and `artifacts/f01-review/skill-script-audit.json`.

**F01.1 follow-up:** the complete pinned `vercel-labs/agent-skills` repository tree was checked in addition to the skill subdirectory. It contains 479 entries and no license/notice/copying file, so the React attribution gap remains unresolved. No skill was reinstalled, no additional candidate was installed, and no unreviewed script was executed. Further product changes were based on repository code and direct browser evidence, not on the uncleared React-skill material.

### Script audit (static, not an execution certification)

- Audited **37 Python files** under `.claude/skills/` (runtime, examples, and tests). There are no JavaScript, shell, or symlink helpers in this vendored set.
- The only executable file is `.claude/skills/webapp-testing/scripts/with_server.py`.
- The UI/UX runtime scripts import local CSV/data modules and Python standard-library modules. No HTTP client, socket, subprocess, credential, or environment-secret access was found in the normal search path. `design_system.py` reads `COLORTERM` for terminal colour output; optional persistence/preview flags write local files. Preview HTML can contain Google Fonts URLs, but the Python code does not fetch them.
- `webapp-testing/scripts/with_server.py` uses `subprocess.Popen(..., shell=True)`, `subprocess.run`, and a localhost socket to manage caller-supplied commands. It was **not used** for F01. The Playwright examples were not executed.
- The vendored unit tests contain subprocess and temporary-file operations; they were reviewed statically and were not run as part of this skill audit.
- The safe offline command `python3 .claude/skills/ui-ux-pro-max/scripts/search.py --help` succeeded. A local query, `keyboard focus touch target --domain ux --max-results 2`, returned touch-target and visible-focus guidance without network access.

## 2. Concrete skill-application matrix

| Guidance | How it was applied in F01 | Evidence / boundary |
| --- | --- | --- |
| UI/UX Pro Max — accessibility and touch interaction | Kept the existing 44px-class control target, added a visible focus treatment to the native Add Item summary, and made the table scroll region keyboard-focusable with an accessible name. | Focused Chromium: 44px summary; Enter/Space disclosure operation; ArrowRight table scrolling; AX-tree region/table names. Real screen-reader testing remains pending. |
| UI/UX Pro Max — responsive data presentation | Kept wide inventory data inside the existing table wrapper rather than allowing page-level overflow; added an optional table minimum width and scroll label. | At 390px: table 760px, region client width 314px / scroll width 760px, document width 380px. |
| Frontend design — facts before decoration | Removed deterministic synthetic sparklines from owner dashboard/Insights and removed unsupported expense/stock notices. Retained the existing Sornio tokens and approved brand assets; rejected the generic generated marketing palette/fonts. | Dashboard capture and focused body-text checks found no retired fabricated-copy regex match and zero targeted synthetic sparkline matches. |
| React best practices — derive state during render | Kept scanned-code prefill in the existing render-derived path; used an effect only to open the native disclosure for `?new=1`/`?code=`. No ledger or authorization logic moved into presentation. | Typecheck, ESLint, production builds, and full aggregate verification passed under Node 24. |
| Web design guidelines — semantic controls and focus | Used native `<details>/<summary>` rather than a custom disclosure; retained semantic table markup and added a labelled `region` for horizontal scrolling. | Chromium keyboard and AX-tree checks passed; this is not a substitute for AT testing. |
| Webapp testing — browser evidence | Used the repository's Playwright acceptance harness and a temporary Chromium setup for focused captures and geometry. Did not use the executable `with_server.py` helper. | Full local browser acceptance passed; focused evidence is in `artifacts/f01-review/`. |

## 3. Boundaries

These skills supplied review guidance, not permission to change financial semantics, tenant isolation, RBAC/server authorization, checkout behavior, appearance persistence, or native surfaces. The repository's existing design contracts and server-side guards took precedence. The unresolved React license-attribution item is recorded explicitly rather than silently treated as cleared.
