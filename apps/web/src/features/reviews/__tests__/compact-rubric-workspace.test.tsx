// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewWorkspacePage } from "@/pages/reviews/review-workspace";
import { computeRubricReadiness } from "@/features/reviews/review-readiness";
import { useAuthStore } from "@/stores/auth-store";
import type { User } from "@trend/shared-types";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  submit: vi.fn(),
  workspace: null as any,
  attachTemplate: null as (() => void) | null,
  readerMountCount: 0,
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string, values?: Record<string, string | number>) => {
      if (!values) return key;
      let out = key;
      for (const [k, v] of Object.entries(values)) out += `:${k}=${v}`;
      return out;
    },
  }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/submissions/components/content-comparison", () => ({
  ContentComparison: () => <div data-testid="content-comparison">ContentComparison</div>,
}));
vi.mock("@/features/reviews/components/assigned-review-advisory", () => ({
  AssignedReviewAdvisory: () => null,
}));
vi.mock("@/features/reviews/components/next-mentor-review", () => ({
  NextMentorReview: () => null,
}));
vi.mock("@/features/reviews/components/review-template-selector-dialog", () => ({
  ReviewTemplateSelectorDialog: ({ open, onChanged }: { open: boolean; onChanged: () => void }) => open
    ? <button onClick={() => { mocks.attachTemplate?.(); onChanged(); }}>Apply test rubric</button>
    : null,
}));
vi.mock("@/features/reviews/components/assigned-revision-reader", () => ({
  AssignedRevisionReader: function MockReader() {
    useEffect(() => {
      mocks.readerMountCount += 1;
    }, []);
    return <div data-testid="pdf-reader">PDF Reader</div>;
  },
}));
vi.mock("@/features/reviews", () => ({
  useReviewWorkspace: () => ({ data: mocks.workspace, isLoading: false, error: null, refetch: vi.fn() }),
  useSaveReview: () => ({ mutateAsync: mocks.save, isPending: false }),
  useSubmitReview: () => ({ mutateAsync: mocks.submit, isPending: false }),
}));

function makeWorkspace(overrides: Partial<any> = {}) {
  return {
    assignment: {
      id: "assign-1",
      submissionId: { id: "sub-1", title: "Compact Rubric Paper", currentRevisionNumber: 1 },
    },
    request: { id: "req-1", origin: "MENTOR_GUIDANCE", status: "IN_REVIEW" },
    review: null,
    responses: [{ criterionKey: "methods", performanceLevelId: undefined, comment: "", notApplicable: false }],
    requiredRevisions: [],
    templateVersion: {
      id: "template-version-1",
      versionNumber: 1,
      reviewMode: "RUBRIC_ASSESSMENT",
      guidelines: ["Evidence-based peer review"],
    },
    criteria: [
      {
        key: "problem",
        title: "Problem & Gap",
        description: "Clarity of research problem",
        order: 1,
        required: true,
        allowNotApplicable: false,
        weight: 2,
        levels: [
          { id: "p-1", score: 1, label: "Weak", description: "Unclear problem" },
          { id: "p-2", score: 2, label: "Fair", description: "Partially defined" },
          { id: "p-3", score: 3, label: "Good", description: "Clear problem" },
          { id: "p-4", score: 4, label: "Strong", description: "Rigorous gap" },
        ],
      },
      {
        key: "methods",
        title: "Methodology",
        description: "Soundness of experimental design",
        order: 2,
        required: true,
        allowNotApplicable: true,
        weight: 3,
        levels: [
          { id: "m-1", score: 1, label: "Weak", description: "Flawed methods" },
          { id: "m-2", score: 2, label: "Fair", description: "Missing baselines" },
          { id: "m-3", score: 3, label: "Good", description: "Sound design" },
          { id: "m-4", score: 4, label: "Strong", description: "Reproducible & strong" },
        ],
      },
    ],
    artifactRevision: { id: "rev-1", revisionNumber: 1, contentType: "application/pdf" },
    previousRevisionItems: [],
    previousReviews: [],
    roundNumber: 1,
    ...overrides,
  };
}

