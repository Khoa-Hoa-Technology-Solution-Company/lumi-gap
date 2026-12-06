// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { TrendForecastFieldSummary, TrendForecastResearchDirection, TrendForecastResponse, TrendForecastSubfieldStat, TrendForecastTopic } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { trendForecastVi } from "@/i18n/locales/trend-forecast/vi";
import { ForecastPanel, ForecastTab, formatForecastProbability, type ForecastPanelProps } from "../components/forecast-tab";

const forecastHooks = vi.hoisted(() => ({ useTrendForecast: vi.fn() }));

vi.mock("../hooks/use-trends", () => ({
  useTrendForecast: forecastHooks.useTrendForecast,
  useRefreshTrendForecast: () => ({ isPending: false, isSuccess: false }),
}));

const vietnamese: Pick<ForecastPanelProps, "language" | "t"> = {
  language: "vi",
  t: (key, values) => trendForecastVi[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? "")),
};

function makeTopic(over: Partial<TrendForecastTopic> = {}): TrendForecastTopic {
  return {
    rank: 1,
    topicId: "T1",
    topicName: "Large language models",
    subfieldName: "Artificial Intelligence",
    probability: 1,
    rawProbability: 0.97,
    outlook: "likely",
    signals: {
      firstHalfShareChangePct: 45.2,
      lastYearShareChangePct: 20,
      longTrendPctPerYear: 8,
      neighborShareChangePct: -3.4,
      secondaryAttentionChangePct: 12,
      acceleration: "faster",
      papersLastYear: 1234,
      strongest: [{ signal: "firstHalfShareChangePct", pushes: "up" }, { signal: "neighborShareChangePct", pushes: "down" }],
    },
    flagged: false,
    explanation: { language: "vi", summary: "Chủ đề đang tăng rất nhanh.", reasons: [{ text: "Tỷ trọng tăng", signals: ["firstHalfShareChangePct"] }], possibleDrivers: [], suggestions: [], cautions: [] },
    ...over,
  };
}

const SUBFIELDS: TrendForecastSubfieldStat[] = [
  { subfieldName: "Artificial Intelligence", topics: 20, likely: 4, possible: 3, expectedFastGrowers: 5.46, lift: 2.72, small: false, topTopics: [] },
  { subfieldName: "Tiny Subfield", topics: 3, likely: 0, possible: 1, expectedFastGrowers: 0.4, lift: 1.3, small: true, topTopics: [] },
];

const SUMMARY: TrendForecastFieldSummary = {
  language: "vi",
  headline: "AI tạo sinh dẫn đầu đà tăng",
  summary: "Tóm tắt toàn lĩnh vực.",
  themes: [{ title: "Mô hình ngôn ngữ", text: "Nhiều chủ đề liên quan.", topicIds: ["T1", "UNKNOWN"] }],
  subfieldOutlook: [{ subfieldName: "Artificial Intelligence", text: "Tăng mạnh." }],
  suggestions: ["Theo dõi LLM"],
  cautions: ["Chỉ là thống kê"],
};

