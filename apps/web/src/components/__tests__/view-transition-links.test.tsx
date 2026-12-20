// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewTransitionTarget } from "../view-transition-links";
import { isViewTransitionActive, runViewTransition, settleViewTransition } from "@/utils/view-transition";

function clickOn(html: string, init: MouseEventInit = {}) {
  document.body.innerHTML = html;
  const anchor = document.querySelector("a")!;
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, "target", { value: anchor });
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-view-transition");
  delete (document as Partial<Document> & { startViewTransition?: unknown }).startViewTransition;
  vi.unstubAllGlobals();
});

describe("viewTransitionTarget", () => {
  it("animates a plain in-app link to another page", () => {
    expect(viewTransitionTarget(clickOn('<a href="/trends?q=ai#top">Trends</a>'), "/docs")).toBe("/trends?q=ai#top");
  });

  it("leaves modified clicks, new tabs, downloads, external and opted-out links alone", () => {
    expect(viewTransitionTarget(clickOn('<a href="/trends">x</a>', { metaKey: true }), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/trends" target="_blank">x</a>'), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/file.pdf" download>x</a>'), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="https://example.org/a">x</a>'), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<div data-view-transition="off"><a href="/login">x</a></div>'), "/docs")).toBeNull();
  });

  it("keeps same-page changes and the stationary forum and projects areas on their own handling", () => {
    expect(viewTransitionTarget(clickOn('<a href="/docs?tab=2">x</a>'), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/forum/topic">x</a>'), "/docs")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/trends">x</a>'), "/projects/p1")).toBeNull();
  });

  it("skips view transitions for /profile redirect links and ?edit= modal destinations", () => {
    expect(viewTransitionTarget(clickOn('<a href="/profile?edit=research">x</a>'), "/settings/profile")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/u/minh.an?edit=research">x</a>'), "/settings/profile")).toBeNull();
    expect(viewTransitionTarget(clickOn('<a href="/profile">x</a>'), "/settings/profile")).toBeNull();
  });
});

describe("runViewTransition", () => {
  it("does nothing where the API is missing", () => {
    const update = vi.fn();
    expect(runViewTransition(update)).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("navigates inside the transition and finishes once the new route settles", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    let callback!: () => Promise<void> | void;
    let finish!: () => void;
    Object.defineProperty(document, "startViewTransition", { configurable: true, writable: true, value: (update: () => Promise<void>) => {
      callback = update;
      return { finished: new Promise<void>((resolve) => { finish = resolve; }) };
    } });
    const update = vi.fn();
    expect(runViewTransition(update)).toBe(true);
    expect(isViewTransitionActive()).toBe(true);

    const committed = callback();
    expect(update).toHaveBeenCalledOnce();
    settleViewTransition();
    await expect(committed).resolves.toBeUndefined();

    finish();
    await vi.waitFor(() => expect(isViewTransitionActive()).toBe(false));
  });

  it("is skipped for users who prefer reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    Object.defineProperty(document, "startViewTransition", { configurable: true, writable: true, value: vi.fn() });
    expect(runViewTransition(vi.fn())).toBe(false);
  });
});
