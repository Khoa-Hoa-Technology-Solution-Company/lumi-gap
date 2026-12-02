import { useCallback, useEffect, useState } from "react";
import { hasSectionSidebar } from "./nav-config";

const STORAGE_KEY = "lumigap.appSidebar.collapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function isEditableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Desktop app sidebar: full (240px) or icon rail (60px).
 *
 * - On ordinary pages the toggle sets the person's preference, kept in localStorage.
 * - On pages with their own section sidebar the rail is used automatically and the
 *   toggle only "peeks": the full sidebar slides over the page without moving it,
 *   and closes on Escape, a click outside or navigation. The preference is untouched.
 * - Ctrl/Cmd + B toggles, except while typing in a field or editor.
 */
export function useAppSidebar(pathname: string) {
  const [preferCollapsed, setPreferCollapsed] = useState(readCollapsed);
  const [peek, setPeek] = useState(false);
  const auto = hasSectionSidebar(pathname);

  useEffect(() => setPeek(false), [pathname]);

  const toggle = useCallback(() => {
    if (auto) {
      setPeek((open) => !open);
      return;
    }
    setPreferCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Private mode or blocked storage: the choice lasts for this visit.
      }
      return next;
    });
  }, [auto]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "b") return;
      if (isEditableTarget(event.target) || !window.matchMedia("(min-width: 900px)").matches) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  return {
    /** The sidebar shows only icons. */
    collapsed: auto ? !peek : preferCollapsed,
    /** The full sidebar floats over a page that keeps its rail layout. */
    overlay: auto && peek,
    toggle,
    closePeek: useCallback(() => setPeek(false), []),
  };
}
