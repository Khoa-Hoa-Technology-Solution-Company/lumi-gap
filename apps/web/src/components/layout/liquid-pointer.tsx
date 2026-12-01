import { useEffect } from "react";
import { prefersReducedMotion } from "@/utils/motion";

/** Surfaces that react to the pointer with a moving specular highlight. */
export const LIQUID_SELECTOR = ".glass, .glass-strong, .glass-content, .lumi-app-header, [data-liquid]";

/**
 * Lightweight, rAF-throttled pointer listener that drives the specular highlight
 * on hovered glass chrome surfaces (`.glass`, `.glass-strong`, `.glass-content`,
 * `.lumi-app-header`, `[data-liquid]`).
 *
 * Performance: never writes CSS variables on `<html>` (which would invalidate
 * styles across the entire document on every mouse move) and caches element
 * bounds on hover entry rather than forcing layout via `getBoundingClientRect()`
 * on every pointer frame.
 */
export function LiquidPointer() {
  useEffect(() => {
    if (typeof window === "undefined" || prefersReducedMotion()) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    let active: HTMLElement | null = null;
    let activeRect: DOMRect | null = null;

    const release = () => {
      if (!active) return;
      active.removeAttribute("data-lg-hover");
      active = null;
      activeRect = null;
    };

    const invalidateRect = () => {
      activeRect = null;
    };

    const paint = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(LIQUID_SELECTOR) : null;
      if (target !== active) {
        release();
        if (target) {
          target.setAttribute("data-lg-hover", "");
          active = target;
          activeRect = target.getBoundingClientRect();
        }
      }
      if (active) {
        const rect = activeRect ?? (activeRect = active.getBoundingClientRect());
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
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("scroll", invalidateRect, { passive: true, capture: true });
    window.addEventListener("resize", invalidateRect, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("scroll", invalidateRect, true);
      window.removeEventListener("resize", invalidateRect);
      if (frame) cancelAnimationFrame(frame);
      release();
    };
  }, []);

  return null;
}
