import { useRef, useState, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/utils/cn";

interface LensRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * iOS 26-style hover lens: a glass pill glides between the interactive items
 * (buttons and links) of a row as the pointer moves across it. Purely
 * decorative; items keep their own focus and active styles. Mouse only.
 */
export function HoverLens({ className, children, onPointerOver, onPointerLeave, ...props }: HTMLAttributes<HTMLDivElement>) {
  const container = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<LensRect | null>(null);
  const [visible, setVisible] = useState(false);

  function handleOver(event: ReactPointerEvent<HTMLDivElement>) {
    onPointerOver?.(event);
    if (event.pointerType !== "mouse" || !container.current) return;
    const item = (event.target as Element).closest<HTMLElement>("button, a");
    if (!item || !container.current.contains(item)) return;
    const host = container.current.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    setRect({ left: box.left - host.left, top: box.top - host.top, width: box.width, height: box.height });
    setVisible(true);
  }

  function handleLeave(event: ReactPointerEvent<HTMLDivElement>) {
    onPointerLeave?.(event);
    setVisible(false);
  }

  return (
    <div ref={container} className={cn("relative", className)} onPointerOver={handleOver} onPointerLeave={handleLeave} {...props}>
      {rect ? (
        <span
          aria-hidden="true"
          data-testid="hover-lens"
          data-visible={visible || undefined}
          className="lumi-hover-lens"
          style={{ width: rect.width, height: rect.height, transform: `translate3d(${rect.left}px, ${rect.top}px, 0)` }}
        />
      ) : null}
      {children}
    </div>
  );
}
