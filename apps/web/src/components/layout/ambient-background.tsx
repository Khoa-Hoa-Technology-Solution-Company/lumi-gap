/**
 * Fixed, decorative wallpaper that gives the glass chrome something to blur.
 * Rendered once at the app root; pages that paint their own opaque background
 * simply cover it. Pure CSS (radial gradients, transform-only animation), so it
 * costs no JavaScript per frame and honours prefers-reduced-motion.
 */
export function AmbientBackground() {
  return (
    <div className="lumi-ambient" aria-hidden="true">
      <span className="lumi-ambient-orb lumi-ambient-orb--1" />
      <span className="lumi-ambient-orb lumi-ambient-orb--2" />
      <span className="lumi-ambient-orb lumi-ambient-orb--3" />
      <span className="lumi-ambient-spot" />
    </div>
  );
}
