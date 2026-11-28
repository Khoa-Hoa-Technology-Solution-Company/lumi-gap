import { useLayoutEffect, useRef, type ReactNode } from "react";
import { DURATION, EASE_SPRING, prefersReducedMotion } from "@/utils/motion";

/**
 * Keep the settings card steady while its selected section and loaded data
 * change: the card resizes on a spring and the new section swings in with a
 * slight 3D turn.
 */
export function SettingsPanelTransition({ section, children }: { section: string; children: ReactNode }) {
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const previousSection = useRef(section);
  const previousHeight = useRef<number>();
  const heightAnimation = useRef<Animation>();
  const contentAnimation = useRef<Animation>();

  useLayoutEffect(() => {
    const frame = shell.current;
    const panel = content.current;
    if (!frame || !panel) return;
    const resize = () => {
      const nextHeight = panel.getBoundingClientRect().height;
      if (previousHeight.current === nextHeight) return;
      const fromHeight = heightAnimation.current ? frame.getBoundingClientRect().height : previousHeight.current ?? nextHeight;
      previousHeight.current = nextHeight;
      heightAnimation.current?.cancel();
      heightAnimation.current = undefined;
      frame.style.removeProperty("overflow");
      if (prefersReducedMotion() || !frame.animate || Math.abs(fromHeight - nextHeight) < 1) return;
      frame.style.overflow = "hidden";
      const animation = frame.animate([{ height: `${fromHeight}px` }, { height: `${nextHeight}px` }], { duration: DURATION.slow, easing: EASE_SPRING });
      heightAnimation.current = animation;
      void animation.finished.then(() => {
        if (heightAnimation.current !== animation) return;
        heightAnimation.current = undefined;
        frame.style.removeProperty("overflow");
      }).catch(() => { /* A newer section can interrupt this animation. */ });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      heightAnimation.current?.cancel();
      heightAnimation.current = undefined;
      frame.style.removeProperty("overflow");
    };
  }, []);

  useLayoutEffect(() => {
    if (previousSection.current === section) return;
    previousSection.current = section;
    contentAnimation.current?.cancel();
    const panel = content.current;
    if (!panel?.animate || prefersReducedMotion()) return;
    const animation = panel.animate(
      [
        { opacity: 0, transform: "perspective(1200px) translate3d(14px, 0, -40px) rotateY(-6deg)", transformOrigin: "0 50%" },
        { opacity: 1, transform: "perspective(1200px) translate3d(0, 0, 0) rotateY(0)", transformOrigin: "0 50%" },
      ],
      { duration: DURATION.slow, easing: EASE_SPRING },
    );
    contentAnimation.current = animation;
    return () => { animation.cancel(); contentAnimation.current = undefined; };
  }, [section]);

  return <div ref={shell} className="min-w-0"><div ref={content}>{children}</div></div>;
}
