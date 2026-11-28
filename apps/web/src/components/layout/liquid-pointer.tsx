import { useEffect } from "react";
import { prefersReducedMotion } from "@/utils/motion";

/** Surfaces that react to the pointer with a moving specular highlight. */
export const LIQUID_SELECTOR = ".glass, .glass-strong, .glass-content, .lumi-app-header, [data-liquid]";

/**
 * One document-level, rAF-throttled pointer listener that drives the LumiGlass
 * "liquid" light:
 *  - `--cursor-x` / `--cursor-y` on <html> for the ambient spotlight;
 *  - `--lg-x` / `--lg-y` (px, local) and `data-lg-hover` on the glass surface
 *    under the pointer, consumed by the specular highlight and rim light CSS.
 * Mouse and pen only; skipped for reduced motion. Renders nothing.
 */
export function LiquidPointer() {
  useEffect(() => {
    if (typeof window === "undefined" || prefersReducedMotion()) return;
    const root = document.documentElement;
    let frame = 0;
    let last: PointerEvent | null = null;
    let active: HTMLElement | null = null;

    const release = () => {
      if (!active) return;
      active.removeAttribute("data-lg-hover");
      active = null;
    };

    const paint = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      root.style.setProperty("--cursor-x", `${event.clientX}px`);
      root.style.setProperty("--cursor-y", `${event.clientY}px`);
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(LIQUID_SELECTOR) : null;
      if (target !== active) {
        release();
        if (target) {
          target.setAttribute("data-lg-hover", "");
          active = target;
        }
      }
      if (active) {
        const rect = active.getBoundingClientRect();
        active.style.setProperty("--lg-x", `${Math.round(event.clientX - rect.left)}px`);
        active.style.setProperty("--lg-y", `${Math.round(event.clientY - rect.top)}px`);
      }
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      last = event;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      release();
      root.style.removeProperty("--cursor-x");
      root.style.removeProperty("--cursor-y");
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      release();
    };
  }, []);

  return null;
}
