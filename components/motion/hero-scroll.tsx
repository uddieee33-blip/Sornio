'use client';

/**
 * The hero's scroll response.
 *
 * Why GSAP, and why only here
 * ---------------------------
 * Everything else on this page uses one shared IntersectionObserver
 * (`components/motion/reveal.tsx`) because a reveal is a one-way event and an
 * observer is the cheapest correct way to fire it. The hero is different: it
 * needs *continuous, scrubbed* values — the sculpture should turn as the reader
 * scrolls rather than play a canned animation once — and it needs those values
 * to be reconciled against a smoothed pointer position. That is a timeline
 * problem, and ScrollTrigger is the right tool for it.
 *
 * What it does
 * ------------
 *   • Publishes `--hero-progress` (0 → 1) on the hero element as the reader
 *     moves from the top of the page to the hero's end, and writes a small set
 *     of derived custom properties the CSS uses for parallax.
 *   • Drives the ribbon: the object is authored *by* the scroll, so the reader
 *     feels they are turning the sculpture rather than watching it spin.
 *   • Gives the three hero copy blocks a short, staggered lift — 260–520ms,
 *     under the "settle" ease the rest of the app uses.
 *
 * What it deliberately does NOT do
 * --------------------------------
 *   • It never hides content. Every animated value is a transform or an
 *     opacity that ends at 1; if the script fails to load, or ScrollTrigger is
 *     unavailable, the hero is simply static and complete.
 *   • It does nothing at all when motion is Off or the reader prefers reduced
 *     motion. The sculpture keeps its authored three-quarter view.
 *   • It does not create layout-shifting animations: no width, height, or
 *     margin tweens on anything that occupies space in the grid.
 */

import { useEffect } from 'react';

export type HeroMotionHandle = {
  /** Latest scrubbed progress, 0 at the top of the page, 1 at the hero's end. */
  progress: () => number;
};

type Props = {
  /** Element whose children are the hero copy blocks. */
  copyRef: React.RefObject<HTMLElement | null>;
  /** The hero section, used as the ScrollTrigger subject. */
  stageRef: React.RefObject<HTMLElement | null>;
  /** Appearance multiplier: 0 = off. */
  motionScale: number;
  /** Called with a getter so the WebGL loop can read progress without React. */
  onReady?: (handle: HeroMotionHandle) => void;
};

export function useHeroScrollMotion({ copyRef, stageRef, motionScale, onReady }: Props) {
  useEffect(() => {
    const stage = stageRef.current;
    const copy = copyRef.current;
    if (!stage || !copy) return;

    if (motionScale <= 0) {
      stage.style.setProperty('--hero-progress', '0');
      onReady?.({ progress: () => 0 });
      return;
    }

    let disposed = false;
    let revert: (() => void) | undefined;

    (async () => {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      if (disposed) return;

      gsap.registerPlugin(ScrollTrigger);

      // One scrubbed source of truth, mounted on the hero. The progress is
      // tweened through a plain object rather than read straight off the
      // trigger, because that is what lets `scrub` smooth it: 0.6s of catch-up
      // reads as weight, while an unsmoothed scrub tracks the wheel exactly and
      // feels twitchy on a trackpad.
      const scrub = { value: 0 };
      const progressTween = gsap.to(scrub, {
        value: 1,
        ease: 'none',
        overwrite: true,
        scrollTrigger: {
          trigger: stage,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.6,
        },
        onUpdate: () => {
          stage.style.setProperty('--hero-progress', scrub.value.toFixed(4));
          stage.style.setProperty('--hero-lift', `${(scrub.value * -26).toFixed(1)}px`);
          stage.style.setProperty('--hero-drift', `${(scrub.value * 14).toFixed(1)}px`);
        },
      });

      // The copy lift: three blocks, 90ms apart, transform + opacity only.
      // `immediateRender: false` matters — the hero is above the fold, so the
      // trigger fires on the first frame and without this the blocks would
      // paint at their start values for one frame before tweening.
      const blocks = Array.from(copy.children) as HTMLElement[];
      const intro = gsap.timeline({
        defaults: { ease: 'power2.out', duration: 0.62, immediateRender: false },
      });
      intro.from(blocks, { y: 22, opacity: 0, stagger: 0.09 }, 0);

      const onResize = () => ScrollTrigger.refresh();

      onReady?.({ progress: () => scrub.value });

      revert = () => {
        intro.kill();
        progressTween.scrollTrigger?.kill();
        progressTween.kill();
        window.removeEventListener('resize', onResize);
      };
      window.addEventListener('resize', onResize);
    })().catch(() => {
      /* GSAP is an enhancement. Without it the hero is static, and fine. */
    });

    return () => {
      disposed = true;
      revert?.();
    };
  }, [copyRef, stageRef, motionScale, onReady]);
}
