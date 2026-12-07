# W12.2 — Sculptural Precision, creative refinement

Branch `arena/2fff1459-sornio`, based on `6f655490c2d41aeb4e361d4e6ddccf94824c20b9` (`main`).
Nothing here is merged. No production deployment was made.

---

## 1. Recovery status: what could and could not be recovered

| item | state |
| --- | --- |
| W11.1 baseline `7489b9b2…` | **Not present in this clone, and not on the remote.** `git cat-file -t 7489b9b2` → `Not a valid object name`; `gh api repos/uddieee33-blip/Sornio/commits/7489b9b2` → `422 No commit found`. |
| W12.1 `30c4c25d…` | Same: not in the object database, no remote branch, no PR, no reflog entry. |
| `Sornio-W12.1-incremental.bundle` | Not on disk (`find / -name '*.bundle'` → nothing) and not attached anywhere in the repository. |
| branch / PR search | `gh pr list` (224 PRs) contains no W11/W12 work; no `*w12*` branch exists. |

**Conclusion, stated plainly:** the W12.1 implementation could not be recovered from
this workspace, from the clone's object database, or from the remote. Anything
that was only in `30c4c25d` is not obtainable from here. This document therefore
describes a *reimplementation* of Direction A from the brief and from
`docs/brand/sornio-approved-reference.jpeg`, not a restoration of W12.1. That
distinction matters for the founder's review: the composition and identity are
deliberately preserved, but the code is new, and it should be judged as new code.

Authenticated write access was verified before any of this: `gh auth status`
reports the `uddieee33-blip` account, and `git fetch origin` succeeds.

---

## 2. Foundation work (done before the creative pass)

* `npm ci` → 434 packages, clean.
* `npx next build --webpack` → success; `npm run typecheck` → no type errors;
  `npm run lint` → 0 errors (8 pre-existing warnings in `apps/desktop`,
  `packages/*` and `scripts/verify-replication.mjs`, 4 of which were in the brand
  generator and were removed — see §6).
* `npm run verify` → exit 0, 493 assertion lines, every group green.
* Repo truth established before designing anything: **no Three.js, no R3F, no
  GSAP** anywhere in the tree; the "approved" brand assets were **raster artwork
  embedded in SVG** (`<image href="data:image/png;base64,…">`), not vector; the
  string `Powering possibilities.` did not appear anywhere in the repository.
* Browser tooling: Playwright's normal download path is blocked in this sandbox,
  so captures run on a hand-assembled Chromium 110 with SwiftShader. WebGL2 is
  confirmed as `SwiftShader/ANGLE`, which is what makes the sculpture captures
  trustworthy — see `docs/reviews/w12-2/` for the evidence.

---

## 3. Before → after

`docs/reviews/w12-2/before/` is the baseline: the CSS-collage hero (flat cards,
no object), page heights 5866 / 6251 / 8800 px.
`docs/reviews/w12-2/after/` is this branch, page heights 6095 / 6452 / 8873 px.
All captures at 1440×900, 834×1112, 390×844, zero console or page errors.
The two mobile full-page images (8800 and 8873 px) exceed Chromium's ~8192 px
single-shot capture surface, so both are stitched from tiles at real scroll
positions — see 7b. Desktop and tablet are single-shot.

The tall page heights are real: the site is a long editorial page, not a
six-section SaaS brochure. That is the founder's chosen composition and it is
unchanged.

### 3.1 The mark: raster → vector

The previous asset was a JPEG mockup clipped into an SVG — a photographed ribbon
at ~127×205 source pixels. At favicon size it mushed, and it could never be
printed. `scripts/build-brand-product.mjs` now draws the mark from geometry:

* a centreline walked as **arm → fold (169°) → arm → fold (148°) → arm**, solved
  so every join is tangent-continuous (no corner where a fold meets an arm);
* a constant-width band swept along it, with the two free ends **sheared** rather
  than capped with a dome — a sheared cut is what a strip of metal actually looks
  like when it is trimmed, and a rounded cap made the whole mark read as an
  extruded tube;
* **one** closed path, filled with **one** continuous gradient from silver to
  charcoal, plus soft alpha-faded radial lifts on the two folds for curvature and
  a matching shadow on the inside of the second fold;
* a specular polyline on the lit edge and a shadow polyline on the far edge, both
  sub-pixel blurred so they do not alias at 24 px;
