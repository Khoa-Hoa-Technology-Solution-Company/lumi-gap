/**
 * LumiGlass motion tokens for the Web Animations API. They mirror the CSS
 * custom properties in theme/globals.css (`--ease-spring`, `--dur-*`).
 */
export const EASE_SPRING = "cubic-bezier(0.32, 0.72, 0, 1)";
export const EASE_OUT_SOFT = "cubic-bezier(0.2, 0.65, 0.3, 1)";

export const DURATION = {
  fast: 140,
  base: 220,
  slow: 280,
  page: 220,
} as const;

/** True when the user asked the OS for less motion (safe outside the browser). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Lightweight compositor-only page entrance keyframes (opacity + translate3d,
 * no filter: blur or 3D perspective layers that force full-page rasterization).
 */
export function pageEnterKeyframes(direction: "forward" | "back", intensity: "full" | "subtle" = "full"): Keyframe[] {
  const offset = intensity === "subtle"
    ? (direction === "forward" ? 4 : -4)
    : (direction === "forward" ? 10 : -8);
  return [
    { opacity: intensity === "subtle" ? 0.85 : 0, transform: `translate3d(0, ${offset}px, 0)` },
    { opacity: 1, transform: "translate3d(0, 0, 0)" },
  ];
}
