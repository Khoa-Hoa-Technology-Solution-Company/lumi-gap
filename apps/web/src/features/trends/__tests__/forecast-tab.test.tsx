// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { AxiosError, type AxiosResponse } from "axios";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { TrendForecastFieldSummary, TrendForecastResearchDirection, TrendForecastResponse, TrendForecastSubfieldStat, TrendForecastTopic } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { researchBriefViStrings } from "@/i18n/locales/research-briefs";
import { trendForecastVi } from "@/i18n/locales/trend-forecast/vi";
import { ForecastPanel, ForecastTab, formatForecastProbability, type ForecastPanelProps } from "../components/forecast-tab";

const forecastHooks = vi.hoisted(() => ({ useTrendForecast: vi.fn(), createBrief: vi.fn() }));

vi.mock("@/features/research-briefs/hooks/use-research-briefs", () => ({
  useCreateResearchBrief: () => ({ mutate: forecastHooks.createBrief }),
}));

vi.mock("../hooks/use-trends", () => ({
  useTrendForecast: forecastHooks.useTrendForecast,
  useExplainForecastTopic: () => ({ mutateAsync: vi.fn() }),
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

  it("asks for a missing explanation on request, and says when the limit is reached", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onExplain = vi.fn<(topicId: string) => Promise<void>>().mockRejectedValueOnce(new AxiosError("x", "ERR", undefined, undefined, { status: 429 } as AxiosResponse)).mockRejectedValueOnce(new Error("down")).mockResolvedValue(undefined);
    const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    await act(async () => root.render(<ForecastPanel {...vietnamese} onExplain={onExplain} data={makeForecast([makeTopic(), makeTopic({ rank: 2, topicId: "T2", topicName: "No expl", explanation: null })])} />));
    await act(async () => button("Large language models")!.click());
    expect(container.textContent).not.toContain("Giải thích dự đoán này bằng AI");
    await act(async () => button("No expl")!.click());
    expect(onExplain).not.toHaveBeenCalled();
    await act(async () => button("Giải thích dự đoán này bằng AI: No expl")!.click());
    expect(onExplain).toHaveBeenCalledWith("T2");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("quá nhiều giải thích");
    await act(async () => button("Giải thích dự đoán này bằng AI: No expl")!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Không viết được");
    await act(async () => button("Giải thích dự đoán này bằng AI: No expl")!.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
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

describe("research brief entry points", () => {
  const direction: TrendForecastResearchDirection = {
    topicId: "T90", topicName: "On-device learning", subfieldName: "Artificial Intelligence", kind: "transfer",
    signals: [{ signal: "firstHalfShareChangePct", changePct: 31 }],
    researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "on-device",
  };
  const brief = (onDevelop = vi.fn()) => ({
    pendingKey: null, onDevelop,
    labels: { direction: "Phát triển hướng này", topic: "Phát triển", topicAria: (name: string) => `Phát triển ${name}` },
  });
  const mount = (node: React.ReactNode) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
    return { container, done: () => { act(() => root.unmount()); container.remove(); } };
  };

  it("develops a direction with its topic and kind", () => {
    const onDevelop = vi.fn();
    const { container, done } = mount(<ForecastPanel {...vietnamese} brief={brief(onDevelop)} data={makeForecast([makeTopic()], { researchDirections: [direction] })} />);
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Phát triển hướng này")!;
    act(() => button.click());
    expect(onDevelop).toHaveBeenCalledWith("T90", "transfer");
    done();
  });

  it("develops a ranked topic without a direction kind and not for flagged topics", () => {
    const onDevelop = vi.fn();
    const { container, done } = mount(<ForecastPanel {...vietnamese} brief={brief(onDevelop)} data={makeForecast([makeTopic(), makeTopic({ rank: 2, topicId: "F1", topicName: "Odd", flagged: true })])} />);
    expect(container.querySelector('button[aria-label="Phát triển Odd"]')).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Phát triển Large language models"]')!.click());
    expect(onDevelop).toHaveBeenCalledWith("T1");
    expect(container.querySelector('[data-testid="forecast-detail"]')).toBeNull();
    done();
  });

  it("shows no develop buttons without brief actions", () => {
    const { container, done } = mount(<ForecastPanel {...vietnamese} data={makeForecast([makeTopic()], { researchDirections: [direction] })} />);
    expect(container.textContent).not.toContain("Phát triển hướng này");
    done();
  });
});

describe("trend entry points on a research direction", () => {
  const direction: TrendForecastResearchDirection = {
    topicId: "T90", topicName: "On-device learning", subfieldName: "Artificial Intelligence", kind: "transfer",
    signals: [{ signal: "firstHalfShareChangePct", changePct: 31 }],
    researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "on-device",
  };
  const trend = (compareTopics: string[], handlers: { onViewEvidence?: () => void; onToggleCompare?: () => void } = {}) => ({
    onViewEvidence: handlers.onViewEvidence ?? vi.fn(),
    onToggleCompare: handlers.onToggleCompare ?? vi.fn(),
    compareTopics,
    labels: {
      evidence: "Xem bằng chứng",
      evidenceAria: (name: string) => `Xem bằng chứng cho ${name}`,
      addCompare: "Thêm vào so sánh",
      removeCompare: "Bỏ khỏi so sánh",
      addCompareAria: (name: string) => `Thêm ${name} vào so sánh`,
      removeCompareAria: (name: string) => `Bỏ ${name} khỏi so sánh`,
    },
  });
  const mount = (node: React.ReactNode) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
    return { container, done: () => { act(() => root.unmount()); container.remove(); } };
  };
  const data = () => makeForecast([makeTopic()], { researchDirections: [direction] });

  it("sends View evidence the topic name and its OpenAlex id, and keeps the separate topic page link", () => {
    const onViewEvidence = vi.fn();
    const { container, done } = mount(<ForecastPanel {...vietnamese} trend={trend([], { onViewEvidence })} data={data()} />);
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Xem bằng chứng cho On-device learning"]')!.click());
    expect(onViewEvidence).toHaveBeenCalledWith("On-device learning", "T90");
    expect(container.querySelector('a[href^="/trends/On-device%20learning"]')).not.toBeNull();
    done();
  });

  it("toggles the compare button by whether the topic is already picked", () => {
    const onToggleCompare = vi.fn();
    const off = mount(<ForecastPanel {...vietnamese} trend={trend([], { onToggleCompare })} data={data()} />);
    const add = off.container.querySelector<HTMLButtonElement>('button[aria-label="Thêm On-device learning vào so sánh"]')!;
    expect(add.getAttribute("aria-pressed")).toBe("false");
    act(() => add.click());
    expect(onToggleCompare).toHaveBeenCalledWith("On-device learning");
    off.done();
    const on = mount(<ForecastPanel {...vietnamese} trend={trend(["On-device learning"])} data={data()} />);
    const remove = on.container.querySelector<HTMLButtonElement>('button[aria-label="Bỏ On-device learning khỏi so sánh"]')!;
    expect(remove.getAttribute("aria-pressed")).toBe("true");
    expect(remove.textContent).toBe("Bỏ khỏi so sánh");
    on.done();
  });

  it("shows neither button without trend actions", () => {
    const { container, done } = mount(<ForecastPanel {...vietnamese} data={data()} />);
    expect(container.textContent).not.toContain("Xem bằng chứng");
    done();
  });
});

it("opens a forecast for the reader's own fields with each field's strongest topics and folds the overview of all IT", () => {
  const render = (forecast: TrendForecastResponse) => renderToStaticMarkup(<MemoryRouter><ForecastPanel {...vietnamese} data={forecast} onFieldChange={() => undefined} /></MemoryRouter>);
  const all = render(makeForecast([makeTopic()]));
  expect(all).not.toContain("forecast-highlights");
  expect(all).not.toContain("<details");
  const se = makeTopic({ topicId: "T9", topicName: "Software Testing", rank: 40 });
  const mine = render(makeForecast([makeTopic(), se], { listScope: "mine", highlights: [{ field: "AI", topics: [makeTopic()] }, { field: "Software Engineering", topics: [se] }] }));
  const at = (text: string) => mine.indexOf(text);
  expect(at("Highlights in your fields")).toBeGreaterThan(0);
  expect(at("Software Testing")).toBeLessThan(at('data-testid="forecast-all-it"'));
  expect(at('data-testid="forecast-highlights"')).toBeLessThan(at("<table"));
  expect(at('data-testid="forecast-overview"')).toBeGreaterThan(at("<details"));
  expect(mine).toContain("View only Software Engineering");
  expect(render(makeForecast([], { listScope: "mine", highlights: [{ field: "AI", topics: [] }] }))).toContain("The latest forecast has no topics in your fields.");
});

it("shows the name of a summary topic that is not in the list", () => {
  const html = renderToStaticMarkup(<MemoryRouter><ForecastPanel {...vietnamese} data={makeForecast([], { listScope: "mine", summaryTopicNames: { T1: "Outside Topic" } })} /></MemoryRouter>);
  expect(html).toContain("Outside Topic");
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
    await act(async () => root.render(<MemoryRouter><I18nProvider><ForecastTab /></I18nProvider></MemoryRouter>));

    expect(forecastHooks.useTrendForecast).toHaveBeenCalledWith("en", "all", "");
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

describe("coverage and opportunity on research directions", () => {
  const base: TrendForecastResearchDirection = {
    topicId: "T1", topicName: "Alpha", subfieldName: "Artificial Intelligence", kind: "transfer",
    signals: [{ signal: "firstHalfShareChangePct", changePct: 31 }],
    researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "alpha search",
  };
  const cov = (coverage: number | null, over: Record<string, unknown> = {}) => ({
    kind: "transfer" as const, yearFrom: 2022, yearTo: 2024, topicPapers: 1500, lensPapers: 48, coverage,
    searchTerms: ["transfer learning"], computedAt: "2026-12-01T00:00:00Z", ...over,
  });
  const directions: TrendForecastResearchDirection[] = [
    { ...base, topicId: "A", topicName: "Covered topic", probability: 0.9, outlook: "likely", opportunity: "rising_covered", coverage: cov(0.08), lensMedianCoverage: 0.041 },
    { ...base, topicId: "B", topicName: "Low topic", subfieldName: "Networks", probability: 0.6, outlook: "possible", opportunity: "rising_low_coverage", coverage: cov(0.032), lensMedianCoverage: 0.041 },
    { ...base, topicId: "C", topicName: "Unknown topic", probability: 0.95, outlook: "likely", opportunity: "coverage_unknown", coverage: null },
  ];
  const tc = (key: string, values?: Record<string, string | number>) =>
    ((researchBriefViStrings as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));
  const mount = () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<MemoryRouter><ForecastPanel {...vietnamese} tc={tc} data={makeForecast([makeTopic()], { researchDirections: directions })} /></MemoryRouter>));
    const section = container.querySelector<HTMLElement>("#forecast-research-directions")!;
    return { container, section, done: () => { act(() => root.unmount()); container.remove(); } };
  };
  const listNames = (section: HTMLElement) => Array.from(section.querySelectorAll("ul li button")).map((b) => b.querySelector("span")?.textContent);
  const click = (section: HTMLElement, label: string) => act(() => Array.from(section.querySelectorAll("button")).find((b) => b.textContent === label)!.click());

  it("renders opportunity badges per direction", () => {
    const { section, done } = mount();
    const labels = Array.from(section.querySelectorAll("ul li [data-opportunity]")).map((n) => n.textContent);
    expect(labels).toContain("Đang lên, ít bài phủ — nên xem trước");
    expect(labels).toContain("Đang lên, đã nhiều bài");
    expect(labels).toContain("Chưa có số độ phủ");
    done();
  });

  it("sorts look-first by opportunity, relative coverage and probability, then by the other keys", () => {
    const { section, done } = mount();
    expect(listNames(section)).toEqual(["Low topic", "Covered topic", "Unknown topic"]);
    act(() => { const select = section.querySelector<HTMLSelectElement>('select[aria-label="Sắp xếp theo"]')!; select.value = "probability"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(listNames(section)).toEqual(["Unknown topic", "Covered topic", "Low topic"]);
    act(() => { const select = section.querySelector<HTMLSelectElement>('select[aria-label="Sắp xếp theo"]')!; select.value = "coverage"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(listNames(section)).toEqual(["Low topic", "Covered topic", "Unknown topic"]);
    done();
  });

  it("shows both axes with the Vietnamese number format, and the empty-coverage text", () => {
    const { section, done } = mount();
    // Detail shows the first sorted direction: Low topic.
    const axes = section.querySelector('[data-testid="direction-axes"]')!;
    expect(axes.textContent).toContain("60%");
    expect(axes.textContent).toContain("Độ phủ 3,2% (48/1.500 bài, 2022–2024)");
    expect(axes.textContent).toContain("trung vị hướng này 4,1%");
    expect(axes.textContent).toContain("từ khóa: transfer learning");
    act(() => Array.from(section.querySelectorAll("ul li button")).find((b) => b.textContent?.includes("Unknown topic"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(section.querySelector('[data-axis="coverage"]')?.textContent).toBe("Chưa có số độ phủ");
    done();
  });

  it("explains the badge on demand with the direction's numbers and the caveat", () => {
    const { section, done } = mount();
    expect(section.querySelector('[data-testid="opportunity-why"]')).toBeNull();
    const button = Array.from(section.querySelectorAll("button")).find((b) => b.textContent === "Vì sao?")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    act(() => button.click());
    const panel = section.querySelector('[data-testid="opportunity-why"]')!;
    expect(button.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.textContent).toContain("Ít bài phủ: trong 2022–2024 có 48/1.500 bài của chủ đề (3,2%)");
    expect(panel.textContent).toContain("thấp hơn trung vị 4,1%");
    expect(panel.textContent).toContain("Từ khóa đã tìm: transfer learning");
    expect(panel.textContent).toContain("khoảng trống chỉ được xác nhận ở bước Phân tích khoảng trống");
    act(() => button.click());
    expect(section.querySelector('[data-testid="opportunity-why"]')).toBeNull();
    done();
  });

  it("filters by opportunity label", () => {
    const { section, done } = mount();
    act(() => section.querySelector<HTMLButtonElement>('button[data-filter="rising_covered"]')!.click());
    expect(listNames(section)).toEqual(["Covered topic"]);
    done();
  });

  it("only narrows to my area when chosen, by subfield and keyword", () => {
    const { section, done } = mount();
    expect(section.querySelector('input[type="search"]')).toBeNull();
    expect(listNames(section)).toHaveLength(3);
    click(section, "Theo vùng tôi chọn");
    const input = section.querySelector<HTMLInputElement>('input[type="search"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => { setValue.call(input, "covered"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(listNames(section)).toEqual(["Covered topic"]);
    act(() => { setValue.call(input, ""); input.dispatchEvent(new Event("input", { bubbles: true })); });
    const area = section.querySelector<HTMLSelectElement>('select[aria-label="Lĩnh vực con của tôi"]')!;
    act(() => { area.value = "Networks"; area.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(listNames(section)).toEqual(["Low topic"]);
    click(section, "Khám phá");
    expect(listNames(section)).toHaveLength(3);
    done();
  });
});

describe("tied calibrated probabilities", () => {
  const tc = (key: string, values?: Record<string, string | number>) =>
    ((researchBriefViStrings as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));
  const topics = [1, 2, 3, 4].map((rank) => makeTopic({ rank, topicId: `T${rank}`, topicName: `Topic ${rank}`, probability: rank <= 3 ? 0.75 : 0.4, rawProbability: 0.9 - rank / 10 }));

  it("marks tied topics, shows the model score and explains the tie below the table", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<MemoryRouter><ForecastPanel {...vietnamese} tc={tc} data={makeForecast(topics)} /></MemoryRouter>));
    const markers = Array.from(container.querySelectorAll('[data-testid="forecast-tie-marker"]')).map((n) => n.textContent);
    expect(markers).toEqual(["cùng mức với 2 chủ đề", "cùng mức với 2 chủ đề", "cùng mức với 2 chủ đề"]);
    expect(Array.from(container.querySelectorAll('[data-testid="forecast-model-score"]')).map((n) => n.textContent)).toEqual(["0,80", "0,70", "0,60", "0,50"]);
    expect(container.querySelector('[data-testid="forecast-tie-note"]')?.textContent).toContain("3 chủ đề có cùng xác suất 75%");
    act(() => root.unmount());
    container.remove();
  });
});