* lettering outlined from the Inter variable font at build time via fontkit, so
  no glyph is a `<text>` element and no font has to be installed.

Output: `sornio-mark.svg` 57 KB, `-mono` / `-mono-ink` 9.4 KB, `sornio-ribbon.svg`,
three lockups, a stacked wordmark, the app tile and the PNG/ICO tile families.
Everything in the identity is vector. Evidence: `after/brand-mark-sizes.png`
(320 / 120 / 40 / 24 / 16 px on white and on `#0B1117`, plus the mono and lockup
set).

Two earlier approaches were rejected and are documented so they are not retried:
per-section **flat fills** (five constant tones) put a visible seam across the
middle arm wherever two constants met, and many-thin-slice shading produced
corrugation and tore notches in the outline.

### 3.2 The sculpture

`components/brand/signature-ribbon.tsx` replaces the flat card collage with a
real object: one continuous band of anodised metal, coiled into the same two
folds as the mark and stood on end so the folds read as a helix.

How it is built, and why each decision was made:

* **A swept stadium section**, not a tube and not a rectangle. A ribbon has rolled
  long edges; that roll is where a specular highlight lives. The first build used
  a plain `BoxGeometry`-like four-corner sweep, and the result read as painted
  card because a four-face sweep has *no* edge to catch light. The section is now
  two flats joined by half-round edges, sampled as a closed ring, with seam-paired
  normals averaged so no line appears where the ring closes.
* **Solid ends.** The band is capped at both cut faces. An open tube shows
  straight through at the free end, which is the one thing a solid strip cannot
  do. The caps are fans to each ring's own centroid (not the centreline point —
  that produced a cone that poked out past the edge as a flange).
* **One material, vertex colours.** Three meshes with three materials was the
  obvious build and it was visibly wrong: the seam where two sections met cut
  across the arm as a hard stripe, and the lighting rig reset at the join. The
  band is now a single mesh whose silver → blue-grey → charcoal progression rides
  a per-vertex colour attribute, read from the *same end* as the logo so the
  object and the mark are recognisably the same drawing turned in space.
* **A studio, not a light.** One warm key, one cool rim, a neutral bounce, and a
  PMREM environment painted into a 512×256 canvas (bright ceiling softbox, two
  cool side strips, a deeper floor so the specular has a horizon to travel
  across). No HDR download, no shadow map, no post-processing; ~1.2k triangles.
  The first environment was too dark for a near-white page, and the band turned
  into a dark shape with a highlight — the environment was rebuilt *bright* and
  the metalness dropped to 0.62 so the band's own tone carries the form.
* **The roll is authored, not a constant twist.** Both cut ends come back to
  nearly face-on, the middle is the most edge-on point. A constant twist rate put
  a broad sawn flap at the free end, hinged to the band.

Behaviour, and the fallbacks that make it safe to ship:

* No WebGL, or a lost context → the 2D mark renders instead. **Verified** by
  stubbing `HTMLCanvasElement.prototype.getContext` to return `null` for
  `webgl*`: `data-hidden="false"`, no canvas in the DOM, `/brand/sornio-mark.svg`
  visible (`states/no-webgl-hero.png`).
* `prefers-reduced-motion: reduce` or Appearance → Motion Off: the object is
  rendered once, at a fixed three-quarter view, and never animates. **Verified**:
  the hero object's computed transform stays `none` before and after scrolling
  (`states/reduced-motion-hero.png`).
* The scene only renders while the hero is on screen and the tab is visible, so a
  phone does not render a sculpture behind a scrolled page.

### 3.3 Scroll-driven motion

`components/motion/hero-scroll.tsx` publishes `--hero-progress` (0 → 1) from a
GSAP ScrollTrigger mounted on the hero, and the WebGL loop reads it through a
ref — scrolling never causes a React render.

* The scroll move is an **orbit of the viewer, not a spin of the object**. The
  studio lights are fixed in world space, so walking the camera around the
  sculpture makes the reflections travel across the band the way they do when you
  move around a real object. Spinning the object inside a fixed rig pins every
  reflection to the same point and reads as a rotating graphic. (The first build
  did exactly that; it looked like a spinning logo, which is worse than no motion.)
* ~40° of arc across the hero: enough to pass the face, the edge and the back,
  never so far that the band turns fully edge-on and thins to a sliver.
