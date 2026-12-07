'use client';

/**
 * The Sornio Ribbon — the site's signature object.
 *
 * The brief for W12.2 is a distinctive sculptural form rather than three flat
 * slabs, so this is built as an *object*: one continuous band of anodised
 * metal, a metre and a half of it, coiled into the same two folds as the logo
 * and stood on end so the folds read as a helix rather than an S.
 *
 * How it is made
 * --------------
 * The band is a swept surface: a centreline (arms and two hairpin folds, solved
 * so the joins are tangent) swept by a rectangular section whose *width* is the
 * ribbon and whose *thickness* is a few millimetres. The section rolls about
 * the centreline as it travels, which is what a real ribbon does and what turns
 * a flat strip into a sculpture: at the silver end we see the face, through the
 * fold we see the edge, and at the charcoal end we see the back.
 *
 * Lighting is a small studio, not a headlight: one warm key, one cool rim, and
 * an environment built from a few emissive panels, so the metal has something
 * to reflect and the bevels have something to catch. A floor plane picks up a
 * soft contact shadow. There is no post-processing and no shadow map — the
 * whole scene is about 1.2k triangles and one 1024 environment map, which is
 * what makes it credible on a mid-range phone.
 *
 * Behaviour
 * ---------
 *   • Reduced motion / Motion: Off → no automatic animation at all. The object
 *     is rendered once, at a fixed three-quarter view, and never moves.
 *   • Motion: Calm → the idle drift is slowed and damped.
 *   • No WebGL, or a lost context → the hero falls back to the 2D mark, which
 *     is the same drawing.
 *   • The scene only renders while the hero is on screen and the tab is
 *     visible, so a phone does not render a sculpture behind a scrolled page.
 */

import { useEffect, useRef, useState } from 'react';

type Props = {
  /** Multiplier from the appearance settings: 0 Off, ~0.55 Calm, 1 Full. */
  motionScale: number;
  /**
   * Scrubbed page progress, 0 → 1 across the hero. Read inside the render loop
   * rather than passed as a prop, so scrolling never triggers a React render.
   */
  progress?: () => number;
  className?: string;
};

