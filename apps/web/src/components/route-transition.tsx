import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { DURATION, EASE_SPRING, pageEnterKeyframes, prefersReducedMotion } from "@/utils/motion";
import { isViewTransitionActive } from "@/utils/view-transition";

/**
 * Short, flat page entrance (opacity plus a 4px settle) on forward and back
 * navigation, without remounting forms or moving the app chrome.
 */
export function RouteTransition({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation();
  const navigationType = useNavigationType();
  const content = useRef<HTMLDivElement>(null);
  const previousPath = useRef<string>();

  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    const from = previousPath.current;
    const changingPage = from !== undefined;
    previousPath.current = pathname;
    // Start ordinary page links at the top. Browser history and links to a
    // specific reply retain their own scroll handling.
    const replyPermalink = /^\/forum\/[^/]+\/\d+\/?$/.test(pathname);
    if (changingPage && navigationType === "PUSH" && !hash && !replyPermalink) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    if (prefersReducedMotion()) return;
    // A View Transition (components/view-transition-links.tsx) is animating this navigation already.
    if (changingPage && isViewTransitionActive()) return;
    // The workspace has a persistent sidebar and its own loading states. Moving
    // an ancestor while lazy routes resolve makes that navigation feel unstable.
    if (pathname === "/projects" || pathname.startsWith("/projects/")) return;
    // Redirect-only /profile trampoline and destinations opening an ?edit= modal immediately
    // should keep the background surface stationary so it does not compete with dialog entry.
    if (pathname === "/profile" || new URLSearchParams(search).has("edit")) return;
    // Forum navigation stays stationary while its reading surface settles in.
    const reading = content.current?.querySelector<HTMLElement>(".forum-content");
    const surface = reading ?? content.current;
    if (!surface?.animate) return;
    // The first paint of the app gets the same entrance as a forward navigation.
    const direction = navigationType === "POP" && changingPage ? "back" : "forward";
    const animation = surface.animate(
      pageEnterKeyframes(direction, reading ? "subtle" : "full"),
      { duration: reading ? DURATION.slow : DURATION.page, easing: EASE_SPRING },
    );
    return () => animation.cancel();
  }, [pathname, search, hash, navigationType]);

  return <div ref={content} className="app-route-content min-w-0">{children}</div>;
}