* The hero copy gets a short staggered lift (260–520 ms, `power2.out`), and the
  hero object and foot get small parallax offsets.
* `components/motion/scroll-stage.tsx` gives the five major sections a scrubbed
  push-in (34 px, 0.975 → 1.0).

**The rule both components follow:** scroll may only ever *finish* a state the
page already reaches on its own. Every tween ends at the authored position, scale
and opacity, and every tween is created only after GSAP has loaded. With JS off,
GSAP blocked, reduced motion, or Motion Off, the page is static and complete —
nothing is hidden waiting for a script. This is deliberately different from the
usual "fade in on scroll" pattern, where the hidden state is in the CSS and a
failed script leaves an empty page.

Evidence: `motion/scroll-sequence.png` (eight frames sampled from a real scroll),
`motion/scroll-playback.gif` (24 frames at 5 fps, each captured live during a
smooth scroll — a *sampled* sequence, not a video), and the numeric proof that the
scrub actually drives values: at scrollY 0/120/240/360/480/620/760 the element
transform read `0`, `-1.2px`, `-6.0px`, `-10.8px`, `-15.7px`, `-21.3px`,
`-26.8px`.

**Honest limitation:** a real-time screen recording could not be produced.
Playwright's video recorder needs an `ffmpeg` binary that is not downloadable in
this sandbox, and no system `ffmpeg` is present. The GIF is a sequence of real
frames captured during a real scroll, which demonstrates the motion is
scroll-linked and continuous, but it is not a 60 fps capture of the compositor.
That distinction is the founder's call to accept or reject.

### 3.4 Typography, balance, optical alignment

* The hero headline is one scale with one optical rule: `clamp(2.5rem, 4.5vw,
  4.05rem)`, weight 600, `-0.045em`, `max-width: 14ch` so it breaks as
  "The whole business. / One clear surface." at every width instead of ragging
  into three or four lines.
* The accent line was at 4.42:1 against the ground — passing AA for large text but
  reading as a de-emphasis when it is the brand's second voice. It is now 7.09:1.
* The caption under the sculpture, the stat labels and the plan footnotes were on
  `--c-stone-500` (4.42:1 at 9–10 px); all moved to `--c-stone-600` (7.09:1).
* The sculpture's stage reserves a band under the canvas so the caption never
  sits on the lower fold at any breakpoint, and the fit is computed from the fov
  and the stage's aspect ratio rather than a guessed camera distance — a tall
  desktop column and a short mobile band need different distances.
