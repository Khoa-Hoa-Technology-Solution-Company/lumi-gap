// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { runLoginLightTransition } from "../login-light-transition";

afterEach(() => {
  document.querySelectorAll('[data-lumi-login-transition="true"]').forEach((el) => el.remove());
  vi.restoreAllMocks();
});

it("navigates immediately without creating an overlay when Web Animations API is unavailable", () => {
  const onNavigate = vi.fn();
  const started = runLoginLightTransition({ x: 320, y: 420 }, onNavigate);

  expect(started).toBe(false);
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-lumi-login-transition="true"]')).toBeNull();
});

it("mounts the expanding light overlay at the click origin, commits navigation, and cleans up after fade", async () => {
  const animations: Array<{ resolve: () => void }> = [];
  const animateMock = vi.fn(() => {
    let resolve!: () => void;
    const finished = new Promise<void>((res) => {
      resolve = res;
    });
    animations.push({ resolve });
    return { finished } as unknown as Animation;
  });

  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: animateMock,
  });

  try {
    const onNavigate = vi.fn();
    const started = runLoginLightTransition({ x: 240, y: 360 }, onNavigate);

    expect(started).toBe(true);
    const overlay = document.querySelector<HTMLDivElement>('[data-lumi-login-transition="true"]');
    expect(overlay).not.toBeNull();
    // 5 animated layers: spark, rayH, rayV, prismRing, lightVeil
    expect(animateMock).toHaveBeenCalledTimes(5);

    // Finish the veil expansion animation (5th animate call)
    animations[4]!.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onNavigate).toHaveBeenCalledTimes(1);
    // 6th animate call is the overlay dissolve fade-out
    expect(animateMock).toHaveBeenCalledTimes(6);

    // Finish dissolve fade-out and verify cleanup
    animations[5]!.resolve();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-lumi-login-transition="true"]')).toBeNull();
    });
  } finally {
    delete (Element.prototype as { animate?: unknown }).animate;
  }
});
