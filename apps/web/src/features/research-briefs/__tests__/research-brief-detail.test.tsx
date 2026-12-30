// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ResearchBrief } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { ResearchBriefDetail } from "../components/research-brief-detail";

const hooks = vi.hoisted(() => ({ brief: undefined as unknown, update: vi.fn(), createProject: vi.fn(), compute: vi.fn(), computePending: false, generate: vi.fn(), generatePending: false, requestSeeds: vi.fn(), addPaper: vi.fn() }));

vi.mock("../hooks/use-research-briefs", async (importOriginal) => ({
  isBriefBusy: (await importOriginal<typeof import("../hooks/use-research-briefs")>()).isBriefBusy,
  useRequestBriefSeeds: () => ({ mutate: hooks.requestSeeds, isPending: false }),
  useAddBriefPaper: () => ({ mutate: hooks.addPaper, isPending: false, variables: undefined }),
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
    seedPapers: [{ id: "p1", title: "A seed paper", publicationYear: 2024, citationCount: 12, doi: null, chosenAs: null, openalexId: "W1", addedByUser: false }],
    questions: [
      { question: "Does it transfer?", scope: "One method", evidenceToSeek: "Two datasets", whyNow: "", paperIds: ["p1"], kind: "transfer", origin: "template" },
      { question: "Is it reproducible?", scope: "One dataset", evidenceToSeek: "Replications", whyNow: "", paperIds: [], kind: "reproducibility", origin: "template" },
    ],
    seedsStatus: "ready", seedSource: null, questionsStatus: "template", questionsError: null,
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
    act(() => button(container, "Select this direction")!.click());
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
    expect(Array.from(container.querySelectorAll('h2[id^="brief-step-"]')).map((heading) => heading.textContent)).toEqual(["Step 1Starting direction", "Step 2Start a project"]);
    expect(container.querySelector('a[href^="/research-gaps"]')).toBeNull();
    expect(container.textContent).toContain("Next, in the project: add and screen papers, find research gaps from at least 2 included papers, then settle your research question.");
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
    act(() => button(first.container, "Suggest topic-specific directions (5 credits)")!.click());
    expect(hooks.generate).toHaveBeenCalledTimes(1);
    first.done();

    const ready = await mount(makeBrief({ questionsStatus: "ready" }));
    expect(button(ready.container, "Suggest again (5 credits)")).toBeTruthy();
    ready.done();
  });

  it("disables the button and shows progress while questions are queued or running", async () => {
    for (const status of ["queued", "running"] as const) {
      const { container, done } = await mount(makeBrief({ questionsStatus: status }));
      expect((button(container, "Suggest topic-specific directions (5 credits)") as HTMLButtonElement).disabled).toBe(true);
      expect(container.querySelector('[role="status"]')?.textContent).toContain("Drafting directions from the starter papers…");
      done();
    }
    hooks.generatePending = true;
    const pending = await mount(makeBrief());
    expect((button(pending.container, "Suggest topic-specific directions (5 credits)") as HTMLButtonElement).disabled).toBe(true);
    hooks.generatePending = false;
    pending.done();
  });

  it("shows the failure message and says credits were refunded", async () => {
    const { container, done } = await mount(makeBrief({ questionsStatus: "failed", questionsError: "Model timed out" }));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Model timed out");
    expect(alert.textContent).toContain("Could not draft directions; your credits were refunded.");
    done();
  });

  describe("starter papers", () => {
    const paper = (id: string, chosenAs: ResearchBrief["seedPapers"][number]["chosenAs"]) => ({ id, title: `Paper ${id}`, publicationYear: 2025, citationCount: 3, doi: null, chosenAs, openalexId: null, addedByUser: false });
    const source = (over: Partial<NonNullable<ResearchBrief["seedSource"]>> = {}) => ({ origin: "openalex" as const, eligiblePapers: 12345, yearFrom: 2024, yearTo: 2026, fallbackReason: null, rulesVersion: "seeds-v1", selectedAt: "2026-12-22T00:00:00Z", ...over });
    const section = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-seeds-status]")!;

    it("shows progress and holds question suggestions while papers are being chosen", async () => {
      for (const seedsStatus of ["queued", "running"] as const) {
        const { container, done } = await mount(makeBrief({ seedsStatus, seedPapers: [] }));
        expect(section(container).querySelector('[role="status"]')?.textContent).toContain("Choosing starter papers on OpenAlex…");
        expect(section(container).querySelector("button")).toBeNull();
        expect(section(container).textContent).not.toContain("No starter papers yet.");
        expect((button(container, "Suggest topic-specific directions (5 credits)") as HTMLButtonElement).disabled).toBe(true);
        expect(container.textContent).toContain("You can ask for directions once the starter papers are chosen.");
        expect(container.textContent).toContain("A project created now will start without them.");
        // The template questions do not need the papers.
        expect((button(container, "Select this direction") as HTMLButtonElement).disabled).toBe(false);
        done();
      }
    });

    it("says how many papers were chosen from how many, and why each one was", async () => {
      const { container, done } = await mount(makeBrief({ seedSource: source(), seedPapers: [paper("a", "transfer"), paper("b", "topic"), paper("kept", null)] }));
      expect(section(container).textContent).toContain("2 papers chosen from 12,345 matching papers on OpenAlex (2024–2026)");
      expect(section(container).textContent).toContain("do not represent the whole topic");
      expect(section(container).textContent).not.toContain("in its title");
      expect(section(container).querySelector('[data-chosen-as="transfer"]')?.textContent).toContain("Transfer to a new dataset");
      expect(section(container).querySelector('[data-chosen-as="topic"]')?.textContent).toContain("Represents the topic");
      expect(section(container).querySelectorAll("li")).toHaveLength(3);
      expect(section(container).querySelectorAll("li[data-chosen-as]")).toHaveLength(2);
      expect(section(container).querySelector("button")).toBeNull();
      done();
    });

    it("labels the overview and the recent paper, and says the AI does not read the overview", async () => {
      const { container, done } = await mount(makeBrief({ seedSource: source(), seedPapers: [paper("o", "overview"), paper("a", "topic"), paper("n", "recent"), paper("t", "transfer")] }));
      expect(section(container).querySelector('[data-chosen-as="overview"]')?.textContent).toContain("Overview");
      expect(section(container).querySelector('[data-chosen-as="recent"]')?.textContent).toContain("Recent");
      expect(section(container).textContent).toContain("3 papers chosen from 12,345 matching papers");
      expect(section(container).textContent).toContain("the AI does not use it to suggest directions");
      expect(section(container).textContent).not.toContain("in its title");
      done();
      const without = await mount(makeBrief({ seedSource: source(), seedPapers: [paper("a", "topic"), paper("n", "recent")] }));
      expect(section(without.container).textContent).not.toContain("1 overview");
      expect(section(without.container).textContent).toContain("No paper names “Transfer to a new dataset” in its title");
      without.done();
    });

    it("says when no paper of the brief's direction was found, without calling it a gap", async () => {
      const direction = await mount(makeBrief({ seedSource: source(), seedPapers: [paper("a", "topic")] }));
      expect(section(direction.container).textContent).toContain("No paper names “Transfer to a new dataset” in its title");
      expect(section(direction.container).textContent).toContain("That does not mean nobody has done it.");
      direction.done();
      const topic = await mount(makeBrief({ directionKind: null, seedSource: source(), seedPapers: [paper("a", "topic")] }));
      expect(section(topic.container).textContent).not.toContain("in its title");
      topic.done();
    });

    it("explains library papers and offers a retry only after an outage", async () => {
      for (const [fallbackReason, text, retry] of [
        ["openalex_unavailable", "OpenAlex could not be reached", true],
        ["openalex_budget_exhausted", "quota for the day was used up", true],
        ["no_match", "OpenAlex has no suitable paper", false],
        ["disabled", "These papers come from our own library", false],
      ] as const) {
        const { container, done } = await mount(makeBrief({ seedSource: source({ origin: "corpus", eligiblePapers: null, fallbackReason }), seedPapers: [paper("a", null)] }));
        expect(section(container).textContent).toContain(text);
        expect(section(container).textContent).toContain("important ones may be missing");
        expect(Boolean(button(section(container), "Retry"))).toBe(retry);
        done();
      }
    });

    it("gives the reason and no pointless request when neither OpenAlex nor the library has papers", async () => {
      const { container, done } = await mount(makeBrief({ seedSource: source({ origin: "corpus", eligiblePapers: null, fallbackReason: "no_match" }), seedPapers: [] }));
      expect(section(container).textContent).toContain("OpenAlex has no suitable paper for this topic.");
      expect(section(container).textContent).toContain("No starter papers yet.");
      expect(section(container).textContent).not.toContain("These papers come from our own library");
      expect(section(container).querySelector("button")).toBeNull();
      expect(section(container).querySelector('a[href^="/home?q="]')).not.toBeNull();
      done();
    });

    it("offers a retry after a failure and says whether papers were kept", async () => {
      hooks.requestSeeds.mockReset();
      const empty = await mount(makeBrief({ seedsStatus: "failed", seedPapers: [] }));
      expect(section(empty.container).querySelector('[role="alert"]')?.textContent).toBe("Could not get starter papers.");
      expect(section(empty.container).querySelector('a[href^="/home?q="]')).not.toBeNull();
      act(() => button(section(empty.container), "Retry")!.click());
      expect(hooks.requestSeeds).toHaveBeenCalledTimes(1);
      act(() => hooks.requestSeeds.mock.calls[0]![1].onError(new Error("429")));
      expect(section(empty.container).textContent).toContain("Could not request papers. Try again later.");
      empty.done();
      const kept = await mount(makeBrief({ seedsStatus: "failed", seedSource: source() }));
      expect(section(kept.container).querySelector('[role="alert"]')?.textContent).toBe("Could not get new papers. The current ones were kept.");
      kept.done();
    });

    it("lets an older brief ask for papers, but not a converted one or one writing questions", async () => {
      const idle = await mount(makeBrief({ seedsStatus: "idle" }));
      expect((button(section(idle.container), "Get papers from OpenAlex") as HTMLButtonElement).disabled).toBe(false);
      idle.done();
      const busy = await mount(makeBrief({ seedsStatus: "idle", questionsStatus: "running" }));
      expect((button(section(busy.container), "Get papers from OpenAlex") as HTMLButtonElement).disabled).toBe(true);
      busy.done();
      const converted = await mount(makeBrief({ status: "CONVERTED", projectId: "pr1", seedsStatus: "failed", seedPapers: [] }));
      expect(section(converted.container).querySelector("button")).toBeNull();
      expect(section(converted.container).querySelector('[role="alert"]')).toBeNull();
      converted.done();
    });
  });

  it("explains when there are no seed papers", async () => {
    hooks.generate.mockImplementation((_: unknown, options: { onSuccess: (r: unknown) => void }) => options.onSuccess({ brief: makeBrief(), queued: false, reason: "no_seed_papers", creditCost: 5 }));
    const { container, done } = await mount(makeBrief({ seedPapers: [] }));
    act(() => button(container, "Suggest topic-specific directions (5 credits)")!.click());
    expect(container.textContent).toContain("There are no starter papers yet, so specific directions cannot be suggested.");
    hooks.generate.mockReset();
    done();
  });

  it("shows the API error message when the request is rejected", async () => {
    hooks.generate.mockImplementation((_: unknown, options: { onError: (e: unknown) => void }) => options.onError({ response: { status: 402, data: { error: { message: "Not enough credits" } } } }));
    const { container, done } = await mount(makeBrief());
    act(() => button(container, "Suggest topic-specific directions (5 credits)")!.click());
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

  describe("basis of an AI question", () => {
    const grounding = {
      quotes: [{ paperId: "p1", about: "data" as const, text: "a large-scale field study" }, { paperId: "gone", about: null, text: "a benchmark of tutoring dialogues" }],
      difference: { comparedTo: "p1", dimension: "population" as const, text: "Pupils instead of students." },
      searchQuery: "field study pupils feedback",
    };
    const ai = { question: "Does it help pupils?", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: ["p1"], kind: "transfer" as const };

    it("shows the quotes with their papers and the difference, folded", async () => {
      const { container, done } = await mount(makeBrief({ questions: [{ ...ai, ...grounding, origin: "ai" }, { ...ai, question: "Template?", origin: "template" }] }));
      const details = container.querySelectorAll<HTMLDetailsElement>("details[data-grounding]");
      expect(details).toHaveLength(1);
      expect(details[0]!.open).toBe(false);
      expect(details[0]!.querySelector("q")?.textContent).toBe("a large-scale field study");
      expect(details[0]!.querySelector('a[href="/papers/p1"]')?.textContent).toBe("A seed paper");
      expect(details[0]!.textContent).toContain("a paper no longer in this brief");
      expect(details[0]!.textContent).toContain("Population: Pupils instead of students.");
      expect(details[0]!.textContent).toContain("Read the papers to be sure");
      done();
    });

    it("sends only the question's own fields when it is picked or edited", async () => {
      hooks.update.mockClear();
      const { container, done } = await mount(makeBrief({ questions: [{ ...ai, ...grounding, origin: "ai" }], selectedQuestion: { ...ai, ...grounding, question: "Does it help younger pupils?", edited: true } }));
      act(() => button(container, "Select this direction")!.click());
      expect(hooks.update.mock.calls[0]![0]).toEqual({ selectedQuestion: { ...ai, edited: false } });
      const area = container.querySelector<HTMLTextAreaElement>("#brief-question-edit")!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Does it help older pupils?");
        area.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => button(container, "Save direction")!.click());
      expect(hooks.update.mock.calls[1]![0]).toEqual({ selectedQuestion: { ...ai, question: "Does it help older pupils?", edited: true } });
      done();
    });

    it("says an edited question shows the basis of the original one", async () => {
      const { container, done } = await mount(makeBrief({ questions: [], selectedQuestion: { ...ai, ...grounding, edited: true } }));
      expect(container.querySelector("details[data-grounding]")?.textContent).toContain("before you edited it");
      done();
      const replaced = await mount(makeBrief({ questions: [], selectedQuestion: { ...ai, ...grounding, edited: false } }));
      expect(replaced.container.querySelector("details[data-grounding]")?.textContent).not.toContain("before you edited it");
      replaced.done();
      const listed = await mount(makeBrief({ questions: [{ ...ai, ...grounding, origin: "ai" }], selectedQuestion: { ...ai, ...grounding, edited: false } }));
      expect(listed.container.querySelectorAll("details[data-grounding]")).toHaveLength(1);
      listed.done();
    });
  });

  describe("closest papers of an AI question", () => {
    const near = (openalexId: string) => ({ openalexId, title: `Near ${openalexId}`, publicationYear: 2025, citationCount: 3, doi: null });
    const withNearest = (nearestPapers: ReturnType<typeof near>[] | null, over: Partial<ResearchBrief> = {}) =>
      makeBrief({ questions: [{ question: "Does it help pupils?", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: "transfer", origin: "ai", nearestPapers }], ...over });
    const nearest = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-nearest]")!;
    const addButtons = (container: HTMLElement) => Array.from(nearest(container).querySelectorAll("button"));

    it("links to OpenAlex and adds a paper, but not one the brief has", async () => {
      const { container, done } = await mount(withNearest([near("W1"), near("W2")]));
      const link = nearest(container).querySelectorAll("a")[1]!;
      expect([link.getAttribute("href"), link.target, link.rel]).toEqual(["https://openalex.org/W2", "_blank", "noopener noreferrer"]);
      expect(nearest(container).textContent).toContain("Already in the brief");
      expect(addButtons(container)).toHaveLength(1);
      act(() => addButtons(container)[0]!.click());
      expect(hooks.addPaper.mock.calls[0]![0]).toEqual({ openalexId: "W2" });
      done();
    });

    it("never presents an empty or failed search as a gap", async () => {
      const none = await mount(withNearest([]));
      expect(nearest(none.container).textContent).toContain("That does not mean nobody has done it.");
      none.done();
      const failed = await mount(withNearest(null));
      expect(nearest(failed.container).textContent).toContain("We could not look up the closest papers");
      failed.done();
      const older = await mount(makeBrief());
      expect(nearest(older.container)).toBeNull();
      older.done();
    });

    it("offers no adding on a converted brief, and holds it while papers are chosen or the brief is full", async () => {
      const converted = await mount(withNearest([near("W2")], { status: "CONVERTED", projectId: "pr1" }));
      expect(addButtons(converted.container)).toHaveLength(0);
      converted.done();
      const choosing = await mount(withNearest([near("W2")], { seedsStatus: "running" }));
      expect(addButtons(choosing.container)[0]!.disabled).toBe(true);
      choosing.done();
      const seed = makeBrief().seedPapers[0]!;
      const full = await mount(withNearest([near("W2")], { seedPapers: Array.from({ length: 10 }, (_, n) => ({ ...seed, id: `p${n}`, openalexId: `W10${n}`, addedByUser: n === 9 })) }));
      expect(addButtons(full.container)[0]!.disabled).toBe(true);
      expect(nearest(full.container).textContent).toContain("already has 10 papers");
      expect(full.container.textContent).toContain("Added by you");
      full.done();
    });
  });

  it("hides question suggestions once converted", async () => {
    const { container, done } = await mount(makeBrief({ status: "CONVERTED", projectId: "pr1" }));
    expect(button(container, "Suggest topic-specific directions (5 credits)")).toBeUndefined();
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
