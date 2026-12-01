/**
 * Fixed, decorative wallpaper that gives the glass chrome something to blur.
 * Kept static (no continuous per-frame animation) so the browser compositor
 * can cache backdrop-filter layers instead of re-blurring at 60 FPS.
 */
export function AmbientBackground() {
  return (
    <div className="lumi-ambient" aria-hidden="true">
      <span className="lumi-ambient-orb lumi-ambient-orb--1" />
      <span className="lumi-ambient-orb lumi-ambient-orb--2" />
      <span className="lumi-ambient-orb lumi-ambient-orb--3" />
    </div>
  );
}
