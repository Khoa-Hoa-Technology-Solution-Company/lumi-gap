// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAssessmentSidebar } from "../components/use-assessment-sidebar";

let width = 1120, height = 700, sidebarHeight = 500;
let notifyResize = () => {};
const disconnect = vi.fn();
let container: HTMLDivElement, root: Root;

function Preview({ enabled = true }) {
  const scrollRef = useRef<HTMLDivElement | null>(null), sidebarRef = useRef<HTMLElement | null>(null);
  const sticky = useAssessmentSidebar(scrollRef, sidebarRef, enabled);
  return <div ref={node => {
    scrollRef.current = node;
    if (node) Object.defineProperties(node, { clientWidth: { configurable: true, get: () => width }, clientHeight: { configurable: true, get: () => height } });
  }}><aside data-sticky={sticky} ref={node => {
    sidebarRef.current = node;
    if (node) {
      Object.defineProperty(node, "offsetHeight", { configurable: true, get: () => sidebarHeight });
      node.getBoundingClientRect = () => ({ height: sidebarHeight } as DOMRect);
    }
  }} /></div>;
}
const isSticky = () => container.querySelector('aside')!.getAttribute('data-sticky') === 'true';

beforeEach(() => {
  width = 1120; height = 700; sidebarHeight = 500;
  disconnect.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    observe = vi.fn(); unobserve = vi.fn(); disconnect = disconnect;
    constructor(callback: ResizeObserverCallback) { notifyResize = () => callback([], this); }
  });
  container = document.createElement('div'); document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it.each([
  [1120, 700, 500, true],
  [720, 700, 500, false],
  [1120, 450, 500, false],
  [1120, 524, 500, true],
  [1120, 523, 500, false],
])("fits a %spx scrollport of height %s with a %spx sidebar without clipping", (w, h, sh, expected) => {
  width = w; height = h; sidebarHeight = sh;
  act(() => root.render(<Preview />));
  expect(isSticky()).toBe(expected);
});

it("re-measures after AI growth, viewport resizing and shrinking content", () => {
  act(() => root.render(<Preview />));
  expect(isSticky()).toBe(true);
  act(() => { sidebarHeight = 800; notifyResize(); });
  expect(isSticky()).toBe(false);
  act(() => { sidebarHeight = 400; notifyResize(); });
  expect(isSticky()).toBe(true);
  act(() => { width = 390; window.dispatchEvent(new Event('resize')); });
  expect(isSticky()).toBe(false);
  act(() => { width = 1120; height = 350; notifyResize(); });
  expect(isSticky()).toBe(false);
});

it("disconnects observers when protected content becomes unavailable", () => {
  act(() => root.render(<Preview />));
  expect(isSticky()).toBe(true);
  act(() => root.render(<Preview enabled={false} />));
  expect(isSticky()).toBe(false);
  expect(disconnect).toHaveBeenCalledTimes(1);
});

it("uses normal flow when resize observation is unavailable so later AI content cannot be clipped", () => {
  vi.stubGlobal("ResizeObserver", undefined);
  act(() => root.render(<Preview />));
  expect(isSticky()).toBe(false);
});
