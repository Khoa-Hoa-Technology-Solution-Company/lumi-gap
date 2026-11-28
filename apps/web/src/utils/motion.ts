/**
 * LumiGlass motion tokens for the Web Animations API. They mirror the CSS
 * custom properties in theme/globals.css (`--ease-spring`, `--dur-*`).
 */
export const EASE_SPRING = "cubic-bezier(0.32, 0.72, 0, 1)";
export const EASE_OUT_SOFT = "cubic-bezier(0.2, 0.65, 0.3, 1)";

export const DURATION = {
  fast: 180,
  base: 300,
  slow: 450,
  page: 560,
} as const;

/** True when the user asked the OS for less motion (safe outside the browser). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Page entrance keyframes. Forward navigation rises out of depth, back
 * navigation settles from the front. `subtle` is for reading surfaces (forum)
 * that should barely move.
 */
export function pageEnterKeyframes(direction: "forward" | "back", intensity: "full" | "subtle" = "full"): Keyframe[] {
  const origin = "50% 0";
  if (intensity === "subtle") {
    return [
      { opacity: 0.6, transform: `perspective(1400px) translate3d(0, ${direction === "forward" ? 8 : -6}px, 0) rotateX(${direction === "forward" ? 2 : -1.5}deg)`, transformOrigin: origin },
      { opacity: 1, transform: "perspective(1400px) translate3d(0, 0, 0) rotateX(0)", transformOrigin: origin },
    ];
  }
  const from = direction === "forward"
    ? "perspective(1400px) translate3d(0, 28px, -140px) rotateX(7deg)"
    : "perspective(1400px) translate3d(0, -16px, 90px) rotateX(-4deg)";
  return [
    { opacity: 0, transform: from, filter: "blur(4px)", transformOrigin: origin },
    { opacity: 1, transform: "perspective(1400px) translate3d(0, 0, 0) rotateX(0)", filter: "blur(0)", transformOrigin: origin },
  ];
}
