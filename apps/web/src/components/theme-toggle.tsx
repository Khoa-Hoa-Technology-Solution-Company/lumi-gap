import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { prefersReducedMotion } from "@/utils/motion";
import { isViewTransitionActive, supportsViewTransitions } from "@/utils/view-transition";

type StartViewTransition = (update: () => void) => { ready: Promise<void>; finished: Promise<void> };

/**
 * Light/dark switch. Where the browser supports View Transitions the new theme
 * spreads out from the button as a growing circle; otherwise it switches at once.
 */
export function ThemeToggle() {
  const { t } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const next = isDark ? "light" : "dark";
  const label = t(isDark ? "Switch to light mode" : "Switch to dark mode");

  const switchTheme = (event: MouseEvent<HTMLButtonElement>) => {
    const apply = () => {
      flushSync(() => setTheme(next));
      // next-themes applies the class in an effect; set it now so the snapshot shows the new theme.
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
    };
    if (!supportsViewTransitions() || prefersReducedMotion() || isViewTransitionActive()) {
      apply();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement;
    root.setAttribute("data-theme-transition", "");
    const transition = (document as Document & { startViewTransition: StartViewTransition }).startViewTransition(apply);
    // Keep the attribute until the whole transition is torn down: removed earlier, the
    // browser's default cross-fade would run on the still-present snapshots and flash.
    void transition.finished.catch(() => undefined).finally(() => root.removeAttribute("data-theme-transition"));
    void transition.ready
      .then(() => {
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 560, easing: "cubic-bezier(0.32, 0.72, 0, 1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => undefined);
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="group shrink-0 rounded-full text-foreground/70 hover:text-foreground"
      onClick={switchTheme}
    >
      {isDark ? (
        <Sun className="h-5 w-5 transition-transform duration-slow ease-spring group-hover:rotate-45" />
      ) : (
        <Moon className="h-5 w-5 transition-transform duration-slow ease-spring group-hover:-rotate-12" />
      )}
    </Button>
  );
}
