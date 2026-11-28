// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTilt } from "../use-tilt";

let container: HTMLDivElement;
let root: Root;

function Card() {
  return <div data-testid="card" {...useTilt<HTMLDivElement>({ max: 5, lift: 4 })}>Paper</div>;
}

function card() {
  return container.querySelector<HTMLDivElement>('[data-testid="card"]')!;
}

function move(pointerType: string) {
  const event = new MouseEvent("pointermove", { bubbles: true, clientX: 150, clientY: 25 });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => { card().dispatchEvent(event); });
}

function render(reducedMotion: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  act(() => root.render(<Card />));
  vi.spyOn(card(), "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("useTilt", () => {
  it("tilts towards a mouse pointer and springs back when it leaves", () => {
    render(false);
    move("mouse");
    // Pointer at 75% across, 25% down: rotateY positive, rotateX positive.
    expect(card().style.transform).toBe("perspective(900px) rotateX(2.50deg) rotateY(2.50deg) translateZ(4px)");
    expect(card().style.getPropertyValue("--tilt-glare-x")).toBe("75%");
    act(() => { card().dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })); });
    expect(card().style.transform).toBe("");
  });

  it("ignores touch pointers and users who prefer reduced motion", () => {
    render(false);
    move("touch");
    expect(card().style.transform).toBe("");
    act(() => root.unmount());
    root = createRoot(container);
    render(true);
    move("mouse");
    expect(card().style.transform).toBe("");
  });
});
