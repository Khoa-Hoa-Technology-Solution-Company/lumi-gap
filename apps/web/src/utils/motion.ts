/**
 * Motion tokens for the Web Animations API. They mirror the CSS
 * custom properties in theme/globals.css (`--ease-spring`, `--dur-*`).
 */
export const EASE_SPRING = "cubic-bezier(0.2, 0.65, 0.3, 1)";
export const EASE_OUT_SOFT = "cubic-bezier(0.2, 0.65, 0.3, 1)";

export const DURATION = {
  fast: 150,
  base: 200,
  slow: 300,
  page: 220,
} as const;

/** True when the user asked the OS for less motion (safe outside the browser). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Page entrance keyframes: a short, flat fade with a 4px settle. `subtle` is
 * for reading surfaces (forum) that should barely move. `direction` is kept
 * for callers; both directions use the same fade.
 */
export function pageEnterKeyframes(direction: "forward" | "back", intensity: "full" | "subtle" = "full"): Keyframe[] {
  void direction;
  if (intensity === "subtle") return [{ opacity: 0.6 }, { opacity: 1 }];
  return [
    { opacity: 0, transform: "translate3d(0, 4px, 0)" },
    { opacity: 1, transform: "translate3d(0, 0, 0)" },
  ];
}
