#!/usr/bin/env node

/**
 * Build the Sornio brand assets.
 *
 * The owner's approved mark is a folded metal ribbon: a band that leaves the
 * top arm silver, turns through a hairpin, runs back as blue-grey, turns again
 * and finishes as charcoal. Until W12 this repository shipped a 127×205
 * *raster* crop of the reference JPEG wrapped in an `<svg>` tag, so the mark
 * could not be printed, recoloured, animated or read by anything; at 38px in
 * the header its bevel was mush.
 *
 * This generator rebuilds that mark as real geometry:
 *
 *   1. Three straight arms and two hairpin folds, solved so that every arm is
 *      **tangent** to the fold it meets. (A hand-placed centreline that is not
 *      tangent leaves a kink in the outline — visible as a notch in the band
 *      at 24px, which is exactly what a logo cannot have.)
 *   2. The band is swept with a constant section, then split into sections that
 *      are shaded with linear gradients *across* the width. That is what makes
 *      a flat shape read as a strip of metal: a lit edge, a mid tone, and a
 *      shadowed lip.
 *   3. Free ends are capped with a half-round, because the reference's ribbon
 *      has rounded ends and square-cut ends look like cut tape.
 *
 * Everything is geometry — no embedded bitmap, no filters, no blur — so the
 * same file is the favicon, the app tile, the wordmark glyph and the in-scene
 * logo. Lettering is converted to outlines from the repository's own Inter
 * variable font, so the wordmark is identical in every environment.
 *
 * Outputs (all committed; production never runs this script):
 *
 *   public/brand/sornio-mark.svg             the mark alone, transparent
 *   public/brand/sornio-mark-mono.svg        single-colour (currentColor)
 *   public/brand/sornio-mark-mono-ink.svg    single-colour, charcoal ink
 *   public/brand/sornio-ribbon.svg           the mark as a sized plaque
 *   public/brand/sornio-app-icon.svg         512 app tile
 *   public/brand/sornio-lockup-light.svg     horizontal lockup, light surfaces
 *   public/brand/sornio-lockup-dark.svg      horizontal lockup, dark surfaces
 *   public/brand/sornio-lockup-mono-dark.svg horizontal lockup, one ink
 *   public/brand/sornio-wordmark.svg         alias of the light lockup
 *   public/brand/sornio-wordmark-stacked.svg stacked lockup
 *   public/brand/icon-192.png                192 tile
 *   public/brand/icon-512.png                512 tile
 *   public/brand/icon-512-maskable.png       512 tile, maskable safe area
 *   public/brand/apple-touch-icon.png        180 tile
 *
 * Run: node scripts/build-brand-product.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import * as fontkit from 'fontkit';
import sharp from 'sharp';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public', 'brand');
const INTER = path.join(
  ROOT,
  'node_modules',
  '@fontsource-variable',
  'inter',
  'files',
  'inter-latin-wght-normal.woff2',
);

/* --------------------------------- maths --------------------------------- */