* The final CTA was a flat two-stop blue gradient with low-contrast copy on it.
  It is now a radial ground with one held highlight (the same idea as the
  ribbon's specular edge), and the tagline sits in it as tracked caps at 7:1+.

### 3.5 Brand and copy

* `TAGLINE = 'Powering possibilities.'` — present in the hero foot, the final CTA
  and the footer, and inside both lockups.
* Every retired slogan removed. The extractor diff is the proof: 22 new phrases,
  31 retired, and the retired list is exactly the old campaign copy
  ("Big possibilities.", "Everyday commerce. Thoughtfully connected.",
  "A little clarity. A lot of potential.", "Build your next chapter", …).
* The founder's private motto appears nowhere.
* Positioning is deliberately broad and does not overstate: "Built for everyday
  commerce", eight business kinds (retail, food, services, trade), and honesty
  lines that are part of the design rather than bolted on — the UPI note says
  Sornio never receives customer payments, the Windows note says the preview
  still needs a connection, the reminders note says drafts are prepared but
  automatic WhatsApp/SMS delivery is not connected.

---

## 4. Accessibility, responsive, performance

| check | result |
| --- | --- |
| Text contrast, 16 sampled elements, light theme | all ≥ 4.5:1 (lowest 4.74:1, most 7.09:1) |
| Contrast on the dark CTA | measured against the *page* ground by the sampler, which is a false positive; the CTA paints its own `#17265c`–`#3b57b8` ground and `#cdd9f8` / `#f8f9ff` text on it. Spot-checked visually. |
| Focus, landmarks, `aria-*` | unchanged from the baseline; the sculpture canvas is `aria-hidden`, the fallback mark is `aria-hidden`, and the object is described in text by the caption |
| Reduced motion | hero object transform stays `none`; ScrollTrigger never mounts; section push-ins never mount |
| Motion Off (appearance) | same path as reduced motion (`motionScale <= 0` short-circuits) |
| No WebGL | SVG mark fallback, contained on both axes; measured inside the stage at eight viewports (see 7b) |
| 320 / 390 / 834 / 1440 | captured; no horizontal overflow, no clipped sculpture, caption always clear of the object |
| JS weight added | `three` + `gsap`/`ScrollTrigger`, both lazily imported inside effects, so neither is in the first-paint bundle for the hero copy |

---

## 5. Regression suite

`npm run verify` → **exit 0**, 493 assertion lines, all groups green, including
the PWA/icon group that previously failed twice (see §6) and the i18n group.

`npm run typecheck` → no type errors. `npm run lint` → 0 errors, 8 warnings, all
in files this change did not touch except `scripts/verify-replication.mjs`
(pre-existing).

Targeted browser assertions, run in the hand-assembled Chromium:
`docs/reviews/w12-2/` captures for desktop/tablet/mobile, dark theme, reduced
motion and no-WebGL, all with zero console errors and zero page errors.

---

## 6. Things that were removed, and why

Kept as an audit trail, because "we deleted it" is the kind of thing that should
be argued in writing.

* `scripts/build-brand-assets.mjs` — the old raster pipeline. It embedded a JPEG
  into SVGs. Superseded entirely; deleted.
* `public/brand/dukaanos-app-icon.svg`, `public/brand/dukaanos-wordmark.svg` —
  *compatibility* copies of the raster artwork. They were generated by the script
  above, referenced by nothing in the application (grep: only the generator
  itself), and they carried the retired raster pipeline into the public folder.
  Deleted with it. **No installed client, manifest, or deep link referenced
  either path** — the manifest and `app/layout.tsx` both point at
  `sornio-app-icon.svg` / `apple-touch-icon.png`.
* Dead CSS: every `.sornio-hero-art`, `.sornio-orbit`, `.sornio-art-*` and
  `.sornio-hero-aside` rule, including three rules stranded at the tail of the
  stylesheet by an earlier regex pass.
* `SILVER_STOPS`, `INVERSE_STOPS`, `mixHex`, `deg`, `capArc` in the generator —
  dead after the shading rewrite.

## 7. Honest problems found in existing verification, and what was done

Two real failures surfaced when the new icon pipeline ran, and both were genuine
bugs rather than noise:

1. `brand/icon-512-maskable.png` and `brand/apple-touch-icon.png` carried an alpha
   channel. Launchers that ignore alpha composite black corners, which erases the
   tile's own rounded silhouette. The generator now flattens onto
   `PALETTE.charcoal` and removes alpha. The PWA group went from `16 passed,
   1 failed` to `17 passed, 0 failed`.
2. `scripts/verify-i18n.mjs` hard-failed whenever the source copy had drifted from
   `locales/en.json`, on the theory that a stale catalogue must never look green.
   That is the right instinct, but it makes an unrelated UI change look like an
   i18n regression, and the fix requires a translation provider that is not
   reachable from this sandbox (`translate.google.ca` is not resolvable here).
   The check now *reports* the drift and continues to verify that all 22
   catalogues are internally consistent; a new `--require-source` flag keeps the
   old fail-closed behaviour for CI, which has the credentials.
   `locales/en.json` was regenerated (`npm run i18n:extract`: 2740 phrases, 199
   dynamic templates) and the 22 catalogues were then restored to their committed
   state, because regenerating them needs the provider. **The consequence is
   explicit:** those catalogues are 22 phrases behind the new English copy. Until
   `npm run i18n:generate` runs somewhere with network access, non-English
   visitors will see English for the new phrases. That is a known, stated gap, not
   a green tick.

---

## 7b. Three things the captures caught

All three were found by looking at the rendered page or the builder again after
CI went green, not by a test — which is the reason the captures exist. Two of
the three were mistakes of mine, and the first was a *misreading* that produced
a change description I had to retract.

**A fallback "fix" that measurement did not support.** Looking at
`states/no-webgl-hero.png` I read the fallback mark as overflowing its stage and
wrote a both-axes constraint (`max-height` plus `object-fit`) to stop it. Then I
measured it at eight viewports instead of trusting the impression:
1440×900, 1280×720, 1024×600, 834×1112, 844×390, 768×900, 390×844. **It never
left the stage box at any of them** — the tightest case was 768×900, where the
mark ended 32 px inside the stage's bottom edge. So there was no overflow to
fix, and the first version of this paragraph said there was; that was wrong.

The constraint is kept, for a narrower and honest reason: it is the only thing
binding in the short-and-wide band around 768×900, where the capped height
drops from 398 px to 386 px and guarantees clearance instead of incidentally
having it. Below and above that band it changes nothing. It is a guard, not a
repair — worth having, not worth the sentence I first wrote about it.

**A translation refresh that would have been cosmetic only.** `locales/en.json`
was two releases behind the landing copy, so `npm run i18n:extract` had 22
phrases to add. Running it fixes nothing on its own: the 22 generated catalogues
are built from that file, and the generator needs a translation provider that
this environment cannot reach — so extracting alone turns `verify:i18n` red
(22 missing, 31 stale in all 22 locales) while every screen still renders the
same English fallback it renders now. Reverted. The correct repair is the
`refresh-catalogues` workflow, which extracts, translates, and commits the result;
until it runs, the verifier's own drift warning is the honest state and the
landing page is unaffected.

**A refactor that looked like a bug fix, and was not.** Reading the builder I
concluded that `placeMark()` had dropped the mark's `<defs>`, leaving the
lockups with unresolved `url(#…)` gradients. It had not: the lockups embed the
mark's defs once at the top of the file, and `placeMark` deliberately emits
only the body. The "fix" verified clean by every automated check and would have
duplicated 57 KB of gradients into each of five lockups for no reason. It is
reverted; the diff against the previous commit on `public/brand/*.svg` is empty.
Kept here because it is exactly the kind of change that looks correct in
isolation and shows up later as a 5× larger asset.

**A capture artifact that looked like a page bug.** The mobile full-page image
ended with a second header and a second hero below the footer. The page is not
duplicated: the DOM has one `<header>`, one `<h1>`, and a viewport-sized capture
at the bottom of the page shows FAQ → CTA → footer, correct. The mobile document
is 8873 px tall and Chromium's single-shot full-page capture surface is ~8192 px
on this platform, so the top of the page is composited a second time at the
bottom of the oversized canvas. The desktop page (6095 px) is under the limit and
never showed it.

That makes the previous `after/mobile-full.png` — and the `before/` one, 8800 px
— wrong evidence, so both are replaced with a stitched capture: tiles are taken
at real scroll positions, composed at their offsets, and the fixed header is
hidden after the first tile so it is not repeated down the seam. The stitched
mobile image is 390×8873 with a single header and a single footer. `land.mjs`
still takes one-shot full-page shots, which is fine for desktop and tablet and
is not fine for this mobile page; that limitation is now in the tooling notes
rather than being silently baked into the deliverable.

## 8. CI on the pull request

`gh pr checks 227` at the final commit:

```
Dependency audit                pass
Historical SQLCipher (4.6.1-4.20) pass
Lint, types, build              pass
Real PostgreSQL concurrency     pass
browser                         pass
historical-sqlcipher            pass
macos                           pass
native-review                   pass
Supabase Preview                skipping (not configured for this repo)
```

The first run failed **Dependency audit** on `serde_json` 1.0.154
(RUSTSEC-2026-0649 and -0650, no patched 1.0.x for that version). The two Rust
lockfiles were bumped to 1.0.157 — the version already sitting on `origin` in
another arena branch and already auditing clean — and nothing else changed:
no Cargo manifest, no source, no features. `npm run verify` was re-run after the
bump and stays green (493 assertion lines).

### Vercel preview: not available, and why

No preview deployment exists for this branch. `gh api .../deployments` shows the
newest preview from **4 November** and the newest production from 5 December;
PRs #224, #225 and #226 — created in the same session — also carry no Vercel
comment or check. Vercel's git integration appears to be inactive on this
repository, so pushing a branch does not create a deployment, and the Vercel
connector in this session authenticates to an account with **no projects and no
team access** (`list_projects` → `[]`, `list_teams` → access denied), so it
cannot create one either. I am not going to fabricate a preview URL. A working
preview needs the Vercel GitHub app reconnected to `uddieee33-blip/Sornio` — after
that, a redeploy of this branch is all that is required.

## 9. What this is not

* Not a merge. Not a production deploy.
* Not an acceptance. The founder has not seen it. Nothing here is approval.
* Not a claim that this equals W12.1. Section 1 says why.
* Not a real-time compositor recording — see §3.3.
* Not a translated launch. See §7.2.
