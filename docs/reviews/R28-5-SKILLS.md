# R28.5 — design/engineering skills: verification, installation, application

This record answers the R28.5 prerequisite: discover which approved UI/UX,
frontend, accessibility, desktop-usability and browser-testing skills exist,
install the missing ones from verified upstream repositories using a supported
mechanism, read their actual instructions, and apply them. Skills that could not
be verified are listed with the fallback used instead.

## Mechanism

Skills are installed under `.claude/skills/<skill>/` in the repository, which is
the supported layout for agent skill discovery (`SKILL.md` plus bundled
references/scripts/data). Nothing is installed into `~/.claude`; the repository
copy is the source of truth and travels with the branch.

## Verified upstream sources

| Skill | Upstream repository | Verified revision | Installed as |
|---|---|---|---|
| UI/UX Pro Max | `nextlevelbuilder/ui-ux-pro-max-skill` | `ad81b313fe9708039bde40a286605540bab736e9` (plugin v2.15.0) | `.claude/skills/ui-ux-pro-max/` |
| React best practices | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | `.claude/skills/react-best-practices/` |
| Web design guidelines | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | `.claude/skills/web-design-guidelines/` |
| Frontend design | `anthropics/skills` | `c82f95bc9d467…` | `.claude/skills/frontend-design/` |
| Webapp testing (Playwright) | `anthropics/skills` | `c82f95bc9d467…` | `.claude/skills/webapp-testing/` |

Verification method: `git clone` of the named repository, then
`git rev-parse HEAD` recorded above; `SKILL.md` read in full before any
instruction was applied. The searchable UI/UX catalogue is used through the
skill's own CLI at `.claude/skills/ui-ux-pro-max/scripts/search.py`.

## Instructions read and applied

### UI/UX Pro Max
Queried the local catalogue with the skill's own search CLI (no network, no
project data in the query):

- `dense data table readability desktop business app --domain ux` → table
  overflow must be contained (`overflow-x` on a wrapper, never a wide table
  breaking the viewport); large numbers need thousand separators; body line
  height 1.5–1.75.
- `tab strip selected state keyboard --domain ux` → the current section must be
  visually indicated with colour **and** underline; interactive chips need a
  native role, accessible name, state and keyboard operation.
- `focus visible keyboard navigation outline --domain ux` → complete keyboard
  navigation with a visible focus indicator on every operable control; focus
  must not be obscured.
- `empty state guidance --domain ux` → an empty screen must carry a helpful
  message and an action, never blank space.

Applied in R28.5:
- Finance's nine reports changed from nine boxed buttons (which wrapped `Export`
  onto a second row) to one underline tab strip: `role="tablist"`,
  `aria-selected`, roving `tabIndex`, `Home`/`End`/arrow keys retained, selected
  state = accent underline + weight + colour. All nine labels now sit on one
  38px row at 1365px and the report panel starts at a stable y position.
- The stale `.finance-tabs button.selected` accent-fill rule was deleted so it
  could no longer out-specify the strip and paint dark text on dark green
  (measured contrast 2.22:1 → now clean).
- Settings categories whose panel does not render are hidden at the source, so
  an empty "Billing and taxes" heading cannot be advertised; the rendered
  category is derived state, so a selection that becomes unreachable reads as
  the full list instead of a hidden panel.
- Keyboard focus was already visible; the rendered audit now samples 25 real
  Tab stops and reports 0 without an outline or shadow.

### Frontend design (Anthropic)
Read in full. Applied to R28.5 execution:
- Structural devices must encode information, not decorate. The checkout stage
  numbers (`1 · Items`, `2 · Current sale`, …) are a real sequence and remain;
  no new numbered markers were added.
- Motion answers an action; no new ambient animation was added, and the
  reduced-motion contract is unchanged.
- Empty/error states are moments for direction. The empty-cart summary keeps its
  heading plus a muted "add an item" hint rather than blank space.
- Copy is content: no new marketing eyebrow labels were introduced, and the
  redundant "SORNIO FOR WINDOWS" eyebrow above the page heading was removed
  (the heading now leads).

### React + TypeScript best practices (Vercel)
Read in full (`SKILL.md` + `REFERENCE.md`). Applied:
- State that can be derived is derived during render, not copied into `useState`
  and corrected in an effect. The settings category selection is now
  `effectiveSettingsCategory`, computed from readiness; this removed a
  `setState`-inside-effect lint error (`react-hooks/set-state-in-effect`) and a
  `useMemo` dependency warning.
- No business logic moved into presentation: the settings/finance changes only
  choose what is visible; authorization, totals, stock and posting still run in
  the Rust authority.

### Webapp testing (Anthropic)
Read in full. Applied as the method for rendered evidence: Playwright driving
the real running UI, `networkidle`/explicit waits, screenshots, and DOM
inspection. The repository's own harness (`capture-previews.mjs`,
`audit-rendered.mjs`, `check-*.cjs`) already follows this pattern; the audit was
extended rather than replaced.

## Skills that could not be verified (with fallbacks)

| Requested skill | Status | Fallback used |
|---|---|---|
| Accessibility / keyboard guidance | No verified upstream repository. Candidates found by name (`saizul/accessibility-a11y-skills`, `michelve/accessibility`, `iPS017/skill-perfect-gui`, `ucsander/claude-skills`, `creativedeals/free-claude-skill-accessibility-audit`) were **not** cloned or installed because their provenance could not be verified in this session. | The UI/UX Pro Max accessibility rules (contrast 4.5:1, visible focus, keyboard operation, no colour-only meaning) plus the repository's own `verify-appearance.mjs` token-contrast checks and the rendered focus audit. |
| Desktop app usability guidance | No verified upstream skill repository exists for Windows desktop application usability. | The repository's existing Windows qualification harness (`check-native.py`, `check-upgrade.ps1`, `test_acceptance_contracts.py`) and the native accessibility/UIA contracts already enforced in CI. |
| Rendered visual inspection by a human/agent with vision | Not available in this session. | Programmatic rendered audit (`audit-rendered.mjs`) measuring overflow, type size, line height, contrast, density and real-keyboard focus at 1365×1000 and 1024×768, plus 45 before/after screenshots per cycle. Recorded as browser simulation, never as installed-Windows evidence. |

## Boundary

These skills are design/engineering guidance. They do not authorize changing
native behaviour, weakening an assertion, or treating a browser render as
installed-Windows evidence. Where a skill's suggestion conflicted with the
repository's Quiet Precision foundation or the native qualification contract,
the repository contract won.