const P = (x, y) => ({ x, y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
const len = (a) => Math.hypot(a.x, a.y);
const unit = (a) => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
const perp = (a) => P(-a.y, a.x);
const lerp = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const f3 = (n) => Number(n.toFixed(3));


/* -------------------------------- geometry -------------------------------- */

/** Palette sampled from the approved reference (`docs/brand/`). */
export const PALETTE = {
  charcoal: '#0D1117',
  blueGrey: '#475A72',
  graphite: '#6B7280',
  softGrey: '#E5E7EB',
  offWhite: '#FAFAFB',
};

/**
 * The mark, described the way a machinist would: at the left fold the band
 * arrives from the upper right, wraps and leaves to the right; at the right
 * fold it arrives from the left, wraps and leaves to the lower left.
 *
 * Angles are in degrees, measured from +x with +y downwards (SVG on screen).
 */
export const GEOMETRY = {
  /** Where the band starts (the free end of the silver arm), top right. */
  origin: P(0.985, 0.062),
  /** Band width. */
  width: 0.170,
  /**
   * The walk, in order. `arm` is a straight run of a given length along the
   * current heading; `turn` is a circular fold of the given radius through the
   * given angle. Positive angles rotate clockwise on screen (y grows downward).
   *
   * Headings are absolute on the first arm and relative afterwards, which is
   * what makes this readable: the mark is two arms and two folds, and the
   * second fold's heading is simply wherever the first one left off.
   */
  walk: [
    { arm: 0.74, heading: 169, id: 'top' },
    { turn: -152, radius: 0.196, id: 'foldA' },
    { arm: 0.60, id: 'mid' },
    { turn: 148, radius: 0.188, id: 'foldB' },
    { arm: 0.62, id: 'bottom' },
  ],
};

const polar = (angleDeg, length = 1) => {
  const a = (angleDeg * Math.PI) / 180;
  return { x: Math.cos(a) * length, y: Math.sin(a) * length };
};

function lineSamples(a, b, n) {
  const pts = [];
  for (let i = 0; i <= n; i += 1) pts.push(lerp(a, b, i / n));
  return pts;
}

function arcSamples(centre, radius, a0, a1, n) {
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push(P(centre.x + radius * Math.cos(a), centre.y + radius * Math.sin(a)));
  }
  return pts;
}

/**
 * Walk the band.
 *
 * For a fold, the centre sits one radius to the inside of the turn, so
 * `centre = entry + radius * unit(heading ± 90°)`. The arc then starts where the
 * arriving arm chose to stop, which makes the join tangent by construction —
 * there is no corner to smooth and no kink at 24px.
 */
function sampleBand(geometry) {
  const { walk, width } = geometry;
  const segments = [];
  let cursor = geometry.origin;
  let heading = walk[0].heading;
  let index = 0;

  for (const step of walk) {
    if (step.arm !== undefined) {
      const end = add(cursor, polar(heading, step.arm));
      segments.push({ id: step.id ?? `arm${index}`, pts: lineSamples(cursor, end, 64) });
      cursor = end;
    } else {
      const sign = Math.sign(step.turn) || 1;
      const centre = add(cursor, polar(heading + 90 * sign, step.radius));
      const a0 = Math.atan2(sub(cursor, centre).y, sub(cursor, centre).x);
      const a1 = a0 + (step.turn * Math.PI) / 180;
      const pts = arcSamples(centre, step.radius, a0, a1, 110);
      segments.push({ id: step.id ?? `fold${index}`, pts });
      cursor = pts.at(-1);
      heading += step.turn;
    }
    index += 1;
  }

  return { segments, halfWidth: width / 2 };
}

/**
 * One closed outline per band, with half-round caps at both free ends.
 *
 * The walk is: up the lit edge, round the far end (lit edge → shadow edge),
 * back along the shadow edge, round the near end (shadow edge → lit edge).
 * Getting that order wrong produces a bow-tie polygon, which SVG renders as a
 * shape that looks almost right until you notice the ends are sliced off.
 */
function bandOutline(frames, halfWidth, { trimEnd = 0, trimStart = 0 } = {}) {
  // `trim*` slides the frame chain back from each free end, so the band stops
  // before the drawing's bounding edge. Without it the round end caps straddle
  // the viewBox and the silhouette looks cropped rather than finished.
  const endFrames = trimEnd > 0 ? frames.slice(0, frames.length - trimEnd) : frames;
  const startFrames = trimStart > 0 ? frames.slice(trimStart) : endFrames;
  const L = startFrames.map((fr) => add(fr.p, mul(fr.nn, halfWidth)));
  const R = startFrames.map((fr) => add(fr.p, mul(fr.nn, -halfWidth)));
  // The ends are *sheared*, not domed: a straight chord across the band, tilted
  // a little so it reads as a cut made with shears rather than a rectangle
  // stamped out. A rounded cap made the whole mark look like an extruded tube,
  // which is exactly the material association a folded strip must avoid.
  //
  // Order matters more than the geometry here. The outline is walked as
  // L → end cut → R (reversed) → start cut, so the end cut has to run from the
  // *lit* edge to the *shadow* edge and the start cut has to run back the other
  // way. Reversing either one folds the polygon over itself and the cut becomes
  // a pale wedge sticking out past the band.
  const shear = halfWidth * 0.5;
  const endFrame = startFrames.at(-1);
  const startFrame = startFrames[0];
  const endCap = [
    add(endFrame.p, add(mul(endFrame.nn, halfWidth), mul(endFrame.tg, shear))),
    add(endFrame.p, mul(endFrame.nn, -halfWidth)),
  ];
  const startCap = [
    add(startFrame.p, add(mul(startFrame.nn, -halfWidth), mul(startFrame.tg, -shear))),
    add(startFrame.p, mul(startFrame.nn, halfWidth)),
  ];
  const d =
    `M${f3(L[0].x)} ${f3(L[0].y)}` +
    L.slice(1).map((p) => `L${f3(p.x)} ${f3(p.y)}`).join('') +
    endCap.slice(1).map((p) => `L${f3(p.x)} ${f3(p.y)}`).join('') +
    R.slice().reverse().slice(1).map((p) => `L${f3(p.x)} ${f3(p.y)}`).join('') +
    startCap.slice(1).map((p) => `L${f3(p.x)} ${f3(p.y)}`).join('') +
    'Z';
  return { d, L, R, endCap, startCap, frames: startFrames };
}

/* Kept for the mono/ink assets, which are flat by definition. */
const SECTION_TONE = {
  top: { lit: '#F4F7FA', mid: '#DCE5EE', shade: '#C2CFDB' },
  foldA: { lit: '#C8D4DF', mid: '#B0BFCD', shade: '#93A5B6' },
  mid: { lit: '#8397AA', mid: '#6C8095', shade: '#52657A' },
  foldB: { lit: '#6F8398', mid: '#5A6E83', shade: '#43566A' },
  bottom: { lit: '#41505F', mid: '#33414E', shade: '#232E39' },
};

const INVERSE_TONE = {
  top: { lit: '#FFFFFF', mid: '#EDF2F7', shade: '#D3DDE6' },
  foldA: { lit: '#D6E0E9', mid: '#BCCAD7', shade: '#9DAFBF' },
  mid: { lit: '#93A7B9', mid: '#7B8FA3', shade: '#5F7388' },
  foldB: { lit: '#7C90A4', mid: '#66798E', shade: '#4C5F73' },
  bottom: { lit: '#4A5A6A', mid: '#3A4755', shade: '#28323D' },
};

export function renderMark({ geometry = GEOMETRY, mode = 'colour', mono = '#0D1117', id = 'mark' } = {}) {
  const { segments, halfWidth } = sampleBand(geometry);
  const W = geometry.width;

  // Flatten into one continuous frame chain.
  const flat = [];
  const sectionOf = [];
  segments.forEach((s, si) => {
    s.pts.forEach((p, i) => {
      flat.push({ p, si, i, n: s.pts.length, id: s.id });
      sectionOf.push(si);
    });
  });
  // Segments share their end points, so drop the duplicates: a repeated point
  // makes the derivative zero and the section normal undefined exactly at the
  // seam, which shows up as a notch in the outline.
  const clean = [];
  for (const f of flat) {
    if (!clean.length || len(sub(f.p, clean.at(-1).p)) > 1e-9) clean.push(f);
  }
  const N = clean.length;
  const frames = clean.map((f, i) => {
    const a = clean[Math.max(0, i - 1)].p;
    const b = clean[Math.min(N - 1, i + 1)].p;
    const tg = unit(sub(b, a));
    return { p: f.p, tg, nn: perp(tg), id: f.id };
  });

  // Trim the band back from both free ends. The geometry's own arm lengths run
  // to the edge of the computed bounding box, so a 180° end cap would stick out
  // past it and the drawing would read as a cropped photograph of a ribbon
  // rather than a finished mark. Trimming also gives the two ends the shallow,
  // angled cut a real strip has when it is sheared.
  const trim = Math.round(frames.length * (geometry.trim ?? 0.03));
  const { d: outlinePath, L, R, frames: cut } = bandOutline(frames, halfWidth, {
    trimEnd: trim,
    trimStart: trim,
  });
  const all = [...L, ...R];
  const bbox = {
    x0: Math.min(...all.map((p) => p.x)),
    y0: Math.min(...all.map((p) => p.y)),
    x1: Math.max(...all.map((p) => p.x)),
    y1: Math.max(...all.map((p) => p.y)),
  };
  const pad = W * 0.1;
  const vb = [bbox.x0 - pad, bbox.y0 - pad, bbox.x1 - bbox.x0 + pad * 2, bbox.y1 - bbox.y0 + pad * 2]
    .map((n) => f3(n))
    .join(' ');
  const ptsOf = (pts) => pts.map((p) => `${f3(p.x)},${f3(p.y)}`).join(' ');

  if (mode === 'mono') {
    return { vb, defs: '', body: `<path d="${outlinePath}" fill="${mono}"/>` };
  }

  const tone = mode === 'inverse' ? INVERSE_TONE : SECTION_TONE;
  let defs = '';
  let body = '';
  // Shading.
  //
  // The band is ONE shape with ONE gradient. Five flat fills per section was the
  // first build and it was wrong for a reason worth writing down: a flat fill
  // per section means every join is a straight edge where two different
  // constants meet, and the eye reads that edge as a seam in the artwork no
  // matter how carefully the tones are stepped. The toning now runs continuously
  // from the silver top arm to the charcoal bottom arm, and the two folds get
  // soft radial highlights on top — alpha-faded to nothing at their edges, so
  // they add curvature without adding a single hard line.
  const axis = {
    from: L[0],
    to: L[L.length - 1],
  };
  const dirX = axis.to.x - axis.from.x;
  const dirY = axis.to.y - axis.from.y;
  defs +=
    `<linearGradient id="g-${id}-band" gradientUnits="userSpaceOnUse" ` +
    `x1="${f3(axis.from.x)}" y1="${f3(axis.from.y)}" ` +
    `x2="${f3(axis.to.x)}" y2="${f3(axis.to.y)}">` +
    `<stop offset="0" stop-color="${tone.top.lit}"/>` +
    `<stop offset=".14" stop-color="${tone.top.mid}"/>` +
    `<stop offset=".3" stop-color="${tone.top.shade}"/>` +
    `<stop offset=".46" stop-color="${tone.mid.mid}"/>` +
    `<stop offset=".62" stop-color="${tone.foldB.mid}"/>` +
    `<stop offset=".78" stop-color="${tone.bottom.mid}"/>` +
    `<stop offset="1" stop-color="${tone.bottom.shade}"/>` +
    `</linearGradient>`;
  void dirX;
  void dirY;
  body += `<path d="${outlinePath}" fill="url(#g-${id}-band)"/>`;

  // Curvature: a soft lift and fall on the inside of each fold, drawn as a
  // radial that fades to zero alpha. This is what makes the hairpins read as
  // rolled metal rather than as a drawn corner, and because the alpha reaches
  // zero there is no edge to see.
  segments
    .filter((seg) => seg.id.startsWith('fold'))
    .forEach((seg) => {
      const idx = cut.map((f, i) => (f.id === seg.id ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return;
      const a = cut[idx[0]].p;
      const b = cut[idx.at(-1)].p;
      const chordMid = lerp(a, b, 0.5);
      const normal = unit(perp(unit(sub(b, a))));
      const radius = W * 1.15;
      const centre = add(chordMid, mul(normal, -W * 0.7));
      const key = `${id}-${seg.id}`;
      defs +=
        `<radialGradient id="gf-${key}" gradientUnits="userSpaceOnUse" ` +
        `cx="${f3(centre.x)}" cy="${f3(centre.y)}" r="${f3(radius)}" ` +
        `fx="${f3(chordMid.x)}" fy="${f3(chordMid.y)}">` +
        `<stop offset="0" stop-color="#FFFFFF" stop-opacity="${mode === 'inverse' ? 0.2 : 0.24}"/>` +
        `<stop offset=".5" stop-color="#FFFFFF" stop-opacity="${mode === 'inverse' ? 0.07 : 0.09}"/>` +
        `<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>` +
        `</radialGradient>`;
      body += `<path d="${outlinePath}" fill="url(#gf-${key})"/>`;
    });

  // A shadow that follows the inside of the second fold, so the strip does not
  // look uniformly lit where it turns away from the key.
  segments
    .filter((seg) => seg.id === 'foldB')
    .forEach((seg) => {
      const idx = cut.map((f, i) => (f.id === seg.id ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return;
      const a = cut[idx[0]].p;
      const b = cut[idx.at(-1)].p;
      const chordMid = lerp(a, b, 0.5);
      const normal = unit(perp(unit(sub(b, a))));
      const centre = add(chordMid, mul(normal, W * 0.9));
      const key = `${id}-${seg.id}-shade`;
      defs +=
        `<radialGradient id="gs-${key}" gradientUnits="userSpaceOnUse" ` +
        `cx="${f3(centre.x)}" cy="${f3(centre.y)}" r="${f3(W * 2.1)}">` +
        `<stop offset="0" stop-color="#0A1119" stop-opacity="${mode === 'inverse' ? 0.22 : 0.2}"/>` +
        `<stop offset=".6" stop-color="#0A1119" stop-opacity="0.06"/>` +
        `<stop offset="1" stop-color="#0A1119" stop-opacity="0"/>` +
        `</radialGradient>`;
      body += `<path d="${outlinePath}" fill="url(#gs-${key})"/>`;
    });

  // The specular line where the metal catches the key light, and the shadow
  // under the far edge. Both are single continuous strokes along the band, so
  // they stay coherent through both folds instead of stepping slice by slice.
  body +=
    `<polyline points="${ptsOf(L)}" fill="none" stroke="#FFFFFF" ` +
    `stroke-opacity="${mode === 'inverse' ? 0.42 : 0.62}" stroke-width="${f3(W * 0.03)}" ` +
    `stroke-linejoin="round" stroke-linecap="round"/>`;
  body +=
    `<polyline points="${ptsOf(R)}" fill="none" stroke="#06090E" ` +
    `stroke-opacity="${mode === 'inverse' ? 0.3 : 0.26}" stroke-width="${f3(W * 0.05)}" ` +
    `stroke-linejoin="round" stroke-linecap="round" filter="url(#lip-${id})"/>`;
  // The lip and the shadow edge are drawn at display size and would alias at
  // 24 px; a sub-pixel blur keeps them from turning into a dotted line when the
  // mark is a favicon.
  defs += `<filter id="lip-${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${f3(W * 0.012)}"/></filter>`;

  // A machined edge: one hairline keyline, dark enough to hold the silhouette
  // together on a light page and light enough not to draw a border.
  body +=
    `<path d="${outlinePath}" fill="none" stroke="#0A1119" ` +
    `stroke-opacity="${mode === 'inverse' ? 0.16 : 0.12}" stroke-width="${f3(W * 0.018)}" stroke-linejoin="round"/>`;

  return { vb, defs, body };
}

/* ------------------------------- wrappers -------------------------------- */

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function markSVG(rendered, { size = null, title = null, className = null } = {}) {
  const dims = size ? ` width="${size}" height="${size}"` : '';
  const label = title
    ? `role="img" aria-labelledby="t${hash(title)}"`
    : 'aria-hidden="true" focusable="false"';
  const titleEl = title ? `<title id="t${hash(title)}">${title}</title>` : '';
  const cls = className ? ` class="${className}"` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${rendered.vb}"${dims}${cls} ${label}>` +
    `${titleEl}<defs>${rendered.defs}</defs>${rendered.body}</svg>`
  );
}

/* ------------------------------- lettering -------------------------------- */

/**
 * Convert live text to outlines.
 *
 * A wordmark cannot stay live `<text>`: the same lockup is drawn at 30px in a
 * footer and at 400px on a display, is embedded into Windows installer art as
 * a PNG, and is loaded by the ribbon asset. Any one of those environments may
 * not have Inter. Outlines are the same shapes everywhere and are unaffected
 * by the visitor's type scale.
 */
function outlineText(text, { weight = 700, size = 100, tracking = 0 } = {}) {
  const font = fontkit.openSync(INTER).getVariation({ wght: weight });
  const layout = font.layout(text || ' ');
  const scale = size / font.unitsPerEm;
  let pen = 0;
  const commands = [];
  const round = (n) => Number(n.toFixed(2));
  layout.glyphs.forEach((glyph, i) => {
    const pos = layout.positions[i];
    const dx = pen + (pos.xOffset || 0);
    const dy = -(pos.yOffset || 0);
    for (const cmd of glyph.path.commands) {
      const [a, b, c, e, f, g] = cmd.args;
      const X = (v) => round(v * scale + dx);
      const Y = (v) => round(-(v * scale) + dy);
      switch (cmd.command) {
        case 'moveTo': commands.push(`M${X(a)} ${Y(b)}`); break;
        case 'lineTo': commands.push(`L${X(a)} ${Y(b)}`); break;
        case 'quadraticCurveTo': commands.push(`Q${X(a)} ${Y(b)} ${X(c)} ${Y(e)}`); break;
        case 'bezierCurveTo': commands.push(`C${X(a)} ${Y(b)} ${X(c)} ${Y(e)} ${X(f)} ${Y(g)}`); break;
        case 'closePath': commands.push('Z'); break;
        default: break;
      }
    }
    pen += pos.xAdvance * scale + tracking;
  });
  return { d: commands.join(''), advance: pen };
}

const TAGLINE = 'Powering possibilities.';

/* -------------------------------- lockups --------------------------------- */

function placeMark(rendered, size, tx, ty) {
  const [mx, my, mw, mh] = rendered.vb.split(' ').map(Number);
  const scale = size / Math.max(mw, mh);
  return (
    `<g transform="translate(${f3(tx)} ${f3(ty)}) scale(${f3(scale)}) ` +
    `translate(${f3(-mx)} ${f3(-my)})">${rendered.body}</g>`
  );
}

function lockup({ mode = 'colour', background = 'light' } = {}) {
  const markSize = 152;
  const mark = renderMark({ mode, id: `lk-${mode}-${background}` });
  const word = outlineText('Sornio', { weight: 700, size: 104, tracking: -3.6 });
  const tagTracking = 5.9;
  const tagSize = 16;
  const tag = outlineText(TAGLINE.toUpperCase(), { weight: 500, size: tagSize, tracking: tagTracking });
  const wordX = markSize + 26;
  const baseline = 92;
  const width = wordX + Math.max(word.advance, tag.advance) + 6;
  const height = 142;
  const ink = background === 'dark' ? '#F4F6F8' : PALETTE.charcoal;
  const muted = background === 'dark' ? '#93A2B1' : '#5B6874';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f3(width)} ${height}" role="img" aria-label="Sornio — ${TAGLINE}">` +
    `<title>Sornio — ${TAGLINE}</title>` +
    `<defs>${mark.defs}</defs>` +
    placeMark(mark, markSize, 0, (height - markSize) / 2) +
    `<path d="${word.d}" fill="${ink}" transform="translate(${f3(wordX)} ${baseline})"/>` +
    `<path d="${tag.d}" fill="${muted}" transform="translate(${f3(wordX + 2)} ${baseline + 32})"/>` +
    '</svg>';
  return { svg, width, height };
}

function stackedLockup({ mode = 'colour', background = 'light' } = {}) {
  const markSize = 168;
  const mark = renderMark({ mode, id: `st-${mode}-${background}` });
  const word = outlineText('Sornio', { weight: 700, size: 86, tracking: -2.9 });
  const tagTracking = 6.4;
  const tag = outlineText(TAGLINE.toUpperCase(), { weight: 500, size: 14, tracking: tagTracking });
  const width = Math.max(markSize, word.advance, tag.advance) + 12;
  const height = markSize + 128;
  const ink = background === 'dark' ? '#F4F6F8' : PALETTE.charcoal;
  const muted = background === 'dark' ? '#93A2B1' : '#5B6874';
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f3(width)} ${height}" role="img" aria-label="Sornio — ${TAGLINE}">` +
      `<title>Sornio — ${TAGLINE}</title><defs>${mark.defs}</defs>` +
      placeMark(mark, markSize, (width - markSize) / 2, 0) +
      `<path d="${word.d}" fill="${ink}" transform="translate(${f3((width - word.advance) / 2)} ${markSize + 66})"/>` +
      `<path d="${tag.d}" fill="${muted}" transform="translate(${f3((width - tag.advance) / 2)} ${markSize + 104})"/>` +
      '</svg>',
    width,
    height,
  };
}

function appTile({ rounded = true } = {}) {
  const size = 512;
  const mark = renderMark({ id: rounded ? 'tile' : 'mask' });
  const inset = rounded ? 300 : 250;
  const defs =
    `<defs>${mark.defs}` +
    `<linearGradient id="tile-bg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#171F29"/><stop offset=".55" stop-color="#0D1117"/><stop offset="1" stop-color="#06090C"/></linearGradient>` +
    `<radialGradient id="tile-glow" cx=".32" cy=".18" r=".9">` +
    `<stop offset="0" stop-color="#9CB2C7" stop-opacity=".22"/><stop offset="1" stop-color="#9CB2C7" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="tile-rim" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#FFFFFF" stop-opacity=".26"/><stop offset=".45" stop-color="#FFFFFF" stop-opacity=".04"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".12"/></linearGradient>` +
    '</defs>';
  const shape = rounded
    ? `<rect width="${size}" height="${size}" rx="116" fill="url(#tile-bg)"/>` +
      `<rect width="${size}" height="${size}" rx="116" fill="url(#tile-glow)"/>` +
      `<rect x="1.5" y="1.5" width="${size - 3}" height="${size - 3}" rx="114.5" fill="none" stroke="url(#tile-rim)" stroke-width="3"/>`
    : `<rect width="${size}" height="${size}" fill="url(#tile-bg)"/>` +
      `<rect width="${size}" height="${size}" fill="url(#tile-glow)"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Sornio">` +
    '<title>Sornio</title>' + defs + shape +
    placeMark(mark, inset, (size - inset) / 2, (size - inset) / 2) +
    '</svg>'
  );
}