function makeForecast(topics: TrendForecastTopic[], over: Partial<TrendForecastResponse> = {}): TrendForecastResponse {
  return {
    runId: "r1", scopeVersion: "v1", decisionYear: 2026, horizon: 1, dataCutoff: "2026-06-30", labelTop: 0.1,
    question: "Chủ đề nào sẽ tăng nhanh nhất?",
    trackRecord: { years: 5, k: 10, precisionAtK: 0.62, baseRate: 0.1, auc: 0.81, eceRaw: 0.12, eceCalibrated: 0.03 },
    subfields: SUBFIELDS, fieldSummary: SUMMARY, researchDirections: [],
    topics, generatedAt: "2026-12-01T00:00:00Z",
    ...over,
  };
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ForecastPanel", () => {
  it("caps the probability inside 1-99%", () => {
    expect(formatForecastProbability(1)).toBe("99%");
    expect(formatForecastProbability(0.001)).toBe("1%");
    expect(formatForecastProbability(0.455)).toBe("46%");
  });

  it("renders ranked topics, outlook labels, signed changes and the track record", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={makeForecast([
      makeTopic(),
      makeTopic({ rank: 2, topicId: "T2", topicName: "Edge AI", probability: 0.5, outlook: "possible" }),
      makeTopic({ rank: 3, topicId: "T3", topicName: "Old topic", probability: 0.1, outlook: "unlikely" }),
    ])} />);
    expect(html).toContain("Large language models");
    expect(html).toContain("99%");
    expect(html).not.toContain("100%");
    expect(html).toContain("Khả năng cao");
    expect(html).toContain("Có thể");
    expect(html).toContain("Khả năng thấp");
    expect(html).toContain("+45%");
    expect(html).toContain("-3%");
    expect(html).toContain("62% trong top 10");
    expect(html).toContain("Độ tin cậy của mô hình");
  });

  it("shows flagged topics apart, without a forecast", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={makeForecast([
      makeTopic(),
      makeTopic({ rank: 2, topicId: "F1", topicName: "Reclassified topic", flagged: true }),
    ])} />);
    expect(html).toContain("Biến động bất thường, cần kiểm tra");
    expect(html.indexOf("Reclassified topic")).toBeGreaterThan(html.indexOf("Biến động bất thường"));
  });

  it("shows the empty state for null and the refresh button only when given", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={null} />);
    expect(html).toContain("Chưa có kết quả dự đoán");
    expect(html).not.toContain("Chạy lại dự đoán");
    expect(renderToStaticMarkup(<ForecastPanel {...vietnamese} data={null} onRefresh={() => {}} />)).toContain("Chạy lại dự đoán");
  });

  it("expands a row to show the explanation, or says there is none", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic(), makeTopic({ rank: 2, topicId: "T2", topicName: "No expl", explanation: null })])} />));
    const click = (label: string) => act(() => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());
    expect(container.textContent).not.toContain("Chủ đề đang tăng rất nhanh.");
    click("Large language models");
    expect(container.textContent).toContain("Chủ đề đang tăng rất nhanh.");
    click("No expl");
    expect(container.textContent).toContain("Chưa có phần giải thích AI cho chủ đề này");
    act(() => root.unmount());
    container.remove();
  });

  it("renders the field headline and a theme chip with the topic name (id as fallback)", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()])} />);
    expect(html).toContain("Bức tranh chung");
    expect(html).toContain("AI tạo sinh dẫn đầu đà tăng");
    expect(html).toContain("Large language models");
    expect(html).toContain("UNKNOWN");
    expect(html.indexOf("Bức tranh chung")).toBeGreaterThan(html.indexOf("Đây là dự đoán thống kê"));
    expect(html.indexOf("Bức tranh chung")).toBeLessThan(html.indexOf("Độ tin cậy của mô hình"));
  });

  it("renders the subfield table with the lift as ×", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()])} />);
    expect(html).toContain("Theo lĩnh vực con");
    expect(html).toContain("×2.72");
    expect(html).toContain("5.5");
    expect(html).toContain("Hệ số &gt; 1");
  });

  it("hides small subfields until the toggle is clicked", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()])} />));
    expect(container.textContent).not.toContain("Tiny Subfield");
    const toggle = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Hiện lĩnh vực nhỏ (1)")!;
    act(() => toggle.click());
    expect(container.textContent).toContain("Tiny Subfield");
    expect(container.textContent).toContain("ít chủ đề");
    act(() => root.unmount());
    container.remove();
  });

  it("opens the topic row when a theme chip is clicked", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()])} />));
    expect(container.querySelector('[data-testid="forecast-detail"]')).toBeNull();
    const chip = Array.from(container.querySelectorAll('[data-testid="forecast-theme"] button')).find((b) => b.textContent === "Large language models") as HTMLButtonElement;
    act(() => chip.click());
    expect(container.querySelector('[data-testid="forecast-detail"]')).not.toBeNull();
    act(() => root.unmount());
    container.remove();
  });

  it("shows a fallback line when there is no field summary", () => {
    const html = renderToStaticMarkup(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()], { fieldSummary: null })} />);
    expect(html).toContain("Chưa có phần tổng hợp AI cho lần dự đoán này");
    expect(html).toContain("Theo lĩnh vực con");
  });

  it("narrows directions from the subfield table and carries the question into the gap workflow", () => {
    const direction: TrendForecastResearchDirection = {
      topicId: "T90", topicName: "On-device learning", subfieldName: "Artificial Intelligence", kind: "transfer",
      signals: [{ signal: "firstHalfShareChangePct", changePct: 31 }],
      researchQuestion: "Mô hình còn hoạt động tốt trên thiết bị khác không?",
      scope: "Chọn một phương pháp và một thước đo.",
      evidenceToSeek: "Tìm bài báo cáo kết quả trên hai thiết bị.",
      searchQuery: "On-device learning cross-dataset evaluation",
    };
    const data = makeForecast([makeTopic()], {
      researchDirections: [
        { ...direction, topicId: "T99", topicName: "Distributed monitoring", subfieldName: "Networks" },
        direction,
      ],
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => root.render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><ForecastPanel {...vietnamese} data={data} /></MemoryRouter>));
      const section = container.querySelector<HTMLElement>("#forecast-research-directions")!;
      expect(section.textContent).toContain("Distributed monitoring");
      act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Khám phá hướng nghiên cứu trong Artificial Intelligence"]')!.click());
      expect(section.querySelector("select")?.value).toBe("Artificial Intelligence");
      expect(section.textContent).not.toContain("Distributed monitoring");
      expect(section.textContent).toContain(direction.researchQuestion);
      expect(document.activeElement).toBe(section);
      const gapLink = section.querySelector<HTMLAnchorElement>('a[href^="/research-gaps?"]')!;
      const params = new URL(gapLink.href).searchParams;
      expect(Object.fromEntries(params)).toEqual({
        topic: direction.topicName, topicId: direction.topicId, researchQuestion: direction.researchQuestion, from: "forecast",
      });
      const search = section.querySelector<HTMLAnchorElement>('a[href^="/home?"]')!;
      expect(new URL(search.href).searchParams.get("q")).toBe(direction.searchQuery);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});

it("uses French interface labels while requesting the English forecast", async () => {
  await loadDictionary("fr");
  window.localStorage.setItem("lumigap.uiLanguage", "fr");
  const question = "Which topics may gain publication share?";
  const headline = "Artificial intelligence may gain share";
  forecastHooks.useTrendForecast.mockReturnValue({
    data: makeForecast([makeTopic({ explanation: null })], {
      question,
      fieldSummary: { language: "en", headline, summary: headline, themes: [], subfieldOutlook: [], suggestions: [], cautions: [] },
    }),
  });

  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<I18nProvider><ForecastTab /></I18nProvider>));

    expect(forecastHooks.useTrendForecast).toHaveBeenCalledWith("en");
    expect(container.querySelector('table[aria-label="Tableau des prévisions de tendance"]')).toBeTruthy();
    expect(container.textContent).toContain("Fiabilité du modèle");
    expect(container.textContent).toContain("62 % des 10 premiers sujets");
    expect(container.querySelector('span[lang="en"]')?.textContent).toBe(question);
    expect(container.querySelector('p[lang="en"]')?.textContent).toBe(headline);
  } finally {
    act(() => root.unmount());
    window.localStorage.removeItem("lumigap.uiLanguage");
  }
});