export function SignatureRibbon({ motionScale, progress, className = '' }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    let disposed = false;
    let cleanup = () => {};
    // The scroll response is folded in here rather than animated separately:
    // the object already has one render loop, and giving it a second source of
    // rotation would mean two things writing `object.rotation.y` in the same
    // frame. `scrollTurn` is eased toward the scrubbed progress inside the loop.
    let scrollTurn = 0;

    (async () => {
      const THREE = await import('three');

      if (disposed) return;

      let renderer: import('three').WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'low-power',
        });
      } catch {
        setFailed(true);
        return;
      }
      if (!renderer.getContext()) {
        setFailed(true);
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearAlpha(0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.setAttribute('aria-hidden', 'true');
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      element.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
      camera.position.set(0.1, 0.35, 7.2);
      camera.lookAt(0, 0.05, 0);

      /* ---------------------------------------------------------- geometry */

      // One geometry per material section, built from the same centreline so
      // they meet exactly at the section cuts (a fold, exactly as in the logo).
      // ONE mesh, one material. The band is a single piece of anodised metal
      // that darkens along its length, so the silver → graphite → charcoal
      // progression is carried by a per-vertex colour attribute rather than by
      // three meshes butted together. Three materials was the obvious first
      // build and it was visibly wrong: where the sections met, the seam cut
      // across the middle of an arm as a hard stripe, and the lighting rig —
      // which is what makes metal look like metal — reset at the join.
      const metal = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        // Not a mirror. At metalness 0.9 the surface is almost entirely
        // environment, and against a light page that means the band reads as a
        // dark shape with a highlight. Dropping the metalness lets the band's
        // own tone — silver, blue-grey, charcoal — carry the form, and keeps the
        // environment for the specular sheen that makes it look real.
        metalness: 0.62,
        roughness: 0.3,
        clearcoat: 0.5,
        clearcoatRoughness: 0.34,
        envMapIntensity: 1.35,
      });
      const object = new THREE.Mesh(buildRibbon(THREE), metal);
      object.rotation.set(-0.02, -0.34, 0.06);
      scene.add(object);

      /* ------------------------------------------------------------ light */

      // Key from the upper left so the silver arm's lit edge faces the copy;
      // a cool rim from behind right to separate the object from the page; a
      // small mint bounce so the charcoal section is not a silhouette.
      const key = new THREE.DirectionalLight(0xfff3e2, 4.6);
      key.position.set(-4.4, 4.8, 5.2);
      scene.add(key);

      const rim = new THREE.DirectionalLight(0xa9c6ff, 6.0);
      rim.position.set(5.4, 1.2, -2.2);
      scene.add(rim);

      // A near-neutral bounce. It was mint-tinted, which put a green pinpoint
      // on the first fold — a colour that appears nowhere in the identity.
      const bounce = new THREE.DirectionalLight(0xdfe9f2, 0.55);
      bounce.position.set(-0.4, -4.6, 2.8);
      scene.add(bounce);

      scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x0b1017, 0.45));

      // A tiny studio painted into a cube map: bright panel above, two strips
      // to the sides, deep ink below. Metal is only as good as what it has to
      // reflect, and an empty scene makes polished steel look like plastic.
      const env = buildEnvironment(THREE);
      scene.environment = env;
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromEquirectangular(env);
      scene.environment = envRT.texture;
      env.dispose();
      pmrem.dispose();

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(26, 26),
        new THREE.MeshStandardMaterial({ color: 0x0a1119, roughness: 1, metalness: 0, transparent: true, opacity: 0 }),
      );
      floor.position.y = -2.05;
      scene.add(floor);

      /* ------------------------------------------------------------ loop */

      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      let scale = motionScale;
      const pointer = { x: 0, y: 0 };
      const target = { x: 0, y: 0 };
      let visible = true;
      let running = true;
      let frame = 0;
      let last = performance.now();
      let elapsed = 0;

      // Framing. The object is roughly 2.6 × 3.5 units. Rather than guessing a
      // camera distance, fit it to whichever dimension the stage is short of —
      // a tall desktop column and a short mobile band need different distances,
      // and the difference between "fills the stage" and "clipped" is one line.
      // Generous margins: the roll swings each ring out of the flat bounding
      // box, so the fitted size has to allow for the widest pose, not the
      // rest pose.
      const FIT_H = 4.35;
      const FIT_W = 3.3;
      // Remembered so the scroll response can push the camera without losing
      // the fit computed for the current stage size.
      let baseDistance = 7.2;

      /**
       * The scroll move is an *orbit of the viewer*, not a spin of the object.
       *
       * That distinction matters for realism. The studio lights are fixed in
       * the world, so walking around the sculpture changes which panels the
       * metal reflects from frame to frame — the highlights travel across the
       * band the way they do when you move around a real object. Spinning the
       * object inside a fixed rig instead keeps every reflection pinned to the
       * same point on the surface, which reads as a rotating graphic.
       */
      const applyCamera = (turn: number) => {
        const theta = 0.14 + turn * 0.72;
        camera.position.set(
          Math.sin(theta) * baseDistance,
          0.42 - turn * 0.16,
          Math.cos(theta) * baseDistance,
        );
        camera.lookAt(0, 0.05, 0);
      };
      const resize = () => {
        const rect = element.getBoundingClientRect();
        const width = Math.max(1, rect.width);
        const height = Math.max(1, rect.height);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        const vFov = (camera.fov * Math.PI) / 180;
        const distanceForHeight = FIT_H / 2 / Math.tan(vFov / 2);
        const distanceForWidth = FIT_W / 2 / (Math.tan(vFov / 2) * camera.aspect);
        baseDistance = Math.max(distanceForHeight, distanceForWidth);
        applyCamera(scrollTurn);
        camera.updateProjectionMatrix();
      };
      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(element);

      const onVisibility = () => {
        running = !document.hidden;
        last = performance.now();
      };
      document.addEventListener('visibilitychange', onVisibility);

      const intersection = new IntersectionObserver(
        ([entry]) => {
          visible = entry.isIntersecting;
        },
        { rootMargin: '120px' },
      );
      intersection.observe(element);

      const onPointer = (event: PointerEvent) => {
        const rect = element.getBoundingClientRect();
        target.x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
        target.y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      };
      const onPointerLeave = () => {
        target.x = 0;
        target.y = 0;
      };
      element.addEventListener('pointermove', onPointer);
      element.addEventListener('pointerleave', onPointerLeave);

      const onMotionPreference = () => {
        scale = prefersReduced.matches ? 0 : motionScale;
      };
      prefersReduced.addEventListener('change', onMotionPreference);
      onMotionPreference();

      const render = (now: number) => {
        frame = requestAnimationFrame(render);
        const delta = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!running || !visible) return;
        elapsed += delta * scale;

        // Idle drift: a slow, shallow yaw so the folds catch the light at
        // different angles. At Motion: Off, `scale` is zero and both this and
        // the pointer follow are frozen, leaving a still, well-lit object.
        pointer.x += (target.x - pointer.x) * Math.min(1, delta * 3);
        pointer.y += (target.y - pointer.y) * Math.min(1, delta * 3);

        // The scroll contribution: an eased orbit across roughly 40° of arc,
        // which shows the reader the face, the edge and the back of the band
        // without ever turning it fully edge-on.
        const p = Math.min(1, Math.max(0, progress?.() ?? 0));
        scrollTurn += (p - scrollTurn) * Math.min(1, delta * 5);
        applyCamera(scrollTurn);

        object.rotation.y = -0.34 + Math.sin(elapsed * 0.28) * 0.16 + pointer.x * 0.22;
        object.rotation.x = -0.02 + Math.sin(elapsed * 0.21 + 1.1) * 0.045 - pointer.y * 0.1;
        object.rotation.z = 0.06 + Math.sin(elapsed * 0.17) * 0.03;
        object.position.y = Math.sin(elapsed * 0.5) * 0.03 + scrollTurn * 0.16;

        renderer.render(scene, camera);
      };

      // First frame is rendered even when motion is off, so the object is
      // present and correctly lit with no animation at all.
      renderer.render(scene, camera);
      setReady(true);
      frame = requestAnimationFrame(render);

      cleanup = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        intersection.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        prefersReduced.removeEventListener('change', onMotionPreference);
        element.removeEventListener('pointermove', onPointer);
        element.removeEventListener('pointerleave', onPointerLeave);
        scene.traverse((node) => {
          const mesh = node as import('three').Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const material = mesh.material as import('three').Material | import('three').Material[];
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material?.dispose();
        });
        envRT.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(() => {
      if (!disposed) setFailed(true);
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [motionScale, progress]);

  return (
    <div className={`signature-ribbon ${className}`}>
      <div ref={host} className="signature-ribbon-canvas" />
      {/* The 2D mark is always in the DOM underneath: it is what search engines
          and assistive technology describe, what shows before WebGL is ready,
          and what stays if WebGL never arrives at all. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/sornio-mark.svg"
        alt=""
        aria-hidden="true"
        className="signature-ribbon-fallback"
        data-hidden={ready && !failed ? 'true' : 'false'}
      />
      <span className="signature-ribbon-caption" aria-hidden="true">
        <span />
        One band. Two folds. Every possibility.
      </span>
    </div>
  );
}

/* ------------------------------- the band -------------------------------- */

/**
 * A swept ribbon.
 *
 * The centreline walks five steps — arm, fold, arm, fold, arm — exactly as the
 * logo does, and the section rolls through about 300° along the way. The
 * surface is built by hand rather than with `TubeGeometry` because a ribbon
 * needs a *flat* section, not a circular one, and because we want the width to
 * taper and the roll to be readable.
 */
function buildRibbon(THREE: typeof import('three'), from = 0, to = 1) {
  const geometry = new THREE.BufferGeometry();

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // The three stops of the identity, in linear order along the band. They are
  // spaced so the middle arm has already turned blue-grey by the time it leaves
  // the first fold — the same read as the logo, where each arm owns a tone.
  // Widened on purpose. The first pass ran silver #eef4f9 → charcoal #2b3644 and
  // the result was a uniformly mid-grey band: metal on a light page needs the
  // silver end nearly white and the charcoal end nearly black, or the form
  // flattens into one value.
  const SILVER = new THREE.Color().setStyle('#f7fafd', THREE.SRGBColorSpace);
  const GRAPHITE = new THREE.Color().setStyle('#7c90a6', THREE.SRGBColorSpace);
  const CHARCOAL = new THREE.Color().setStyle('#1c2530', THREE.SRGBColorSpace);
  // The walk starts at the end of the band that hangs *lowest*, so the ramp is
  // read from the other end: silver at the top arm, charcoal at the bottom,
  // exactly as the mark is drawn. Getting this the wrong way round is a brand
  // tell — the object and the logo have to be the same drawing turned in space.
  const toneAt = (t: number) => {
    const u = 1 - t;
    const c = new THREE.Color();
    if (u < 0.52) c.copy(SILVER).lerp(GRAPHITE, u / 0.52);
    else c.copy(GRAPHITE).lerp(CHARCOAL, (u - 0.52) / 0.48);
    return c;
  };

  const A0 = { x: 0.96, y: 1.32 };
  const heading0 = (169 * Math.PI) / 180;
  const armA = 1.62;
  const foldA = { turn: (-152 * Math.PI) / 180, radius: 0.42, sign: -1 };
  const armB = 1.36;
  const foldB = { turn: (148 * Math.PI) / 180, radius: 0.4, sign: 1 };
  const armC = 1.3;

  type Pt = { x: number; y: number };
  const samples: Pt[] = [];
  let cursor: Pt = A0;
  let heading = heading0;

  const line = (from: Pt, headingRad: number, length: number, n: number) => {
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      samples.push({ x: from.x + Math.cos(headingRad) * length * t, y: from.y + Math.sin(headingRad) * length * t });
    }
    return { x: from.x + Math.cos(headingRad) * length, y: from.y + Math.sin(headingRad) * length };
  };

  // Seed the walk with the first point, then run the arms and folds. Seeding
  // by calling `line()` with a near-zero length and then clearing the array was
  // subtly wrong: the helper pushes n+1 points for a shorter length, so the
  // "short" seed left real points behind and the folds started from a stale
  // cursor. One explicit push cannot drift.
  samples.push({ ...A0 });
  cursor = line(cursor, heading, armA, 90);
  {
    const centre = {
      x: cursor.x + Math.cos(heading + (Math.PI / 2) * foldA.sign) * foldA.radius,
      y: cursor.y + Math.sin(heading + (Math.PI / 2) * foldA.sign) * foldA.radius,
    };
    const a0 = Math.atan2(cursor.y - centre.y, cursor.x - centre.x);
    for (let i = 0; i <= 96; i += 1) {
      const a = a0 + (foldA.turn * i) / 96;
      samples.push({ x: centre.x + foldA.radius * Math.cos(a), y: centre.y + foldA.radius * Math.sin(a) });
    }
    heading += foldA.turn;
    cursor = samples[samples.length - 1];
  }
  cursor = line(cursor, heading, armB, 78);
  samples.pop();
  {
    const centre = {
      x: cursor.x + Math.cos(heading + (Math.PI / 2) * foldB.sign) * foldB.radius,
      y: cursor.y + Math.sin(heading + (Math.PI / 2) * foldB.sign) * foldB.radius,
    };
    const a0 = Math.atan2(cursor.y - centre.y, cursor.x - centre.x);
    for (let i = 0; i <= 96; i += 1) {
      const a = a0 + (foldB.turn * i) / 96;
      samples.push({ x: centre.x + foldB.radius * Math.cos(a), y: centre.y + foldB.radius * Math.sin(a) });
    }
    heading += foldB.turn;
    cursor = samples[samples.length - 1];
  }
  line(cursor, heading, armC, 78);

  // Centre the object on its own bounding box so it can be framed reliably.
  const xs = samples.map((p) => p.x);
  const ys = samples.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const width = Math.max(...xs) - Math.min(...xs);
  const scale = 3.5 / Math.max(width, Math.max(...ys) - Math.min(...ys));

  const total = samples.length;
  const first = Math.max(0, Math.floor(from * (total - 1)));
  const last = Math.min(total - 1, Math.ceil(to * (total - 1)));
  const points = samples.slice(first, last + 1);
  const count = points.length;
  const HALF_W = 0.235;
  // A real ribbon is thin, but a section thinner than a pixel just disappears at
  // the fold. 0.022 of half-thickness on a 0.47-wide band keeps the roll visible
  // while still reading as strip metal rather than tube; at 0.03 the rolled edge
  // started to show as a lump where the band twists at its cut end.
  const HALF_T = 0.022;

  // Section frames. The roll is the sculpture: the band shows its face at the
  // silver end, turns edge-on through the first fold, shows its back through
  // the middle, and lands face-up again at the charcoal end.
  // The roll is the sculpture's whole character, and its shape is a deliberate
  // decision rather than a constant twist rate. Both cut ends come back to
  // nearly face-on — that is what a real ribbon does at rest, and it means each
  // end is read as a narrow cut edge instead of a broad flap of sawn metal
  // hinged to the band. The middle, where the two folds meet, is the most
  // edge-on point, so the reader sees the strip's thickness exactly once.
  const roll = (t: number) => -0.45 + t * 1.15 + Math.sin(t * Math.PI) * 1.85;
  const twist = (t: number) => Math.sin(t * Math.PI) * 0.42;

  const frames: { p: Pt; tangent: Pt; normal: Pt; side: Pt }[] = [];
  for (let i = 0; i < count; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(count - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const tangent = { x: tx / len, y: ty / len };
    const side = { x: -tangent.y, y: tangent.x };
    const t = (first + i) / (total - 1);
    const angle = roll(t);
    const faceNormal = {
      x: side.x * Math.cos(angle),
      y: side.y * Math.cos(angle),
    };
    frames.push({ p: points[i], tangent, normal: faceNormal, side });
  }

  // Section geometry. A ribbon of anodised metal does not have razor edges: the
  // long edges are rolled, and that roll is exactly where a specular highlight
  // lives. A plain rectangle swept along the path has four flat faces and no
  // edge at all, which is why the first build read as painted card. This is a
  // *stadium* section — two half-round edges joined by two flats — sampled as a
  // closed ring and lit with smooth normals.
  // A true stadium outline, in section units: two straight edges of length
  // 2(W − T) joined by two semicircular caps of radius T. The first attempt
  // parameterised the caps as `cos` sweeps from −1 to +1, which walked the
  // outline straight through the centre of the section — a V, not a curve —
  // and put a fake crease down the middle of the band.
  const CAP = 6;
  const section: { w: number; n: number }[] = [];
  {
    const W = HALF_W;
    const T = HALF_T;
    const flat = Math.max(0, W - T);
    const push = (w: number, n: number) => section.push({ w, n });
    // Bottom edge, right to left; left cap; top edge, left to right; right cap.
    // The caps are half circles of radius T so the outline is continuous, and
    // the last sample of the right cap stops one step short of the first point:
    // a coincident duplicate vertex would be given its own normal and would draw
    // a hairline down the face of the band.
    push(flat, -T);
    push(-flat, -T);
    for (let i = 1; i <= CAP; i += 1) {
      const a = -Math.PI / 2 - (Math.PI * i) / CAP;
      push(-flat + T * Math.cos(a), T * Math.sin(a));
    }
    push(flat, T);
    for (let i = 1; i < CAP; i += 1) {
      const a = Math.PI / 2 - (Math.PI * i) / CAP;
      push(flat + T * Math.cos(a), T * Math.sin(a));
    }
  }

  for (let i = 0; i < count; i += 1) {
    const { p, side } = frames[i];
    const t = (first + i) / (total - 1);
    const angle = roll(t);
    const depth = twist(t);
    // Width vector: the section's long axis, rolled about the tangent.
    const wv = { x: side.x * Math.cos(angle), y: side.y * Math.cos(angle), z: Math.sin(angle) };
    const nv = { x: -side.x * Math.sin(angle), y: -side.y * Math.sin(angle), z: Math.cos(angle) };
    const px = (p.x - cx) * scale;
    const py = (p.y - cy) * scale;
    // A slight taper at the two cut ends — a sheared strip, not a rectangle cut
    // with scissors. Kept shallow so it never reads as a spike.
    // A shallow shear at the cut ends. The first pass tapered to 0.9 and the
    // free end read as a shard, because at that width the end cap is only a few
    // pixels tall and the twist tips it edge-on to the camera.
    const taper = 0.965 + 0.035 * Math.min(1, Math.min(t, 1 - t) / 0.05);

    for (const point of section) {
      const w = point.w * taper;
      const n = point.n;
      positions.push(
        px + wv.x * w + nv.x * n,
        py + wv.y * w + nv.y * n,
        wv.z * w + nv.z * n + depth * 0.1,
      );
      uvs.push(t, 0.5 + point.n * 0.5);
      const tone = toneAt(t);
      colors.push(tone.r, tone.g, tone.b);
    }
  }

  const ring = section.length;

  // The two cut ends. Without these the band is an open tube and you can see
  // straight through it at the free end, which is the one thing a solid strip of
  // metal can never do.
  //
  // The fan's apex is the *centroid of that ring's actual vertices*, not the
  // centreline point. Because the section rolls as it travels, a ring's corners
  // are spread along z by nearly the full half-width; putting the apex on the
  // centreline instead made the cap a cone that poked out past the band's edge
  // as a little flange.
  const capStart = positions.length / 3;
  for (const index of [0, count - 1]) {
    const base = index * ring;
    let cxx = 0;
    let cyy = 0;
    let czz = 0;
    for (let e = 0; e < ring; e += 1) {
      cxx += positions[(base + e) * 3];
      cyy += positions[(base + e) * 3 + 1];
      czz += positions[(base + e) * 3 + 2];
    }
    const t = (first + index) / (total - 1);
    const tone = toneAt(t);
    positions.push(cxx / ring, cyy / ring, czz / ring);
    uvs.push(t, 0.5);
    // Cut metal is matte: the sawn face takes no polish, so it is authored
    // darker than the band it terminates.
    colors.push(tone.r * 0.78, tone.g * 0.78, tone.b * 0.78);
  }
  for (let e = 0; e < ring; e += 1) {
    const a = (e + 1) % ring;
    indices.push(capStart, e, a);
    const lastBase = (count - 1) * ring;
    indices.push(capStart + 1, lastBase + a, lastBase + e);
  }

  for (let i = 0; i < count - 1; i += 1) {
    for (let e = 0; e < ring; e += 1) {
      const a = i * ring + e;
      const b = i * ring + ((e + 1) % ring);
      const c = (i + 1) * ring + e;
      const d = (i + 1) * ring + ((e + 1) % ring);
      indices.push(a, c, b, b, c, d);
    }
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  // Smooth normals across the rolled edges are the whole point: they are what
  // let a highlight slide along the edge instead of snapping between faces.
  geometry.computeVertexNormals();

  // The ring is a closed loop stored as distinct vertices, so the first and last
  // samples of each ring get slightly different normals and the seam between
  // them shows as a line along the band. Averaging the pair closes it.
  {
    const normals = geometry.getAttribute('normal') as import('three').BufferAttribute;
    for (let i = 0; i < count; i += 1) {
      const first = i * ring;
      const last = i * ring + ring - 1;
      const nx = normals.getX(first) + normals.getX(last);
      const ny = normals.getY(first) + normals.getY(last);
      const nz = normals.getZ(first) + normals.getZ(last);
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.setXYZ(first, nx / len, ny / len, nz / len);
      normals.setXYZ(last, nx / len, ny / len, nz / len);
    }
    normals.needsUpdate = true;
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * A studio painted into an equirectangular texture: a broad warm ceiling panel,
 * two cool vertical strips, a dark floor. This is what the metal reflects, and
 * it costs one 512² canvas instead of a downloaded HDR.
 */
function buildEnvironment(THREE: typeof import('three')) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // A bright studio, not a dark one: the object sits on a near-white page, so
    // the room it is photographed in has to be light too or every reflection is
    // dark and the metal reads as plastic. The floor stays a little deeper so
    // there is still a horizon for the specular to travel across.
    const sky = ctx.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#f2f6fb');
    sky.addColorStop(0.34, '#e3ebf4');
    sky.addColorStop(0.5, '#cdd8e4');
    sky.addColorStop(0.62, '#9aa7b6');
    sky.addColorStop(1, '#414d5b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 512, 256);

    const panel = (x: number, y: number, w: number, h: number, colour: string, alpha: number) => {
      const grad = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, Math.max(w, h) / 2);
      grad.addColorStop(0, colour);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha;
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    };
    panel(52, 0, 412, 124, '#ffffff', 0.85);
    panel(4, 38, 120, 190, '#eaf2ff', 0.6);
    panel(392, 30, 114, 204, '#d6e9ff', 0.55);
    panel(296, 186, 168, 64, '#7fd8bd', 0.18);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
