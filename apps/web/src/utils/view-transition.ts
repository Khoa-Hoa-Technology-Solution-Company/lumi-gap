import { prefersReducedMotion } from "@/utils/motion";

/**
 * Same-document View Transitions for the BrowserRouter app.
 *
 * `runViewTransition(update)` snapshots the current page, runs `update` (a
 * router navigation) and waits until the new route has committed — signalled
 * by `settleViewTransition()` — or a short timeout, so a slow lazy chunk never
 * freezes the screen for long. The CSS in theme/globals.css animates the old
 * page receding and the new one arriving (`::view-transition-*(lumi-page)`).
 */
const ACTIVE_ATTRIBUTE = "data-view-transition";
const MAX_WAIT_MS = 450;

type StartViewTransition = (update: () => Promise<void> | void) => { finished: Promise<void> };

let settle: (() => void) | null = null;

export function supportsViewTransitions(): boolean {
  return typeof document !== "undefined" && typeof (document as Document & { startViewTransition?: unknown }).startViewTransition === "function";
}

export function isViewTransitionActive(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(ACTIVE_ATTRIBUTE);
}

/** Called once the destination route has committed to the DOM. */
export function settleViewTransition(): void {
  const done = settle;
  settle = null;
  done?.();
}

/** Returns false (and does nothing) when the browser or the user's settings rule transitions out. */
export function runViewTransition(update: () => void): boolean {
  if (!supportsViewTransitions() || prefersReducedMotion() || isViewTransitionActive()) return false;
  const root = document.documentElement;
  const start = (document as Document & { startViewTransition: StartViewTransition }).startViewTransition.bind(document);
  root.setAttribute(ACTIVE_ATTRIBUTE, "");
  try {
    const transition = start(() => new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => { settle = null; resolve(); }, MAX_WAIT_MS);
      settle = () => { window.clearTimeout(timer); resolve(); };
      update();
    }));
    void transition.finished.catch(() => undefined).finally(() => root.removeAttribute(ACTIVE_ATTRIBUTE));
  } catch {
    root.removeAttribute(ACTIVE_ATTRIBUTE);
    settle = null;
    return false;
  }
  return true;
}
