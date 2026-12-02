// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { AuthLayout } from "../AuthLayout";

it("keeps the login route visible immediately and gracefully falls back when WebGL2 is unavailable", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/login"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<form aria-label="Sign in" />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    });

    // Auth form renders immediately while the decorative prism background loads lazily.
    expect(container.querySelector('form[aria-label="Sign in"]')).not.toBeNull();
    await act(async () => {
      await import("@/components/ui/three-prism-background");
    });
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(getContext).toHaveBeenCalledWith("webgl2", expect.any(Object));
    }, { timeout: 10_000 });

    expect(container.querySelector('form[aria-label="Sign in"]')).not.toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  } finally {
    act(() => root.unmount());
    getContext.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("toggles form visibility with the icon-only hide/show button and restores on Escape", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const container = document.createElement("div");
  const root = createRoot(container);

  try {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/login"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<form aria-label="Sign in" />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
    });

    const toggleButton = container.querySelector<HTMLButtonElement>('button[aria-label="Hide form"]');
    expect(toggleButton).not.toBeNull();
    expect(toggleButton?.textContent?.trim()).toBe("");
    expect(toggleButton?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      toggleButton?.click();
    });

    const showButton = container.querySelector<HTMLButtonElement>('button[aria-label="Show form"]');
    expect(showButton).not.toBeNull();
    expect(showButton?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('[aria-hidden="true"] form[aria-label="Sign in"]')).not.toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(container.querySelector('button[aria-label="Hide form"]')).not.toBeNull();
  } finally {
    act(() => root.unmount());
    getContext.mockRestore();
    vi.unstubAllGlobals();
  }
});
