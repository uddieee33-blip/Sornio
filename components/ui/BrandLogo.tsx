import Image from 'next/image';

type BrandIconProps = {
  className?: string;
  priority?: boolean;
  size?: number;
};

/**
 * The app tile: the ribbon mark on its charcoal field.
 *
 * Kept as a file asset rather than inline SVG because it is also what the
 * browser, the PWA manifest and the Windows installer use — one drawing, one
 * place to change it.
 */
export function BrandIcon({ className, priority = false, size = 40 }: BrandIconProps) {
  return (
    <Image
      src="/brand/sornio-app-icon.svg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      preload={priority}
      unoptimized
      className={className}
    />
  );
}

type BrandMarkProps = {
  className?: string;
  size?: number;
};

/**
 * The mark itself, transparent and inline.
 *
 * Inline (not an `<img>`) so it inherits the page's paint and so the header can
 * animate it on hover without a second request. The file is the output of
 * `scripts/build-brand-product.mjs`; it is real vector geometry now, not a
 * bitmap wrapped in an SVG tag.
 */
export function BrandMark({ className, size = 34 }: BrandMarkProps) {
  // The mark is drawn as a 0.8 × 1.1 plaque; keep the aspect ratio honest.
  const height = Math.round((size * 1.11) / 0.81);
  return (
    <span className={`sornio-mark ${className ?? ''}`} style={{ width: size, height }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/sornio-mark.svg" alt="" width={size} height={height} />
    </span>
  );
}

type BrandWordmarkProps = {
  width?: number;
  priority?: boolean;
  className?: string;
};

/**
 * Horizontal lockup, for places that need the name and the mark together at a
 * size where the tagline still reads (the footer of a printed page, the
 * install screen). The landing page uses live text instead, so the tagline
 * stays translatable.
 */
export function BrandWordmark({ width = 240, priority = false, className }: BrandWordmarkProps) {
  const height = Math.round((width * 142) / 545);
  return (
    // The lockup is pre-outlined vector geometry; `priority` is accepted for
    // call-site compatibility and to signal that this is above the fold.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/sornio-lockup-light.svg"
      alt="Sornio — Powering possibilities."
      width={width}
      height={height}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      className={className}
    />
  );
}
