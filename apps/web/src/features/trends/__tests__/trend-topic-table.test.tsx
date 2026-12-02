// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrendClassification, TrendVerdict } from "@trend/shared-types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TrendTopicTable } from "../components/trend-topic-table";
import { VerdictFilterChips } from "../components/verdict-filter";
import type { TrendTopicRow } from "../trend-workspace";

// English keys are the English text, so the real provider (which waits for its dictionary) is not needed.
vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string, values?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(values?.[name] ?? "")) }),
}));

function classification(verdict: TrendVerdict): TrendClassification {
  return {
    verdict, confidence: verdict === "rising" ? "high" : null, yearsUsed: 10, totalPapers: 500, mannKendall: null, qValue: null,
    senSlope: 0.4, senSlopeCi95: null, relativeChangePct: 12, recentRelativeChangePct: null, peakRatio: null, reasons: [],
  };
}

function row(topic: string, verdict: TrendVerdict, slope: number | null = 0.4): TrendTopicRow {
  return {
    topic, path: "AI › NLP", verdict, classification: classification(verdict), slope, relativeChangePct: 12, totalPapers: 1200,
    years: [2022, 2023, 2024], shares: [1, 2, 3],
  };
}

const rows = [row("Large Language Models", "rising", 1.25), row("Blockchain", "past_peak", -0.4), row("Neuromorphic Computing", "insufficient", null)];

let root: ReturnType<typeof createRoot> | null = null;
let container: HTMLDivElement | null = null;

function mount(node: React.ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<MemoryRouter><TooltipProvider>{node}</TooltipProvider></MemoryRouter>));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe("TrendTopicTable", () => {
  it("marks the selected row, shows the verdict with an icon and its slope, and selects on click or Enter", () => {
    const onSelect = vi.fn();
    const view = mount(<TrendTopicTable rows={rows} selectedTopic="Blockchain" onSelect={onSelect} yearRange="2022–2024" />);

    const body = [...view.querySelectorAll("tbody tr")];
    expect(body.map((tr) => tr.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(body[0]?.textContent).toContain("Rising");
    expect(body[0]?.querySelector('[data-verdict="rising"] svg')).not.toBeNull();
    expect(body[0]?.textContent).toContain("+1.25");
    expect(body[1]?.textContent).toContain("-0.40");
    expect(body[2]?.textContent).toContain("—");

    act(() => (body[0] as HTMLElement).click());
    expect(onSelect).toHaveBeenLastCalledWith("Large Language Models");
    act(() => {
      body[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSelect).toHaveBeenLastCalledWith("Neuromorphic Computing");
  });
});

describe("VerdictFilterChips", () => {
  it("shows a pill with a count per verdict and reports the chosen one", () => {
    const onChange = vi.fn();
    const counts = { rising: 7, saturated: 3, stable: 5, past_peak: 2, declining: 4, insufficient: 1 };
    const view = mount(<VerdictFilterChips value="rising" onChange={onChange} counts={counts} tested={22} />);

    const pills = [...view.querySelectorAll("button")];
    expect(pills).toHaveLength(7);
    expect(pills[0]?.textContent).toContain("All tested");
    expect(pills[0]?.textContent).toContain("22");
    expect(pills.find((pill) => pill.textContent?.includes("Rising"))?.getAttribute("aria-pressed")).toBe("true");
    expect(pills.find((pill) => pill.textContent?.includes("Declining"))?.textContent).toContain("4");

    act(() => (pills.find((pill) => pill.textContent?.includes("Stable")) as HTMLElement).click());
    expect(onChange).toHaveBeenCalledWith("stable");
  });
});