let root: Root;
let host: HTMLDivElement;
let client: QueryClient;

function SubmittedRequest() {
  const location = useLocation();
  return <output data-testid="submitted-request">{location.pathname}{location.search}</output>;
}
function MentorRoute() {
  const location = useLocation();
  return new URLSearchParams(location.search).get("view") === "review-request" ? <SubmittedRequest /> : <ReviewWorkspacePage />;
}

async function mountWorkspace(path = "/reviews/assign-1") {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[path]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/reviews/:assignmentId" element={<ReviewWorkspacePage />} />
            <Route path="/mentor-workspace" element={<MentorRoute />} />
            <Route path="/review-requests/:requestId" element={<SubmittedRequest />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

async function clickButtonContaining(text: string) {
  const btn = [...host.querySelectorAll("button")].find(el => el.textContent?.includes(text));
  expect(btn, `Expected button containing "${text}"`).toBeDefined();
  await act(async () => btn!.click());
}

async function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  mocks.readerMountCount = 0;
  mocks.attachTemplate = null;
  mocks.save.mockResolvedValue({});
  mocks.submit.mockResolvedValue({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
});

describe("Compact Rubric Review Workspace", () => {
  it.each([
    [false, "/reviews/assign-1"],
    [true, "/reviews/assign-1"],
    [false, "/mentor-workspace?view=review&assignmentId=assign-1&returnTo=%2Fmentor-workspace%3Fview%3Dwork%26workStatus%3DWAITING"],
  ] as const)("navigates to the persisted request only after a successful submission (failure=%s, %s)", async (fail, path) => {
    mocks.workspace = makeWorkspace({
      review: { id: "draft", status: "DRAFT", recommendation: "COMMENT_ONLY", overallComment: "Useful feedback for the authors to retain." },
    });
    if (fail) mocks.submit.mockRejectedValueOnce(new Error("Network failure"));
    else mocks.submit.mockResolvedValueOnce({ review: { id: "sent-review" } });
    await mountWorkspace(path);
    const actions = [...host.querySelectorAll<HTMLInputElement>('input[name="mentor-feedback-action"]')];
    expect(actions).toHaveLength(2);
    expect(actions[0]?.checked).toBe(true);
    await clickButtonContaining("reviewWorkspace.feedbackFirst.addIssue");
    const item = host.querySelector(".rw-feedback-item-card")!;
    expect(item.querySelectorAll("textarea")).toHaveLength(1);
    expect(item.querySelectorAll("button[aria-pressed]")).toHaveLength(3);
    expect(item.querySelector("input, .rw-location-chips")).toBeNull();
    await setTextareaValue(item.querySelector("textarea")!, "Explain the sampling method.");
    await clickButtonContaining("reviewWorkspace.feedbackFirst.submitBtn");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const confirm = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("reviewWorkspace.feedbackFirst.confirmSubmit"));
    expect(confirm).toBeDefined();
    await act(async () => confirm!.click());
    expect(mocks.submit).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="submitted-request"]') !== null).toBe(!fail);
    if (!fail) {
      const target = new URL(host.querySelector('[data-testid="submitted-request"]')!.textContent!, "http://localhost");
      expect(target.searchParams.get("reviewId")).toBe("sent-review");
      expect(target.searchParams.get("detailTab")).toBe("feedback");
      if (path.startsWith("/mentor-workspace")) {
        expect(target.searchParams.get("view")).toBe("review-request");
        expect(target.searchParams.get("requestId")).toBe("req-1");
        expect(target.searchParams.get("returnTo")).toContain("workStatus=WAITING");
      }
    }
  });
  it("renders dynamic 4-level matrix rows without preselecting scores and scores without auto-advancing", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "PEER_REVIEW", status: "IN_REVIEW" },
    });
    await mountWorkspace();

    // Dynamic 4-level columns (1,2,3,4 + N/A because methods allows N/A) — NOT hardcoded 5!
    const headers = [...host.querySelectorAll("thead th")].map(th => th.textContent?.trim());
    expect(headers).toEqual(["reviewWorkspace.matrix.criterionCol", "1", "2", "3", "4", "N/A", "reviewWorkspace.matrix.details"]);

    // No criterion detail forms expanded by default, no preselected scores
    expect(host.querySelector(".rw-criterion-detail")).toBeNull();
    expect(host.querySelector('[aria-pressed="true"]')).toBeNull();

    // Click score 4 on Problem & Gap directly on the matrix row
    const problemScore4 = host.querySelector<HTMLButtonElement>('button[aria-label^="Problem & Gap: 4"]')!;
    await act(async () => problemScore4.focus());
    expect(document.body.querySelector('[role="tooltip"]')).not.toBeNull();
    expect(host.querySelector(".rw-matrix-card [role='tooltip'], .rw-matrix-preview-bar")).toBeNull();
    await act(async () => problemScore4.click());
    expect(problemScore4.getAttribute("aria-pressed")).toBe("true");
    // Does NOT auto-advance or forcibly open another criterion's detail panel
    expect(host.querySelector(".rw-criterion-detail")).toBeNull();

    // Click score 3 on Methodology → weighted score = (4*2 + 3*3) / (2+3) = 17/5 = 3.4
    const methodsScore3 = host.querySelector<HTMLButtonElement>('button[aria-label^="Methodology: 3"]')!;
    await act(async () => methodsScore3.click());
    expect(host.querySelector(".rw-score-summary-pill")?.textContent).toContain("3.4");
    expect(mocks.readerMountCount).toBe(1);
  });

  it("opens single criterion detail, creates linked revision via explicit confirmation, and guards duplicates", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "PEER_REVIEW", status: "IN_REVIEW" },
    });
    await mountWorkspace();

    // Score Methods = 2 (low score) -> MUST NOT auto-create revision item
    const methodsScore2 = host.querySelector<HTMLButtonElement>('button[aria-label^="Methodology: 2"]')!;
    await act(async () => methodsScore2.click());
    expect(host.textContent).toContain("reviewWorkspace.matrix.needsCommentShort");

    // Expand Methodology details
    const detailButtons = [...host.querySelectorAll<HTMLButtonElement>(".rw-matrix-expand-btn")];
    await act(async () => detailButtons[1]!.click());
    expect(host.querySelectorAll(".rw-criterion-detail")).toHaveLength(1);

    // Type academic comment & expand optional evidence before entering location
    const commentBox = host.querySelector<HTMLTextAreaElement>(".rw-criterion-detail textarea")!;
    await setTextareaValue(commentBox, "Add ablation study comparing baseline.");
    await clickButtonContaining("reviewWorkspace.addEvidenceCta");
    const evidenceInput = host.querySelector<HTMLInputElement>("#rw-evidence-methods")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(evidenceInput, "Section 4.2, Table 1");
      evidenceInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Still 0 revision items until user explicitly clicks Create revision request & confirms
    const subTabs = () => host.querySelectorAll(".rw-subnav [role='tab']");
    expect(Array.from(subTabs(), tab => tab.textContent).join(" ")).not.toContain("reviewWorkspace.subTab.revisions");

    await clickButtonContaining("reviewWorkspace.matrix.createRevision");
    const composerTextarea = host.querySelector<HTMLTextAreaElement>(".rw-inline-composer textarea")!;
    // Pre-filled from criterion comment
    expect(composerTextarea.value).toBe("Add ablation study comparing baseline.");

    await clickButtonContaining("reviewWorkspace.matrix.confirmAddRevision");
    expect(host.querySelectorAll(".rw-criterion-rev-item")).toHaveLength(1);

    // Duplicate guard: trying to add exact same revision for same criterion is blocked
    await clickButtonContaining("reviewWorkspace.matrix.createRevision");
    await clickButtonContaining("reviewWorkspace.matrix.confirmAddRevision");
    expect(host.textContent).toContain("reviewWorkspace.matrix.revisionDuplicate");
    expect(host.querySelectorAll(".rw-criterion-rev-item")).toHaveLength(1);
  });

  it("jumps directly from Submit Dialog missing-item checklist to the exact missing criterion", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "PEER_REVIEW", status: "IN_REVIEW" },
    });
    await mountWorkspace();

    // Open Submit Dialog while criteria & summary are incomplete
    await clickButtonContaining("reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("reviewWorkspace.readiness.missingCriterion");

    // Click "Go to" on first missing criterion ("Problem & Gap")
    const jumpBtn = dialog.querySelector<HTMLButtonElement>(".rw-readiness-jump-btn")!;
    await act(async () => jumpBtn.click());

    // Dialog closes and Problem & Gap criterion detail panel opens directly
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector("#rw-criterion-detail-problem")).not.toBeNull();
  });

  it("preserves unsaved drafts across Criteria and Summary tabs without remounting PDF reader", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "PEER_REVIEW", status: "IN_REVIEW" },
    });
    await mountWorkspace();
    expect(mocks.readerMountCount).toBe(1);

    // Score Problem = 4
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Problem & Gap: 4"]')!.click());

    // Switch to Summary tab and write overall comment
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    const overall = host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!;
    await setTextareaValue(overall, "Strong contribution overall.");

    // Add a revision from the empty state in Summary.
    expect(host.textContent).toContain("reviewWorkspace.revisions.empty");
    await clickButtonContaining("reviewWorkspace.revisions.addCta");
    const revInput = host.querySelector<HTMLTextAreaElement>('#review-revision-items textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(revInput, "Clarify dataset split");
      revInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Switch back to Criteria and Summary -> everything preserved, PDF reader NEVER remounted
    await clickButtonContaining("reviewWorkspace.subTab.criteria");
    expect(host.querySelector<HTMLButtonElement>('button[aria-label^="Problem & Gap: 4"]')?.getAttribute("aria-pressed")).toBe("true");
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    expect(host.querySelector<HTMLTextAreaElement>("#review-overall-comment")?.value).toBe("Strong contribution overall.");
    expect(host.querySelector<HTMLTextAreaElement>('#review-revision-items textarea')?.value).toBe("Clarify dataset split");
    expect(mocks.readerMountCount).toBe(1);
    // Inline ContentComparison is intentionally removed from Review Mode to prevent 3-PDF duplication
    expect(host.querySelector('[data-testid="content-comparison"]')).toBeNull();
  });

  it("distinguishes criteria scored from ready-to-submit and hides misleading revision counts in comment-only mode", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "MENTOR_GUIDANCE", status: "IN_REVIEW" },
      responses: [{ criterionKey: "problem", performanceLevelId: "p-4", comment: "Good", notApplicable: false }],
    });
    await mountWorkspace();

    // Score remaining criterion so all criteria are scored (2/2), yet Summary/decision is still incomplete
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Methodology: 4"]')!.click());
    expect(host.textContent).toContain("reviewWorkspace.readiness.criteriaDone");
    expect(host.textContent).not.toContain("reviewWorkspace.readiness.readyToSubmit");
    // Duplicate footer progress bar is removed
    expect(host.querySelector(".rw-footer-track")).toBeNull();

    // Add a draft revision item in Summary.
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    await clickButtonContaining("reviewWorkspace.revisions.addCta");
    const revInput = host.querySelector<HTMLTextAreaElement>('#review-revision-items textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(revInput, "Tighten abstract");
      revInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Switch to Summary, pick Comment-only outcome & enter overall comment
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    const commentRadio = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')][0]!;
    await act(async () => commentRadio.click());
    await setTextareaValue(host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!, "Helpful feedback only.");

    // Draft revision notice shown cleanly; switching back to Request changes preserves draft revision!
    expect(host.textContent).toContain("reviewWorkspace.summary.commentOnlyDraftNote");
    await clickButtonContaining("reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain("reviewWorkspace.submitDialog.currentRevisions");
    expect(dialog.textContent).toContain("reviewWorkspace.submitDialog.commentOnlyExcluded");

    // Switching to Request changes keeps the revision list visible and preserves the earlier draft.
    const cancelBtn = [...dialog.querySelectorAll("button")].find(b => b.textContent?.includes("reviewWorkspace.continueEditing"))!;
    await act(async () => cancelBtn.click());
    await act(async () => host.querySelector<HTMLInputElement>('input[value="CHANGES"]')!.click());
    expect(host.querySelector("#review-revision-items")).not.toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>("#review-revision-items textarea")?.value ?? host.querySelector("#review-revision-items")?.textContent).toContain("Tighten abstract");
    await act(async () => host.querySelector<HTMLInputElement>('input[value="COMMENT"]')!.click());
    expect(host.querySelector<HTMLTextAreaElement>("#review-revision-items textarea")?.value).toBe("Tighten abstract");
  });

  it.each(["rubric", "feedback"])("requests resubmission with only an overall comment in %s mode while keeping add-issue available", async workspaceMode => {
    mocks.workspace = makeWorkspace({ responses: [] });
    await mountWorkspace("/mentor-workspace?view=review&assignmentId=assign-1");
    const feedbackMode = workspaceMode === "feedback";
    if (feedbackMode) {
      const actions = host.querySelectorAll<HTMLInputElement>('input[name="mentor-feedback-action"]');
      await act(async () => actions[1]!.click());
      expect(host.textContent).toContain("reviewWorkspace.feedbackFirst.addIssue");
      expect(host.textContent).toContain("reviewWorkspace.feedbackFirst.issuesTitle");
    } else {
      await clickButtonContaining("reviewWorkspace.modeTab.rubric");
      await clickButtonContaining("reviewWorkspace.subTab.summary");
      await act(async () => host.querySelector<HTMLInputElement>('input[value="CHANGES"]')!.click());
      expect(host.querySelector("#review-revision-items")).not.toBeNull();
    }

    const overallComment = "Please explain how the sample was selected.";
    await setTextareaValue(host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!, overallComment);
    await clickButtonContaining(feedbackMode ? "reviewWorkspace.feedbackFirst.submitBtn" : "reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    const confirmLabel = feedbackMode ? "reviewWorkspace.feedbackFirst.confirmSubmit" : "reviewWorkspace.confirmSubmit";
    const confirm = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes(confirmLabel))!;
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
      expectedRevisionId: "rev-1",
      expectedRoundNumber: 1,
      overallComment,
      overallAssessment: "MINOR_REVISION",
      feedbackOnly: true,
      mentorAction: "RESUBMIT",
      requiredRevisions: [],
    }));
  });

  it("keeps the academic criteria active when the requester required a formal assessment", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "MENTOR_GUIDANCE", status: "ACCEPTED", formalReviewRequired: true },
    });
    await mountWorkspace();
    expect(host.querySelector(".rw-subnav")?.textContent).toContain("reviewWorkspace.subTab.criteria");
    expect([...host.querySelectorAll(".rw-segmented button")].some(button =>
      button.textContent?.includes("reviewWorkspace.modeTab.feedback"),
    )).toBe(false);
  });

  it("offers both modes for an excerpt and sends a partial rubric together with manuscript feedback", async () => {
    const withTemplate = makeWorkspace({
      artifactRevision: { id: "rev-1", revisionNumber: 1, contentType: "PDF", reviewScope: { mode: "EXCERPT", pages: [2] } },
    });
    mocks.workspace = { ...withTemplate, templateVersion: undefined, criteria: [], responses: [],
      templateSelection: { canChangeTemplate: true },
    };
    mocks.attachTemplate = () => { mocks.workspace = withTemplate; };
    await mountWorkspace();
    expect(host.querySelector('.rw-segmented [role="tab"][aria-selected="true"]')?.textContent).toContain("reviewWorkspace.modeTab.feedback");
    await setTextareaValue(host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!, "Explain the sampling in the excerpt.");
    await clickButtonContaining("reviewWorkspace.modeTab.rubric");
    await clickButtonContaining("Apply test rubric");
    await mountWorkspace();
    expect(host.textContent).toContain("reviewWorkspace.scopedRubric.hint");
    expect(host.querySelector(".rw-score-summary-pill")).toBeNull();
    await clickButtonContaining("Problem & Gap");
    const scope = host.querySelector<HTMLSelectElement>('select:has(option[value="OUTSIDE_SCOPE"])')!;
    await act(async () => {
      scope.value = "OUTSIDE_SCOPE";
      scope.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Methodology: 4"]')!.click());
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    expect(host.querySelector('input[value="APPROVE"]')).toBeNull();
    await act(async () => host.querySelector<HTMLInputElement>('input[value="COMPLETE"]')!.click());
    await clickButtonContaining("reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("reviewWorkspace.combinedFeedback.included");
    const confirm = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("reviewWorkspace.confirmSubmit"))!;
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
      overallComment: "Explain the sampling in the excerpt.",
      overallAssessment: "COMPLETE",
      responses: [
        expect.objectContaining({ criterionKey: "problem", scopeStatus: "OUTSIDE_SCOPE", performanceLevelId: undefined }),
        expect.objectContaining({ criterionKey: "methods", performanceLevelId: "m-4" }),
      ],
    }));
  });

  it("keeps feedback and rubric drafts separate across tabs and reload, and submits only manuscript feedback", async () => {
    const actor = useAuthStore.getState().user;
    useAuthStore.setState({ user: { id: "draft-mentor" } as User });
    try {
      mocks.workspace = makeWorkspace({ responses: [] });
      await mountWorkspace();
      await clickButtonContaining("reviewWorkspace.modeTab.rubric");
      await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Problem & Gap: 1"]')!.click());
      await clickButtonContaining("reviewWorkspace.subTab.summary");
      const comment = () => host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!;
      await setTextareaValue(comment(), "Rubric summary draft");
      await clickButtonContaining("reviewWorkspace.revisions.addCta");
      await setTextareaValue(host.querySelector<HTMLTextAreaElement>("#review-revision-items textarea")!, "Rubric revision draft");

      await clickButtonContaining("reviewWorkspace.modeTab.feedback");
      expect(comment().value).toBe("");
      expect(host.textContent).not.toContain("Rubric revision draft");
      await setTextareaValue(comment(), "Manuscript feedback draft");
      await clickButtonContaining("reviewWorkspace.modeTab.rubric");
      expect(comment().value).toBe("Rubric summary draft");
      expect(host.querySelector<HTMLTextAreaElement>("#review-revision-items textarea")?.value).toBe("Rubric revision draft");

      await act(async () => root.unmount());
      root = createRoot(host);
      await mountWorkspace();
      await clickButtonContaining("reviewWorkspace.modeTab.rubric");
      await clickButtonContaining("reviewWorkspace.subTab.summary");
      expect(comment().value).toBe("Rubric summary draft");
      await clickButtonContaining("reviewWorkspace.modeTab.feedback");
      expect(comment().value).toBe("Manuscript feedback draft");
      expect(host.textContent).not.toContain("Rubric revision draft");

      await clickButtonContaining("reviewWorkspace.feedbackFirst.submitBtn");
      const dialog = document.body.querySelector('[role="dialog"]')!;
      const confirm = [...dialog.querySelectorAll("button")].find(b => b.textContent?.includes("reviewWorkspace.feedbackFirst.confirmSubmit"))!;
      await act(async () => confirm.click());
      expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
        overallComment: "Manuscript feedback draft",
        feedbackOnly: true,
        commentOnly: true,
        responses: [],
        requiredRevisions: [],
      }));
      expect(mocks.submit.mock.calls[0]![0].integrityChecks).toBeUndefined();
    } finally {
      await act(async () => useAuthStore.setState({ user: actor }));
    }
  });

  it("reopens a saved mentor resubmission with a required comment and optional revision editor", async () => {
    mocks.workspace = makeWorkspace({
      review: { status: "DRAFT", overallAssessment: "MAJOR_REVISION" },
      responses: [{ criterionKey: "problem", performanceLevelId: "p-4", comment: "", notApplicable: false }],
    });
    await mountWorkspace();
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    expect(host.querySelector("#review-revision-items")).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('#review-decision-section input[value="CHANGES"]')?.checked).toBe(true);

    await clickButtonContaining("reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("reviewWorkspace.readiness.missingOverallComment");
    const confirm = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("reviewWorkspace.confirmSubmit"))!;
    expect(confirm.disabled).toBe(true);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("does not force STRUCTURED_REVIEW onto a numeric rubric matrix", async () => {
    mocks.workspace = makeWorkspace({
      request: { id: "req-1", origin: "PEER_REVIEW", status: "IN_REVIEW" },
      templateVersion: { versionNumber: 1, reviewMode: "STRUCTURED_REVIEW", guidelines: [] },
      criteria: [
        { key: "clarity", title: "Writing Clarity", description: "Check prose", order: 1, required: true, allowNotApplicable: false, levels: [] },
      ],
    });
    await mountWorkspace();
    expect(host.querySelector(".rw-matrix-table")).toBeNull();
    expect(host.querySelector(".rw-compact-list")).not.toBeNull();
  });

  it("computes backend-aligned readiness rules for low scores, integrity checks, and STRONG approval", () => {
    const result = computeRubricReadiness({
      criteria: [
        { key: "m", title: "Methods", required: true, allowNotApplicable: false, levels: [{ id: "m2", score: 2 }, { id: "m4", score: 4 }] },
      ],
      responses: { m: { comment: "", evidence: "", performanceLevelId: "m2", notApplicable: false } },
      reviewMode: "RUBRIC_ASSESSMENT",
      commentOnly: false,
      overallAssessment: "STRONG",
      overallComment: "Looks good",
      requiredRevisions: [{ priority: "MINOR", description: "Fix typo" }],
      integrityChecks: {},
      guidelines: ["Evidence-based peer review"],
      origin: "MENTOR_GUIDANCE",
      previousRevisionItems: [],
    });

    expect(result.isReadyToSubmit).toBe(false);
    expect(result.issues.map(i => i.category)).toEqual(
      expect.arrayContaining(["low_score_comment", "integrity", "revisions"]),
    );
  });

  it("accepts linked feedback for a low excerpt score and requires earlier changes to be resolved before completion", () => {
    const input: Parameters<typeof computeRubricReadiness>[0] = {
      criteria: [
        { key: "methods", title: "Methods", required: true, allowNotApplicable: false, levels: [{ id: "m-1", score: 1 }, { id: "m-4", score: 4 }] },
      ],
      responses: { methods: { comment: "", evidence: "", performanceLevelId: "m-1", notApplicable: false } },
      reviewMode: "RUBRIC_ASSESSMENT",
      commentOnly: false,
      overallAssessment: "COMPLETE",
      overallComment: "The excerpt needs a clearer description of the procedure.",
      requiredRevisions: [{ priority: "SUGGESTION", criterionKey: "methods", description: "Include the sampling procedure." }],
      integrityChecks: {},
      guidelines: [],
      origin: "MENTOR_GUIDANCE",
      isExcerptScope: true,
      previousRevisionItems: [{ priority: "MAJOR", status: "REOPENED" }],
    };
    expect(computeRubricReadiness(input).issues.map(issue => issue.id)).toEqual(["previous-unresolved-completion"]);
    expect(computeRubricReadiness({
      ...input,
      previousRevisionItems: [{ priority: "MAJOR", status: "ACCEPTED" }],
    }).isReadyToSubmit).toBe(true);
  });

  it("hides the rubric tab when no template is attached and template selection is unavailable", async () => {
    mocks.workspace = makeWorkspace({
      templateVersion: undefined,
      criteria: [],
      templateSelection: {
        canChangeTemplate: false,
        mandatoryProjectTemplate: false,
        hasDraftResponses: false,
        draftResponseCount: 0,
        submittedRoundCount: 0,
      },
    });
    await mountWorkspace();
    const tabs = [...host.querySelectorAll(".rw-segmented button")].map(button => button.textContent ?? "");
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toContain("reviewWorkspace.modeTab.feedback");
    expect(tabs.join(" ")).not.toContain("reviewTemplates.mode.GUIDED_FEEDBACK");
  });

  it("labels the template-selection tab as rubric assessment instead of guided feedback when no template is attached", async () => {
    mocks.workspace = makeWorkspace({
      templateVersion: undefined,
      criteria: [],
      templateSelection: {
        canChangeTemplate: true,
        mandatoryProjectTemplate: false,
        hasDraftResponses: false,
        draftResponseCount: 0,
        submittedRoundCount: 0,
      },
    });
    await mountWorkspace();
    const tabs = [...host.querySelectorAll(".rw-segmented button")].map(button => button.textContent ?? "");
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toContain("reviewWorkspace.modeTab.feedback");
    expect(tabs[1]).toContain("reviewWorkspace.modeTab.rubric");
    expect(tabs[1]).not.toContain("reviewTemplates.mode.GUIDED_FEEDBACK");
  });

  it("preserves scored rubric responses when requesting resubmission in rubric mode", async () => {
    mocks.workspace = makeWorkspace({ responses: [] });
    await mountWorkspace("/mentor-workspace?view=review&assignmentId=assign-1");
    await clickButtonContaining("reviewWorkspace.modeTab.rubric");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label^="Problem & Gap: 4"]')!.click());
    await clickButtonContaining("reviewWorkspace.subTab.summary");
    await act(async () => host.querySelector<HTMLInputElement>('input[value="CHANGES"]')!.click());
    await setTextareaValue(host.querySelector<HTMLTextAreaElement>("#review-overall-comment")!, "Good framing, please refine section 3.");
    await clickButtonContaining("reviewWorkspace.submitReview");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    const confirm = [...dialog.querySelectorAll("button")].find(button => button.textContent?.includes("reviewWorkspace.confirmSubmit"))!;
    await act(async () => confirm.click());
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
      mentorAction: "RESUBMIT",
      overallComment: "Good framing, please refine section 3.",
      responses: expect.arrayContaining([
        expect.objectContaining({ criterionKey: "problem", performanceLevelId: "p-4" }),
      ]),
    }));
  });

  it("auto-switches to RESUBMIT and disables CONTINUE when a Major revision item is added in feedback mode", async () => {
    mocks.workspace = makeWorkspace({ responses: [] });
    await mountWorkspace("/mentor-workspace?view=review&assignmentId=assign-1");

    const actions = () => host.querySelectorAll<HTMLInputElement>('input[name="mentor-feedback-action"]');
    expect(actions()[0]!.checked).toBe(true);
    expect(actions()[0]!.disabled).toBe(false);

    await clickButtonContaining("reviewWorkspace.feedbackFirst.addIssue");
    const majorBtn = [...host.querySelectorAll<HTMLButtonElement>("button.rw-severity-btn")].find(b =>
      b.textContent?.includes("reviewWorkspace.feedbackFirst.severity.MAJOR"),
    )!;
    await act(async () => majorBtn.click());

    expect(actions()[1]!.checked).toBe(true);
    expect(actions()[0]!.disabled).toBe(true);
    expect(host.textContent).toContain("reviewWorkspace.feedbackFirst.majorRequiresResubmit");

    // Lowering back to Minor re-enables CONTINUE
    const minorBtn = [...host.querySelectorAll<HTMLButtonElement>("button.rw-severity-btn")].find(b =>
      b.textContent?.includes("reviewWorkspace.feedbackFirst.severity.MINOR"),
    )!;
    await act(async () => minorBtn.click());
    expect(actions()[0]!.disabled).toBe(false);
  });
});
