// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ResearchBrief } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { ResearchBriefDetail } from "../components/research-brief-detail";

const hooks = vi.hoisted(() => ({ brief: undefined as unknown, update: vi.fn(), createProject: vi.fn(), compute: vi.fn(), computePending: false, generate: vi.fn(), generatePending: false }));

vi.mock("../hooks/use-research-briefs", () => ({
  useResearchBrief: () => ({ data: hooks.brief, isLoading: false, isError: false, refetch: vi.fn() }),
  useUpdateResearchBrief: () => ({ mutate: hooks.update, isPending: false }),
  useCreateProjectFromBrief: () => ({ mutate: hooks.createProject, isPending: false }),
  useGenerateBriefQuestions: () => ({ mutate: hooks.generate, isPending: hooks.generatePending }),
  useComputeBriefCoverage: () => ({ mutate: hooks.compute, isPending: hooks.computePending }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeBrief(over: Partial<ResearchBrief> = {}): ResearchBrief {
  return {
    id: "b1", status: "DRAFT", sourceKind: "FORECAST_DIRECTION", forecastRunId: "r1", topicId: "T1", topicName: "Federated learning",
    subfieldName: "Artificial Intelligence", directionKind: "transfer", language: "en",
    source: {
      decisionYear: 2026, horizon: 1, dataCutoff: "2026-06-30", scopeVersion: "v1", probability: 1, outlook: "likely",
      signals: {} as never,
    },
    seedPapers: [{ id: "p1", title: "A seed paper", publicationYear: 2024, citationCount: 12, doi: null }],
    questions: [
      { question: "Does it transfer?", scope: "One method", evidenceToSeek: "Two datasets", whyNow: "", paperIds: ["p1"], kind: "transfer", origin: "template" },
      { question: "Is it reproducible?", scope: "One dataset", evidenceToSeek: "Replications", whyNow: "", paperIds: [], kind: "reproducibility", origin: "template" },
    ],
    questionsStatus: "template", questionsError: null,
    selectedQuestion: null, gapAnalysis: null, projectId: null, coverage: [],
    createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
    ...over,
  };
}

async function mount(brief: ResearchBrief) {
  hooks.brief = brief;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<MemoryRouter><I18nProvider><ResearchBriefDetail id={brief.id} /></I18nProvider></MemoryRouter>));
  return { container, done: () => { act(() => root.unmount()); container.remove(); } };
}

const button = (container: HTMLElement, label: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);

describe("ResearchBriefDetail", () => {
  beforeAll(async () => {
    window.localStorage.setItem("lumigap.uiLanguage", "en");
    await loadDictionary("en");
  });

  it("shows the forecast source context with the probability capped at 99%", async () => {
    const { container, done } = await mount(makeBrief());
    expect(container.querySelector("h1")?.textContent).toBe("Federated learning");
    expect(container.textContent).toContain("99%");
    expect(container.textContent).toContain("2026");
    expect(container.textContent).toContain("This is a statistical forecast, not a conclusion.");
    expect(container.textContent).toContain("A seed paper");
    done();
  });

  it("saves the picked candidate without its origin", async () => {
    hooks.update.mockClear();
    const { container, done } = await mount(makeBrief());
    act(() => button(container, "Select this question")!.click());
    const body = hooks.update.mock.calls[0]![0] as { selectedQuestion: Record<string, unknown> };
    expect(body.selectedQuestion).toMatchObject({ question: "Does it transfer?", edited: false });
    expect(body.selectedQuestion).not.toHaveProperty("origin");
    done();
  });

  it("disables project creation until a question is selected", async () => {
    const none = await mount(makeBrief());
    expect((button(none.container, "Create project") as HTMLButtonElement).disabled).toBe(true);
    none.done();

    const picked = await mount(makeBrief({ selectedQuestion: { question: "Does it transfer?", scope: "One method", evidenceToSeek: "Two datasets", whyNow: "", paperIds: [], kind: "transfer", edited: false } }));
    expect((button(picked.container, "Create project") as HTMLButtonElement).disabled).toBe(false);
    expect((picked.container.querySelector("#brief-project-title") as HTMLInputElement).value).toBe("Does it transfer?");
    picked.done();
  });

  it("submits the project with an idempotency key", async () => {
    hooks.createProject.mockClear();
    const { container, done } = await mount(makeBrief({ selectedQuestion: { question: "Does it transfer?", scope: "One method", evidenceToSeek: "x", whyNow: "", paperIds: [], kind: "transfer", edited: false } }));
    act(() => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const body = hooks.createProject.mock.calls[0]![0] as Record<string, unknown>;
    expect(body).toMatchObject({ title: "Does it transfer?", researchField: "Artificial Intelligence", keywords: ["Federated learning"], attachSeedPapers: true, followTopic: false });
    expect(typeof body.idempotencyKey).toBe("string");
    expect(body).not.toHaveProperty("attachGapPapers");
    done();
  });

  it("offers the gap evidence papers and sends the choice when the analysis is ready", async () => {
    hooks.createProject.mockClear();
    const question = { question: "Does it transfer?", scope: "One method", evidenceToSeek: "x", whyNow: "", paperIds: [], kind: "transfer", edited: false } as never;
    const { container, done } = await mount(makeBrief({ selectedQuestion: question, gapAnalysis: { id: "a1", status: "ready", gapCount: 3 } as never }));
    expect(container.textContent).toContain("Add the gap analysis evidence papers to the project (marked as included)");
    act(() => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(hooks.createProject.mock.calls[0]![0]).toMatchObject({ attachGapPapers: true });
    done();
  });

  it("links to the project instead of the form once converted", async () => {
    const { container, done } = await mount(makeBrief({ status: "CONVERTED", projectId: "pr1" }));
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector('a[href="/projects/pr1"]')).not.toBeNull();
    done();
  });

  it("goes from the question straight to the project and points to gap finding there", async () => {
    const { container, done } = await mount(makeBrief());
    expect(Array.from(container.querySelectorAll('h2[id^="brief-step-"]')).map((heading) => heading.textContent)).toEqual(["Step 1Research question", "Step 2Start a project"]);
    expect(container.querySelector('a[href^="/research-gaps"]')).toBeNull();
    expect(container.textContent).toContain("Next, in the project: screen the papers, then find research gaps from at least 2 included papers.");
    done();
  });

  it("still shows a gap analysis run before the step was removed, unless it failed", async () => {
    const ready = await mount(makeBrief({ gapAnalysis: { id: "a1", status: "ready", gapCount: 3 } as never }));
    expect(ready.container.textContent).toContain("3 gaps found");
    expect(ready.container.querySelector('a[href="/research-gaps"]')).not.toBeNull();
    ready.done();

    const failed = await mount(makeBrief({ gapAnalysis: { id: "a1", status: "failed", gapCount: 0 } as never }));
    expect(failed.container.querySelector('a[href="/research-gaps"]')).toBeNull();
    failed.done();
  });

  it("lists coverage per lens with the not-a-gap note and offers to compute it", async () => {
    hooks.compute.mockClear();
    const empty = await mount(makeBrief());
    expect(empty.container.textContent).toContain("Literature coverage");
    expect(button(empty.container, "Compute coverage")).toBeTruthy();
    act(() => button(empty.container, "Compute coverage")!.click());
    expect(hooks.compute).toHaveBeenCalledTimes(1);
    empty.done();

    const { container, done } = await mount(makeBrief({ coverage: [
      { kind: "transfer", yearFrom: 2022, yearTo: 2024, topicPapers: 1500, lensPapers: 48, coverage: 0.032, searchTerms: ["transfer learning", "cross-dataset"], computedAt: "2026-12-01T00:00:00Z" },
    ] }));
    const row = container.querySelector('[data-lens="transfer"]')!;
    expect(row.textContent).toContain("Transfer to a new dataset");
    expect(row.textContent).toContain("3.2%");
    expect(row.textContent).toContain("48/1,500 papers, 2022–2024");
    expect(row.textContent).toContain("transfer learning, cross-dataset");
    expect(container.textContent).toContain("not a verdict on what is missing");
    expect(button(container, "Recompute")).toBeTruthy();
    done();
  });

  it("offers AI question suggestions with the credit cost and relabels once ready", async () => {
    hooks.generate.mockClear();
    const first = await mount(makeBrief());
    expect(first.container.textContent).toContain("does not decide whether a gap exists");
    act(() => button(first.container, "Suggest topic-specific questions (5 credits)")!.click());
    expect(hooks.generate).toHaveBeenCalledTimes(1);
    first.done();

    const ready = await mount(makeBrief({ questionsStatus: "ready" }));
    expect(button(ready.container, "Suggest again (5 credits)")).toBeTruthy();
    ready.done();
  });

  it("disables the button and shows progress while questions are queued or running", async () => {
    for (const status of ["queued", "running"] as const) {
      const { container, done } = await mount(makeBrief({ questionsStatus: status }));
      expect((button(container, "Suggest topic-specific questions (5 credits)") as HTMLButtonElement).disabled).toBe(true);
      expect(container.querySelector('[role="status"]')?.textContent).toContain("Drafting questions from the seed papers…");
      done();
    }
    hooks.generatePending = true;
    const pending = await mount(makeBrief());
    expect((button(pending.container, "Suggest topic-specific questions (5 credits)") as HTMLButtonElement).disabled).toBe(true);
    hooks.generatePending = false;
    pending.done();
  });

  it("shows the failure message and says credits were refunded", async () => {
    const { container, done } = await mount(makeBrief({ questionsStatus: "failed", questionsError: "Model timed out" }));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Model timed out");
    expect(alert.textContent).toContain("Could not draft questions; your credits were refunded.");
    done();
  });

  it("explains when there are no seed papers", async () => {
    hooks.generate.mockImplementation((_: unknown, options: { onSuccess: (r: unknown) => void }) => options.onSuccess({ brief: makeBrief(), queued: false, reason: "no_seed_papers", creditCost: 5 }));
    const { container, done } = await mount(makeBrief());
    act(() => button(container, "Suggest topic-specific questions (5 credits)")!.click());
    expect(container.textContent).toContain("No seed papers in the corpus for this topic yet");
    hooks.generate.mockReset();
    done();
  });

  it("shows the API error message when the request is rejected", async () => {
    hooks.generate.mockImplementation((_: unknown, options: { onError: (e: unknown) => void }) => options.onError({ response: { status: 402, data: { error: { message: "Not enough credits" } } } }));
    const { container, done } = await mount(makeBrief());
    act(() => button(container, "Suggest topic-specific questions (5 credits)")!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Not enough credits");
    hooks.generate.mockReset();
    done();
  });

  it("marks AI questions, shows why now and links the seed papers", async () => {
    const { container, done } = await mount(makeBrief({
      questionsStatus: "ready",
      questions: [
        { question: "Which federated methods transfer?", scope: "s", evidenceToSeek: "e", whyNow: "Forecast is rising", paperIds: ["p1"], kind: "transfer", origin: "ai" },
        { question: "Is it reproducible?", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: "reproducibility", origin: "template" },
      ],
    }));
    const [ai, template] = Array.from(container.querySelectorAll("li[data-origin]"));
    expect(ai!.textContent).toContain("AI");
    expect(ai!.textContent).toContain("Why now: Forecast is rising");
    expect(ai!.querySelector('a[href="/papers/p1"]')?.textContent).toBe("A seed paper");
    expect(template!.textContent).toContain("Template");
    expect(template!.textContent).not.toContain("Why now");
    done();
  });

  it("hides question suggestions once converted", async () => {
    const { container, done } = await mount(makeBrief({ status: "CONVERTED", projectId: "pr1" }));
    expect(button(container, "Suggest topic-specific questions (5 credits)")).toBeUndefined();
    done();
  });

  it("shows why coverage is unavailable and disables the button while computing", async () => {
    hooks.compute.mockImplementation((_: unknown, options: { onSuccess: (r: unknown) => void }) => options.onSuccess({ brief: makeBrief(), unavailableReason: "openalex_budget_exhausted" }));
    const { container, done } = await mount(makeBrief());
    act(() => button(container, "Compute coverage")!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("OpenAlex quota for today is used up, try again later.");
    hooks.compute.mockReset();
    done();

    hooks.computePending = true;
    const pending = await mount(makeBrief());
    expect((button(pending.container, "Computing…") as HTMLButtonElement).disabled).toBe(true);
    hooks.computePending = false;
    pending.done();
  });
});