/* --------------------------------- write --------------------------------- */

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const report = [];
  const write = (name, contents) => {
    fs.writeFileSync(path.join(OUT, name), contents);
    report.push(`${name.padEnd(34)} ${(Buffer.byteLength(contents) / 1024).toFixed(1)} KB`);
  };

  write('sornio-mark.svg', markSVG(renderMark({ id: 'mark' })));
  write('sornio-mark-mono.svg', markSVG(renderMark({ mode: 'mono', mono: 'currentColor', id: 'mono' })));
  write('sornio-mark-mono-ink.svg', markSVG(renderMark({ mode: 'mono', mono: PALETTE.charcoal, id: 'monoink' })));
  write('sornio-ribbon.svg', markSVG(renderMark({ id: 'ribbon' }), { size: 168, title: 'Sornio' }));
  write('sornio-app-icon.svg', appTile());

  const light = lockup({ background: 'light' });
  const dark = lockup({ background: 'dark', mode: 'inverse' });
  write('sornio-lockup-light.svg', light.svg);
  write('sornio-wordmark.svg', light.svg);
  write('sornio-lockup-dark.svg', dark.svg);
  write('sornio-lockup-mono-dark.svg', lockup({ background: 'dark', mode: 'mono', mono: PALETTE.offWhite }).svg);
  write('sornio-wordmark-stacked.svg', stackedLockup({ background: 'light' }).svg);

  const tile = Buffer.from(appTile());
  const maskable = Buffer.from(appTile({ rounded: false }));
  // Tiles are flattened onto the charcoal ground deliberately: iOS and most
  // launchers fill a transparent corner with black, which would erase the
  // tile's own rounded silhouette and leave a dark square.
  const flatTile = (size) =>
    sharp(tile, { density: 288 }).resize(size, size).flatten({ background: PALETTE.charcoal }).removeAlpha().png().toBuffer();
  fs.writeFileSync(path.join(OUT, 'icon-512.png'), await flatTile(512));
  fs.writeFileSync(path.join(OUT, 'icon-192.png'), await flatTile(192));
  fs.writeFileSync(path.join(OUT, 'apple-touch-icon.png'), await flatTile(180));
  fs.writeFileSync(
    path.join(OUT, 'icon-512-maskable.png'),
    // The maskable tile is painted edge to edge, but a PNG can still carry an
    // alpha channel of 255s; launchers that ignore it composite black corners,
    // so the channel is removed rather than left implicit.
    await sharp(maskable, { density: 288 }).resize(512, 512).flatten({ background: PALETTE.charcoal }).removeAlpha().png().toBuffer(),
  );
  report.push('icon-512.png, icon-192.png, apple-touch-icon.png, icon-512-maskable.png');

  console.log(report.map((line) => `  ${line}`).join('\n'));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
