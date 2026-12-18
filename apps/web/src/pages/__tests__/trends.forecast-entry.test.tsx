// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { TrendsPage } from "../trends";

const overview = vi.hoisted(() => vi.fn(() => ({ data: undefined, isError: true })));

vi.mock("@/features/trends/hooks/use-trends", () => ({
  useTrendsOverview: overview,
  useTrendPersonalScope: () => ({}),
  useTrendCompare: () => ({}),
  useTrendRelationships: () => ({}),
  useExplainTrend: () => ({}),
  useTrendExplainHistory: () => ({}),
  useTrendEmerging: () => ({}),
}));

vi.mock("@/features/trends/components/forecast-tab", () => ({
  ForecastTab: () => <div>Stored forecast content</div>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("opens the stored forecast by default and loads the overview only for the other tabs", async () => {
  await loadDictionary("en");
  window.localStorage.setItem("lumigap.uiLanguage", "en");
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/trends"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <I18nProvider><TrendsPage /></I18nProvider>
      </MemoryRouter>,
    ));

    expect(container.querySelector('[role="tabpanel"]')?.textContent).toContain("Stored forecast content");
    expect(overview).toHaveBeenCalledWith(expect.any(Object), { enabled: false });
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((button) => button.id)).toEqual(["trends-tab-forecast", "trends-tab-topics", "trends-tab-compare"]);
    expect(tabs.map((button) => button.textContent)).toEqual(["Forecast", "Topics", "Compare"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    act(() => tabs[1]?.click());
    expect(overview).toHaveBeenCalledWith(expect.any(Object), { enabled: true });
    expect(container.querySelector('[role="tabpanel"]')?.textContent).toContain("Failed to load trends data.");
  } finally {
    act(() => root.unmount());
    window.localStorage.removeItem("lumigap.uiLanguage");
  }
});
