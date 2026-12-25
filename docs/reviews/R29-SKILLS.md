# R29 — Skills report

Status: **verified installed and applied.** This report records what each skill
actually changed in R29, not just that the directory exists.

## Installed skills

| Skill | Upstream | Revision | Size | Status |
| --- | --- | --- | --- | --- |
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | `ad81b313fe9708039bde40a286605540bab736e9` | 4.1 MB | installed, searchable data + `scripts/search.py` |
| `vercel-react-best-practices` | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | 420 KB | installed, `metadata.json` v1.0.0, 8 categories |
| `web-design-guidelines` | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | 12 KB | installed, v1.1.0 |
| `frontend-design` | `anthropics/skills` | `c82f95bc9d467…` | 24 KB | installed |
| `webapp-testing` | `anthropics/skills` | `c82f95bc9d467…` | 32 KB | installed, Python Playwright helper present |

Installed under `.claude/skills/`, tracked in draft PR #231. `__pycache__/` and
`*.pyc` are ignored (`.gitignore:58`). They are tooling, not application code:
nothing under `src/` imports them.

## What each skill actually changed in R29

### `ui-ux-pro-max` — caught a real defect

Searched `ux` guidance for *"keyboard focus visibility contrast accessible
controls"*. Two results applied directly:

- **Focus States — "Keyboard focus, including controls inside a modal, needs a
  visible indicator"** (severity High). The R28.5 rendered audit already samples
  25 real-keyboard Tab stops with zero missing outlines; R29 kept that and added
  the missing half of the requirement.
- **Focus Not Obscured (Enhanced) — "persistent UI must not hide any part of
  focus"**. The R29 review page's toolbar was `position: fixed`, so once the page
  scrolled, the application's own top bar slid underneath it. A new walkthrough
  check tabs 40 times and asserts no **application** control is hidden behind the
  toolbar: it found **9 of 39** obscured, including the command-palette and
  lock-workspace buttons. The toolbar is now in normal flow, so the application
  always starts beneath it. Re-run: **34 samples, 0 obscured**.

Searched *"dense professional desktop business application calm neutral
typography hierarchy"*:

- **Typography — "Use consistent modular scale"** and **Line Length — "Limit to
  65-75 characters"**. R28.5 established the 11 px floor with working content at
  12 px; R29's review page keeps its own chrome at 13–19 px and lets the
  application's scale stand alone rather than restyling it.

### `web-design-guidelines` — the same defect, independently

The guideline **"Sticky headers/footers/overlays must not cover the focused
element"** names the exact failure the ui-ux-pro-max search surfaced. Applied to
`apps/desktop/review.html`:

- the gate status line is now `role="status" aria-live="polite"` (async updates
  must be announced);
- the gate form is `novalidate` with an explicit `name` on the passphrase field;
- toolbar controls are real `<button>`s, the mode toggle is a labelled
  `role="group"` with `aria-pressed`, and the scenario picker has a visible
  `<label for>`.

### `vercel-react-best-practices` — review of R29's React surface

R29 adds no new React components to the product; it mounts the existing ones. The
rules were used as a review checklist on the R28.5 changes that R29 builds on:
no `setState`-in-effect (the R28.5 settings-category fix derives
`effectiveSettingsCategory` during render), no effect with an object literal
dependency, and no sequential waterfalls in the review shell (the bridge is
imported once and the app mounts once).

### `frontend-design` — review-page chrome

Used to judge the review shell's own visuals: restrained, neutral, no decorative
hero, no templated dashboard styling. The page adds chrome only (gate, toolbar,
device frame) and does not restyle the product, so the founder reviews the real
interface rather than a restyled one.

### `webapp-testing` — not used as written, and why

The skill drives local web apps with **Python** Playwright and a `with_server.py`
lifecycle helper. This repository's established browser harness is **Node**
Playwright plus `@sparticuz/chromium`, and R29's checks must run against the same
Chromium the R28.5 evidence used so the captures are comparable. R29 therefore
reuses the Node harness (`check-review-env.cjs`,
`check-review-walkthrough.cjs`) and applies the skill's *method* — drive the real
UI, assert on behaviour, capture labelled evidence — rather than importing a
second, divergent Python stack. Recorded as a deliberate deviation, not an
omission.

## Environmental limits

- `ui-ux-pro-max/scripts/search.py` needs Python 3 and reads a 4.1 MB local dataset;
  it works offline, which is why it was used instead of a web search.
- `webapp-testing/scripts/with_server.py` needs a Python Playwright install; this
  sandbox has Playwright only under `apps/desktop/node_modules`, so the Python
  helper cannot run here.
- Skill text is guidance, not verification. Every claim above is backed by a
  check that runs in this repository (`npm run verify`, the R29 walkthrough, the
  rendered audit) or is stated as a design judgement.
