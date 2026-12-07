'use client';

/**
 * Section push-ins.
 *
 * A long page of static sections reads as a document; a page where each major
 * section *arrives* reads as a place. The difference is small and it is all in
 * the first and last 15% of a section's travel through the viewport.
 *
 * The rule this component follows: **scroll may only ever finish a state the
 * page already reaches on its own.** Every tween here ends at the element's
 * authored position, scale and opacity, and every one of them is created only
 * after GSAP has loaded — so with JavaScript off, with GSAP blocked, with
 * reduced motion, or at Motion: Off, the sections are simply where the CSS put
 * them. Nothing is hidden waiting for a script.
 *
 * It targets an explicit opt-in attribute rather than a list of class names, so
 * adding a section later is a conscious one-word decision rather than an
 * accidental one.
 */

import { useEffect } from 'react';

export function ScrollStage({ motionScale }: { motionScale: number }) {
  useEffect(() => {
    if (motionScale <= 0) return;

    let disposed = false;
    let revert: (() => void) | undefined;

    (async () => {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      if (disposed) return;
      gsap.registerPlugin(ScrollTrigger);

      const staged = Array.from(document.querySelectorAll<HTMLElement>('[data-scroll-stage]'));
      if (!staged.length) return;

      const tweens = staged.map((element) => {
        // `scrub: true` ties the value to the wheel rather than to time, so the
        // section is always at rest when the reader stops — there is no
        // animation still running under a stationary page.
        return gsap.fromTo(
          element,
          { y: 34, scale: 0.975 },
          {
            y: 0,
            scale: 1,
            ease: 'none',
            overwrite: 'auto',
            scrollTrigger: {
              trigger: element,
              start: 'top 92%',
              end: 'top 58%',
              scrub: 0.4,
            },
          },
        );
      });

      const onResize = () => ScrollTrigger.refresh();
      window.addEventListener('resize', onResize);

      revert = () => {
        tweens.forEach((tween) => {
          tween.scrollTrigger?.kill();
          tween.kill();
        });
        window.removeEventListener('resize', onResize);
      };
    })().catch(() => {
      /* Enhancement only. */
    });

    return () => {
      disposed = true;
      revert?.();
    };
  }, [motionScale]);

  return null;
}
