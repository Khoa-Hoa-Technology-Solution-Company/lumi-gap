import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { EASE_SPRING } from "@/utils/motion";

export interface TiltOptions {
  /** Maximum rotation in degrees (default 6). */
  max?: number;
  /** Lift towards the viewer while hovered, in px (default 6). */
  lift?: number;
  disabled?: boolean;
}

/**
 * Pointer-following 3D tilt for cards. Spread the result onto the element:
 * `<div {...useTilt<HTMLDivElement>()} />`. Mouse only (touch and pen keep
 * scrolling untouched), skipped for reduced motion. Also exposes
 * `--tilt-glare-x` / `--tilt-glare-y` (percent) for an optional specular highlight.
 */
export function useTilt<T extends HTMLElement>({ max = 6, lift = 6, disabled = false }: TiltOptions = {}) {
  const ref = useRef<T>(null);
  const frame = useRef<number>();
  const reduced = useReducedMotion();
  const inactive = disabled || reduced;

  const reset = useCallback(() => {
    const element = ref.current;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    if (!element) return;
    element.style.transition = `transform 450ms ${EASE_SPRING}`;
    element.style.transform = "";
  }, []);

  useEffect(() => {
    if (inactive) reset();
    return () => { if (frame.current !== undefined) cancelAnimationFrame(frame.current); };
  }, [inactive, reset]);

  const onPointerMove = useCallback((event: ReactPointerEvent<T>) => {
    const element = ref.current;
    if (inactive || !element || event.pointerType !== "mouse") return;
    const { clientX, clientY } = event;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (clientX - rect.left) / rect.width - 0.5;
      const y = (clientY - rect.top) / rect.height - 0.5;
      element.style.transition = "transform 120ms ease-out";
      element.style.transform = `perspective(900px) rotateX(${(-y * max * 2).toFixed(2)}deg) rotateY(${(x * max * 2).toFixed(2)}deg) translateZ(${lift}px)`;
      element.style.setProperty("--tilt-glare-x", `${Math.round((x + 0.5) * 100)}%`);
      element.style.setProperty("--tilt-glare-y", `${Math.round((y + 0.5) * 100)}%`);
    });
  }, [inactive, max, lift]);

  return { ref, onPointerMove, onPointerLeave: reset };
}
