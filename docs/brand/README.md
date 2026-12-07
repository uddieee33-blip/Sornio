# Approved Sornio artwork

The source of truth is `sornio-approved-reference.jpeg`, supplied by the owner
on 24 October 2026. It shows a folded ribbon with silver, muted blue-gray, and
dark overlapping faces. The conventional curved letter S introduced in PR #97
was not the approved mark.

`node scripts/build-brand-product.mjs` generates every brand asset from a
single vector master — there is no raster step in the identity any more. The
mark is a folded band drawn from a tangency-solved centreline (two arms, two
hairpin folds, 169° and 148° turns) swept at a constant width, filled in five
shaded sections and finished with a specular edge and a shadow edge. Output:

| file | use |
| --- | --- |
| `sornio-mark.svg` | the mark on light grounds, 32 KB |
| `sornio-mark-mono.svg` | `currentColor` single-ink mark |
| `sornio-mark-mono-ink.svg` | charcoal single-ink mark for light surfaces |
| `sornio-ribbon.svg` | the mark at display size |
| `sornio-lockup-light.svg` | mark + wordmark + tagline, 545 × 142 |
| `sornio-lockup-dark.svg` | inverse lockup for charcoal grounds |
| `sornio-lockup-mono-dark.svg` | single-ink lockup for dark surfaces |
| `sornio-wordmark.svg`, `sornio-wordmark-stacked.svg` | horizontal and stacked |
| `sornio-app-icon.svg`, `icon-192/512.png`, `icon-512-maskable.png`, `apple-touch-icon.png` | tiles |

Every one of these is real vector geometry: the lettering is outlined from the
Inter variable font at build time (fontkit), so no font has to be installed and
no glyph is a `<text>` element that a missing font could re-set.

`docs/brand/sornio-approved-reference.jpeg` remains the approved *reference* for
the identity — a folded silver ribbon on charcoal. The master above is an
original drawing of that idea, not a trace of the photograph, which is why it
scales to a favicon and to a two-metre print without a raster artefact. The
previous `dukaanos-app-icon.svg` / `dukaanos-wordmark.svg` compatibility copies
were deleted with the retired raster pipeline in W12.2; nothing in the
application referenced them.

The wordmark lettering remains live theme-aware text and inherits the existing
foreground tokens. The existing Monsoon and Graphite IDs now provide Sornio Dawn and Sornio Dusk,
so saved choices continue to resolve. System matching and the quick mode toggle
use that same pair. Density, motion, text size and privacy preferences remain
available, together with the other eight palettes.

Visible names, translations, passkey display names and Windows output filenames
use Sornio. Storage keys, backup product identifiers, credential relying-party
IDs, namespaces and established deployment URLs retain compatibility values.
New landing phrases use English fallbacks pending native translation review.

The generator uses `sharp`, already installed by the locked Next.js dependency.
All output files are committed, so production does not run this generator.
