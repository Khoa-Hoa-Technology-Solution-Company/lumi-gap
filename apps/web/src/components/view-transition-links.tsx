import { useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { runViewTransition, settleViewTransition, supportsViewTransitions } from "@/utils/view-transition";

/** Areas whose own layout keeps navigation stationary (see RouteTransition). */
const STATIONARY = /^\/(projects|forum)(\/|$)/;

/** Decide whether a click on an anchor should become an animated in-app navigation. */
export function viewTransitionTarget(event: MouseEvent, currentPath: string): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return null;
  if (anchor.closest('[data-view-transition="off"]')) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  // Same page (filters, tabs, anchors) keeps its own handling.
  if (url.pathname === currentPath) return null;
  if (STATIONARY.test(url.pathname) || STATIONARY.test(currentPath)) return null;
  // Redirect-only profile alias and ?edit= modal destinations must not run a root/page
  // View Transition: redirect hops snapshot an empty/skeleton frame, and portaled dialogs
  // in document.body sit behind lumi-page/lumi-header until the transition finishes.
  if (url.pathname === "/profile" || url.searchParams.has("edit")) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Turns ordinary in-app link clicks into View Transitions: the old page is
 * snapshotted and recedes while the new one arrives. Listens in the capture
 * phase so it can take over before React Router's <Link> navigates; the link's
 * own onClick props (closing menus, analytics) still run. Browsers without
 * the API, reduced motion and excluded links fall back to normal navigation.
 */
export function ViewTransitionLinks() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!supportsViewTransitions()) return;
    const onClick = (event: MouseEvent) => {
      const to = viewTransitionTarget(event, window.location.pathname);
      if (!to) return;
      const started = runViewTransition(() => navigate(to));
      if (started) event.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate]);

  // Children's layout effects (RouteTransition) have run by now: the new route is in the DOM.
  useLayoutEffect(() => {
    settleViewTransition();
  }, [location.key]);

  return null;
}
