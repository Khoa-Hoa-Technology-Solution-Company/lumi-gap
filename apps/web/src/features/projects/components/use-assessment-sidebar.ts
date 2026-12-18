import { useLayoutEffect, useState, type RefObject } from "react";

/** Fit against the modal's scrollport, which already excludes its header and footer. */
export function useAssessmentSidebar(
  scrollRef: RefObject<HTMLDivElement>,
  sidebarRef: RefObject<HTMLElement>,
  enabled: boolean,
) {
  const [sticky, setSticky] = useState(false);
  useLayoutEffect(() => {
    const scrollport = scrollRef.current, sidebar = sidebarRef.current;
    if (!enabled || !scrollport || !sidebar || typeof ResizeObserver === "undefined") { setSticky(false); return; }
    const measure = () => {
      const inset = 12;
      setSticky(scrollport.clientWidth >= 960 && sidebar.offsetHeight > 0 &&
        Math.ceil(sidebar.getBoundingClientRect().height) + inset * 2 <= scrollport.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scrollport);
    observer.observe(sidebar);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [enabled, scrollRef, sidebarRef]);
  return sticky;
}
