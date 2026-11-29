// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AcademicSupportSearch,
  AvailableMentor,
  LecturerMatchEvidence,
  ResearchNeedsAnalysisResult,
  ValidatedMentorAiExplanation,
} from "@trend/shared-types";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({
  researchNeeds: vi.fn(),
  analyzeResearchNeeds: vi.fn(),
  saveResearchNeeds: vi.fn(),
  mentorEvidence: vi.fn(),
  explainMentor: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ language: "vi", t: (k: string) => k }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (s: { user: { id: string } }) => unknown) => selector({ user: { id: "user-1" } }),
}));

vi.mock("../api/academic-support.api", () => ({
  academicSupportApi: {
    researchNeeds: mocks.researchNeeds,
    analyzeResearchNeeds: mocks.analyzeResearchNeeds,
    saveResearchNeeds: mocks.saveResearchNeeds,
    mentorEvidence: mocks.mentorEvidence,
    explainMentor: mocks.explainMentor,
  },
}));

import { ResearchNeedsPanel } from "../components/research-needs-panel";
import { MentorMatchEvidenceDialog } from "../components/mentor-match-evidence-dialog";
import { buildMentorAssessment } from "../components/mentor-assessment-model";
import { MentorCandidateCard } from "../components/mentor-candidate-card";
import { MentorDiscoveryToolbar } from "../components/mentor-discovery-toolbar";
import { MentorComparisonDialog } from "../components/mentor-comparison-dialog";
import { MentorComparisonBar } from "../components/mentor-comparison-bar";

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 25));
  });
}

function buildRichMentor(id = "mentor-1", name = "TS. Synthetic Lecturer A (Demo)"): AvailableMentor {
  return {
    _id: id,
    fullName: name,
    institutionName: "LumiGap Tech (Demo)",
    positionTitle: "Associate Professor",
    verifiedLecturer: true,
    acceptingMentorships: true,
    sameInstitution: false,
    remainingSlots: 3,
    maxActiveProjects: 4,
    activeProjectCount: 1,
    expertiseAreas: ["Natural Language Processing"],
    researchInterests: ["Information Retrieval"],
    supportTypes: ["RESEARCH_METHODOLOGY", "EXPERIMENT_DESIGN"],
    matchedTerms: ["Natural Language Processing"],
    representativePublications: [
      {
        title: "Grounded Retrieval-Augmented LLMs for Scientific Synthesis",
        year: 2025,
        venue: "ACL Findings",
        href: "https://doi.org/10.9999/demo.a1",
        relatedNeedIds: ["need-llm"],
        evidenceScope: "ABSTRACT",
        attributionStatus: "LINKED_IDENTITY",
      },
    ],
    recommendation: {
      projectId: "proj-test",
      lecturerId: id,
      recommendationVersion: "mentor-rec-v2.0",
      rankingConfigVersion: "mentor-hybrid-v1.0-experimental",
      retrievalMode: "HYBRID_TAXONOMY_LEXICAL",
      tier: "RECOMMENDED",
      abstained: false,
      eligibility: {
        canInvite: true,
        currentAvailability: "ACCEPTING",
        remainingSlots: 3,
        maxActiveProjects: 4,
        activeProjectCount: 1,
      },
      primaryHeadline: "Nên ưu tiên tìm hiểu nếu nhóm cần hỗ trợ về NLP & LLM.",
      summary: "Nên ưu tiên tìm hiểu giảng viên này cho phần NLP và Truy xuất thông tin.",
      needs: [
        {
          needId: "need-llm",
          needTitle: "Phân tích tài liệu khoa học bằng LLM",
          category: "DOMAIN_EXPERTISE",
          priority: "ESSENTIAL",
          relationship: "RELATED_EVIDENCE",
          evidenceIds: ["ev-pub-p-1", "ev-support-1"],
          explanation: "Có công trình liên quan đối chiếu từ abstract.",
          evidenceLabel: "Công trình liên quan",
        },
        {
          needId: "need-gap",
          needTitle: "Phương pháp xác định Research Gap",
          category: "RESEARCH_METHOD",
          priority: "ESSENTIAL",
          relationship: "NEEDS_DISCUSSION",
          evidenceIds: [],
          explanation: "Chưa thấy căn cứ trực tiếp trong dữ liệu hiện có.",
          evidenceLabel: "Cần trao đổi thêm",
        },
      ],
      suggestedDiscussionTopics: ["Thầy/cô có thể góp ý về phương pháp xác định Research Gap không?"],
      uncertainties: [{ code: "PROJECT_METHODOLOGY_UNSPECIFIED", message: "Nhóm chưa xác định phương pháp nghiên cứu." }],
      evidenceCoverage: {
        availableSignals: ["Chuyên môn nghiên cứu khai báo", "Công trình liên kết qua định danh học thuật"],
        missingSignals: [],
        completenessLevel: "RICH",
      },
      generatedAt: "2026-11-27T00:00:00.000Z",
    },
  };
}

function buildRichEvidence(mentor: AvailableMentor): LecturerMatchEvidence {
  return {
    method: "HYBRID_EVIDENCE_V2",
    profileVisible: true,
    verifiedLecturer: true,
    topics: [{ term: "NLP", source: "PROFILE_DECLARATION" }],
    methodologies: ["Systematic Review"],
    mentoringNeeds: ["Thiết kế thực nghiệm"],
    publications: [
      {
        paperId: "p-1",
        title: "Grounded Retrieval-Augmented LLMs for Scientific Synthesis",
        year: 2025,
        authors: ["TS. Synthetic Lecturer A"],
        venue: "ACL Findings",
        source: "openalex",
        href: "https://doi.org/10.9999/demo.a1",
        matchedTerms: ["LLM", "Information Retrieval"],
        relatedNeedIds: ["need-llm"],
        evidenceScope: "ABSTRACT",
        evidenceExcerpt: "Information Retrieval and Large Language Models improve evidence synthesis.",
        explanation: "Đối chiếu dựa trên tóm tắt (abstract) của công trình.",
        attribution: "LINKED_IDENTITY",
      },
    ],
    identities: [{ provider: "ORCID", href: "https://orcid.org/0000-0002-1825-0097", verified: true }],
    evidenceItems: [
      {
        id: "ev-pub-p-1",
        source: "PUBLICATION_ABSTRACT",
        label: "Grounded Retrieval-Augmented LLMs for Scientific Synthesis",
        detail: "ACL Findings (2025)",
        relatedNeedIds: ["need-llm"],
        scope: "ABSTRACT",
        attribution: "LINKED_IDENTITY",
        href: "https://doi.org/10.9999/demo.a1",
      },
      {
        id: "ev-support-1",
        source: "MENTORING_PREFERENCE",
        label: "Thiết kế thực nghiệm",
        detail: "Phạm vi hỗ trợ khai báo",
        relatedNeedIds: ["need-llm"],
      },
    ],
    missing: [],
    requestedTopics: ["NLP"],
    requestedMethodologies: [],
    canGenerateAiExplanation: true,
    recommendation: mentor.recommendation,
  };
}

function buildAiPreparationPlan(
  source: "AI_VALIDATED" | "DETERMINISTIC_TEMPLATE" = "AI_VALIDATED",
  fallbackReason?: string,
): ValidatedMentorAiExplanation {
  return {
    summary: "Tập trung trao đổi về cách đánh giá bài toán LLM dựa trên công trình ACL Findings và xác nhận thêm phần Research Gap.",
    needNotes: [
      {
        needId: "need-llm",
        note: "Có thể đề nghị phản hồi quy trình phân tích tài liệu dựa trên hướng NLP trong bài báo ACL Findings.",
        evidenceIds: ["ev-pub-p-1"],
      },
    ],
    discussionQuestions: [
      "Thầy/cô có thể nhận xét khung đánh giá tài liệu bằng LLM ở giai đoạn đầu không?",
      "Với phần xác định Research Gap chưa có căn cứ trực tiếp, nhóm nên chuẩn bị bảng tổng hợp nào để trao đổi?",
    ],
    uncertainties: ["Nhóm chưa xác định phương pháp nghiên cứu."],
    collaborationApproach: {
      text: "Nên mở đầu bằng việc trình bày mục tiêu phân tích tài liệu LLM và hỏi rõ phạm vi có thể hỗ trợ ở phần Research Gap.",
      needIds: ["need-llm", "need-gap"],
      evidenceIds: ["ev-pub-p-1"],
    },
    proposedSupportRequests: [
      {
        needId: "need-llm",
        requestedSupport: "Đề nghị góp ý khung đánh giá tổng hợp tài liệu bằng LLM cho bộ bài báo của nhóm.",
        evidenceIds: ["ev-pub-p-1"],
        requiresConfirmation: true,
      },
    ],
    preparationItems: [
      {
        artifact: "Tóm tắt đề tài 1 trang kèm câu hỏi nghiên cứu",
        purpose: "Giúp giảng viên đánh giá nhanh mức độ phù hợp với hướng nghiên cứu hiện tại.",
        relatedNeedIds: ["need-llm"],
      },
      {
        artifact: "Danh sách 5-8 bài báo gốc và tiêu chí đánh giá sơ bộ",
        purpose: "Làm căn cứ trao đổi cụ thể cho nhu cầu phân tích tài liệu bằng LLM.",
        relatedNeedIds: ["need-llm"],
      },
    ],
    criticalQuestions: [
      {
        question: "Thầy/cô có thể hỗ trợ phần xác định Research Gap hay chỉ nên tập trung vào phân tích tài liệu LLM?",
        reason: "Cần làm rõ nhu cầu chưa có căn cứ trực tiếp trước khi gửi lời mời chính thức.",
        relatedNeedIds: ["need-gap"],
        relatedUncertaintyCodes: ["PROJECT_METHODOLOGY_UNSPECIFIED"],
      },
    ],
    invitationBrief: {
      text: "Kính gửi thầy/cô, nhóm đang nghiên cứu bài toán phân tích tài liệu khoa học bằng LLM và mong được trao đổi về khả năng góp ý phương pháp đánh giá cũng như xác định Research Gap. Nhóm đã chuẩn bị bản tóm tắt 1 trang để trao đổi trước nếu thầy/cô thuận tiện.",
      requiresUserReview: true,
    },
    validated: true,
    source,
    promptVersion: "mentor-prep-v2.0",
    fallbackReason,
    contextHash: "ctx-hash-1",
    generatedAt: "2026-11-28T00:02:00.000Z",
  };
}

describe("Mentor Decision Workspace UI", () => {
  let container: HTMLDivElement;
  let root: Root;
  let qc: QueryClient;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders shared AI unconfirmed status ONCE at section level when all needs are AI-suggested and lets team confirm & save", async () => {
    const initial: ResearchNeedsAnalysisResult = {
      projectId: "proj-test",
      analysisVersion: "mentor-needs-v1.0",
      mode: "DETERMINISTIC_FALLBACK",
      aiPolicyAllowed: true,
      analyzedAt: "2026-11-27T00:00:00.000Z",
      selectedChallenges: [],
      needs: [
        {
          id: "need-llm",
          title: "Xử lý ngôn ngữ tự nhiên & LLM cho tổng hợp tài liệu khoa học",
          description: "Phân tích văn bản khoa học bằng LLM",
          category: "DOMAIN_EXPERTISE",
          priority: "ESSENTIAL",
          taxonomyNodeIds: [],
          relatedTerms: ["LLM", "NLP"],
          rationale: "Đề xuất từ từ khóa đề tài.",
          source: "AI_SUGGESTED",
          status: "SUGGESTED",
        },
        {
          id: "need-gap",
          title: "Phương pháp xác định Research Gap theo chuẩn PRISMA",
          description: "Tổng hợp bằng chứng có hệ thống",
          category: "RESEARCH_METHOD",
          priority: "IMPORTANT",
          taxonomyNodeIds: [],
          relatedTerms: ["PRISMA", "Research Gap"],
          rationale: "Đề xuất từ giai đoạn khám phá.",
          source: "AI_SUGGESTED",
          status: "SUGGESTED",
        },
      ],
      contextSummary: {
        hasTitle: true,
        hasDescription: true,
        hasClassification: false,
        hasKeywords: true,
        hasResearchPlan: false,
        hasMethodology: false,
        hasDeclaredMentoringNeeds: false,
        stage: "DISCOVERY",
        completeness: "MINIMAL",
      },
      missingContextHints: [],
    };
    mocks.researchNeeds.mockResolvedValue(initial);
    mocks.saveResearchNeeds.mockResolvedValue({
      projectId: "proj-test",
      version: 2,
      needs: initial.needs,
      selectedChallenges: [],
      updatedAt: "2026-11-27T00:01:00.000Z",
    });

    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ResearchNeedsPanel
              projectId="proj-test"
              canManage
              isSeeking={false}
              discoveryMode="CLOSED"
              onOpenSettings={vi.fn()}
            />
          </TooltipProvider>
        </QueryClientProvider>,
      );
    });
    await flush();

    // Full need titles readable with zero truncation and no duplicate settings button
    expect(container.textContent).toContain("Xử lý ngôn ngữ tự nhiên & LLM cho tổng hợp tài liệu khoa học");
    expect(container.textContent).toContain("Phương pháp xác định Research Gap theo chuẩn PRISMA");
    expect(container.querySelector(".truncate")).toBeNull();
    expect(container.textContent).not.toContain("Cài đặt tìm cố vấn");

    // Shared status shown ONCE at section level, NOT repeated on every row
    const sharedMatches = (container.textContent ?? "").match(/Gợi ý từ AI \(chưa xác nhận\)/g) ?? [];
    expect(sharedMatches.length).toBe(1);

    const openBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Xác nhận nhu cầu"));
    expect(openBtn).toBeTruthy();
    await act(async () => {
      openBtn?.click();
    });
    await flush();

    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find(b => b.textContent?.trim() === "Xác nhận");
    expect(confirmBtn).toBeTruthy();
    await act(async () => {
      confirmBtn?.click();
    });
    await flush();

    const saveBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Lưu nhu cầu & cập nhật đề xuất"),
    );
    expect(saveBtn).toBeTruthy();
    await act(async () => {
      saveBtn?.click();
    });
    await flush();

    expect(mocks.saveResearchNeeds).toHaveBeenCalledTimes(1);
    expect(mocks.saveResearchNeeds.mock.calls[0]?.[1]?.needs?.[0]?.status).toBe("CONFIRMED");
  });

  it("preserves distinct per-need origin labels in ResearchNeedsPanel when statuses differ", async () => {
    mocks.researchNeeds.mockResolvedValue({
      projectId: "proj-test",
      analysisVersion: "mentor-needs-v1.0",
      mode: "DETERMINISTIC_FALLBACK",
      aiPolicyAllowed: true,
      analyzedAt: "2026-11-27T00:00:00.000Z",
      selectedChallenges: [],
      needs: [
        {
          id: "n-1",
          title: "Thiết kế thực nghiệm kiểm chứng mô hình",
          description: "desc",
          category: "EVALUATION",
          priority: "ESSENTIAL",
          taxonomyNodeIds: [],
          relatedTerms: [],
          rationale: "rationale",
          source: "GROUP_DECLARED",
          status: "CONFIRMED",
        },
        {
          id: "n-2",
          title: "Tổng quan tài liệu có hệ thống",
          description: "desc",
          category: "RESEARCH_METHOD",
          priority: "IMPORTANT",
          taxonomyNodeIds: [],
          relatedTerms: [],
          rationale: "rationale",
          source: "AI_SUGGESTED",
          status: "SUGGESTED",
        },
      ],
      contextSummary: {
        hasTitle: true,
        hasDescription: true,
        hasClassification: true,
        hasKeywords: true,
        hasResearchPlan: false,
        hasMethodology: false,
        hasDeclaredMentoringNeeds: true,
        stage: "ACTIVE",
        completeness: "SUFFICIENT",
      },
      missingContextHints: [],
    } satisfies ResearchNeedsAnalysisResult);

    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ResearchNeedsPanel projectId="proj-test" canManage isSeeking discoveryMode="SEEKING_MENTOR" />
          </TooltipProvider>
        </QueryClientProvider>,
      );
    });
    await flush();

    expect(container.textContent).toContain("Nhóm đã xác nhận");
    expect(container.textContent).toContain("Gợi ý từ AI (chưa xác nhận)");
  });

  it("renders MentorDiscoveryToolbar with primary search, availability toggle, consolidated 6 secondary filters, and active chips", async () => {
    const onChangeFilter = vi.fn();
    const onClearFilters = vi.fn();
    const onToggleAdvanced = vi.fn();
    const filters: AcademicSupportSearch = {
      q: "NLP",
      availability: "accepting",
      area: "Machine Learning",
      specialization: "BioNLP",
      technology: "PyTorch",
      interest: "Medical AI",
      institution: "FPT",
      position: "Lecturer",
    };

    act(() => {
      root.render(
        <MentorDiscoveryToolbar
          projectId="proj-test"
          filters={filters}
          showAdvanced
          onToggleAdvanced={onToggleAdvanced}
          onChangeFilter={onChangeFilter}
          onClearFilters={onClearFilters}
          projectAreas={["Machine Learning"]}
          otherAreas={["Software Engineering"]}
          knownFacets={{ interests: ["Medical AI"], institutions: ["FPT"], positions: ["Lecturer"] }}
        />,
      );
    });
    await flush();

    // Primary search + availability toggle + Filters badge showing 6 secondary filters
    expect(container.textContent).toContain("Đang nhận nhóm");
    expect(container.textContent).toContain("Bộ lọc");
    expect(container.textContent).toContain("6");
    // All 6 server-side filter inputs exist in the secondary panel
    expect(container.querySelector('select[aria-label="Research Area"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="Research Interest"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="Institution"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="Current Position"]')).toBeTruthy();
    expect(container.textContent).toContain("BioNLP");
    expect(container.textContent).toContain("PyTorch");

    // Clicking an active chip removes that filter
    const removeAreaChip = container.querySelector('button[aria-label="Remove filter: Machine Learning"]') as HTMLButtonElement | null;
    expect(removeAreaChip).toBeTruthy();
    act(() => removeAreaChip?.click());
    expect(onChangeFilter).toHaveBeenCalledWith("area", "");

    // Clicking Clear filters triggers reset
    const clearBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Clear filters"));
    expect(clearBtn).toBeTruthy();
    act(() => clearBtn?.click());
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("renders MentorCandidateCard with direct need alignment, concise non-duplicated sparse note, comparison toggle, and disabled capacity/unauthorized CTAs", async () => {
    const onToggleCompare = vi.fn();
    const sparseMentor: AvailableMentor = {
      _id: "mentor-sparse",
      fullName: "PGS.TS. Nguyễn Hoàng Minh Bảo Ngọc Trường Sơn",
      institutionName: "Đại học FPT",
      positionTitle: "Giảng viên",
      verifiedLecturer: true,
      acceptingMentorships: true,
      sameInstitution: false,
      capacityReached: true,
      activeProjectCount: 3,
      maxActiveProjects: 3,
      remainingSlots: 0,
      expertiseAreas: ["Software Engineering"],
      researchInterests: [],
      matchedTerms: ["Software Engineering"],
      supportTypes: ["EXPERIMENT_DESIGN"],
      recommendation: {
        projectId: "proj-test",
        lecturerId: "mentor-sparse",
        recommendationVersion: "v2",
        rankingConfigVersion: "cfg",
        retrievalMode: "HYBRID_TAXONOMY_LEXICAL",
        tier: "EXPLORE",
        abstained: false,
        eligibility: {
          canInvite: false,
          currentAvailability: "CAPACITY_REACHED",
          activeProjectCount: 3,
          maxActiveProjects: 3,
          remainingSlots: 0,
        },
        primaryHeadline: "Có chuyên môn khai báo liên quan.",
        summary: "Có chuyên môn khai báo nhưng đã đủ chỉ tiêu.",
        needs: [
          {
            needId: "need-1",
            needTitle: "Thiết kế quy trình kiểm thử độ bền vững mô hình học sâu trên dữ liệu y sinh thiếu nhãn",
            category: "EVALUATION",
            priority: "ESSENTIAL",
            relationship: "DECLARED_SUPPORT",
            evidenceIds: [],
            explanation: "Khai báo hỗ trợ thiết kế thực nghiệm.",
            evidenceLabel: "Phạm vi hỗ trợ khai báo",
          },
        ],
        suggestedDiscussionTopics: [],
        uncertainties: [
          {
            code: "NO_LINKED_PUBLICATIONS",
            message: "Chưa có hồ sơ công bố được liên kết trong dữ liệu hiện có.",
          },
        ],
        evidenceCoverage: {
          availableSignals: ["Chuyên môn nghiên cứu khai báo"],
          missingSignals: ["Chưa có hồ sơ công bố đồng bộ để đối chiếu"],
          completenessLevel: "PARTIAL",
        },
        generatedAt: "2026-11-28T00:00:00Z",
      },
    };

    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <MentorCandidateCard
              mentor={sparseMentor}
              canInvite
              disabled={false}
              editingPreferences={false}
              isFetching={false}
              isAlreadySuggested={false}
              isCompared={false}
              compareDisabled={false}
              onToggleCompare={onToggleCompare}
              onViewEvidence={vi.fn()}
              onInviteOrSuggest={vi.fn()}
              onOpenExistingRequest={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();

    // Long name and full need title preserved without truncation or accordions
    expect(container.textContent).toContain("PGS.TS. Nguyễn Hoàng Minh Bảo Ngọc Trường Sơn");
    expect(container.textContent).toContain(
      "Thiết kế quy trình kiểm thử độ bền vững mô hình học sâu trên dữ liệu y sinh thiếu nhãn",
    );
    expect(container.textContent).toContain("Có phạm vi hỗ trợ khai báo");
    // Concise non-duplicated self-declared & no-linked-publications evidence bar (no raw enum EXPERIMENT_DESIGN)
    expect(container.textContent).toContain("Hồ sơ tự khai");
    expect(container.textContent).toContain("Thiết kế thực nghiệm");
    expect(container.textContent).toContain("Chưa có công trình nghiên cứu liên kết");
    expect(container.textContent).not.toContain("EXPERIMENT_DESIGN");
    expect(container.querySelector("details")).toBeNull();
    // No fit percentages or redundant tier badge
    expect(container.textContent).not.toMatch(/\b\d{1,3}%\b/);

    // Comparison toggle works
    const compareBtn = container.querySelector<HTMLButtonElement>('button[aria-pressed="false"]');
    expect(compareBtn).toBeTruthy();
    act(() => compareBtn?.click());
    expect(onToggleCompare).toHaveBeenCalledWith(sparseMentor);
    expect(compareBtn?.textContent).toContain("Chọn so sánh");
    expect(container.querySelectorAll(`a[href="/academics/${sparseMentor._id}"]`)).toHaveLength(1);

    // Capacity-reached invite CTA is disabled
    const capBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Đã đủ chỉ tiêu"));
    expect(capBtn).toBeTruthy();
    expect(capBtn?.disabled).toBe(true);
  });

  it("renders practical non-AI assessment, six-section AI assistance, candidate-switch clearing, and explicit draft handoff", async () => {
    const mentorA = buildRichMentor("mentor-a", "TS. Synthetic Lecturer A (Demo)");
    const mentorB = buildRichMentor("mentor-b", "TS. Synthetic Lecturer B (Demo)");
    const onInvite = vi.fn();
    const onClose = vi.fn();

    mocks.mentorEvidence.mockImplementation(async (_pid: string, mid: string) =>
      buildRichEvidence(mid === "mentor-a" ? mentorA : mentorB),
    );
    mocks.explainMentor.mockResolvedValue(buildAiPreparationPlan("AI_VALIDATED"));

    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <MentorMatchEvidenceDialog
              projectId="proj-test"
              mentor={mentorA}
              canInvite
              onInvite={onInvite}
              onClose={onClose}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();

    // Zero accordions, zero percentages
    expect(document.querySelector('[role="dialog"] details')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\b\d{1,3}%\b/);
    // Evidence provenance & deduplicated source line (no "Phạm vi hỗ trợ khai báo (Phạm vi hỗ trợ khai báo)")
    expect(document.body.textContent).toContain("TS. Synthetic Lecturer A (Demo)");
    const profileLink = document.querySelector('.mentor-assessment-header a[href="/academics/mentor-a"]');
    expect(profileLink?.textContent).toContain("Xem hồ sơ học thuật");
    expect(profileLink?.getAttribute("target")).toBe("_blank");
    expect(document.body.textContent).toContain("0000-0002-1825-0097");
    expect(document.body.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    expect(document.body.textContent).toContain("Tóm tắt công trình");
    expect(document.body.textContent).toContain("Liên kết qua định danh học thuật");
    expect(document.body.textContent).not.toContain("Phạm vi hỗ trợ khai báo (Phạm vi hỗ trợ khai báo)");
    // Directly usable without AI via baseline discussion questions
    expect(document.body.textContent).toContain("Câu hỏi gợi ý trao đổi trước khi mời");
    expect(document.body.textContent).toContain("Nhóm chưa xác định phương pháp nghiên cứu.");
    expect(document.body.textContent).toContain("phương án đối chứng");
    expect(mocks.explainMentor).not.toHaveBeenCalled();

    // Trigger on-demand AI Discussion Preparation
    const prepBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Chuẩn bị trao đổi với AI"),
    );
    expect(prepBtn).toBeTruthy();
    await act(async () => {
      prepBtn?.click();
    });
    await flush();

    expect(mocks.explainMentor).toHaveBeenCalledWith("proj-test", "mentor-a", "vi");
    expect(document.body.textContent).toContain("1. Vì sao có thể liên hệ");
    expect(document.body.textContent).toContain("2. Việc cụ thể có thể đề nghị");
    expect(document.body.textContent).toContain("3. Yêu cầu chưa có căn cứ rõ");
    expect(document.body.textContent).toContain("4. Nhóm cần làm rõ và chuẩn bị");
    expect(document.body.textContent).toContain("5. Hỏi giảng viên trước khi mời");
    expect(document.body.textContent).toContain("6. Phạm vi hướng dẫn đề xuất");
    expect(document.body.textContent).toContain("Tóm tắt đề tài 1 trang kèm câu hỏi nghiên cứu");
    // Deterministic evidence remains visible alongside AI preparation
    expect(document.body.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    // Invitation has NOT been triggered automatically
    expect(onInvite).not.toHaveBeenCalled();

    // Explicit user click hands draft into invitation composer
    const useDraftBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Dùng làm nháp lời mời"),
    );
    expect(useDraftBtn).toBeTruthy();
    act(() => useDraftBtn?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onInvite).toHaveBeenCalledWith(
      mentorA,
      expect.stringContaining("Kính gửi thầy/cô, nhóm đang nghiên cứu"),
    );

    // Switching candidate clears previous AI output so candidate A's plan never bleeds into candidate B
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <MentorMatchEvidenceDialog
              projectId="proj-test"
              mentor={mentorB}
              canInvite
              onInvite={onInvite}
              onClose={onClose}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();

    expect(document.body.textContent).toContain("TS. Synthetic Lecturer B (Demo)");
    expect(document.body.textContent).not.toContain("Tóm tắt đề tài 1 trang kèm câu hỏi nghiên cứu");
    expect(document.body.textContent).toContain("Câu hỏi gợi ý trao đổi trước khi mời");
  });

  it("handles deterministic fallback and AI failure honestly without blocking deterministic workflow", async () => {
    const mentor = buildRichMentor("mentor-fb", "TS. Fallback Candidate");
    mocks.mentorEvidence.mockResolvedValue(buildRichEvidence(mentor));
    mocks.explainMentor.mockResolvedValueOnce(
      buildAiPreparationPlan(
        "DETERMINISTIC_TEMPLATE",
        "Đầu ra AI không vượt qua kiểm định căn cứ nên hệ thống hiển thị kế hoạch chuẩn bị trực tiếp từ dữ liệu.",
      ),
    );

    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <MentorMatchEvidenceDialog
              projectId="proj-test"
              mentor={mentor}
              canInvite
              onInvite={vi.fn()}
              onClose={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();

    const prepBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Chuẩn bị trao đổi với AI"),
    );
    await act(async () => {
      prepBtn?.click();
    });
    await flush();

    expect(document.body.textContent).toContain("Kế hoạch chuẩn bị từ dữ liệu hệ thống");
    expect(document.body.textContent).toContain("Đầu ra AI không vượt qua kiểm định căn cứ");

    // Next click fails — shows non-blocking warning while keeping evidence intact
    mocks.explainMentor.mockRejectedValueOnce(new Error("AI timeout"));
    const refreshBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Cập nhật kế hoạch trao đổi với AI"),
    );
    await act(async () => {
      refreshBtn?.click();
    });
    await flush();

    expect(document.body.textContent).toContain("Không thể tạo kế hoạch chuẩn bị bằng AI lúc này");
    expect(document.body.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
  });

  it("explains comparison selection, requires a second mentor and allows opening, removing and clearing selections", () => {
    const mentorA = buildRichMentor("mentor-a", "TS. Ứng viên A");
    const mentorB = buildRichMentor("mentor-b", "ThS. Ứng viên B");
    const onCompare = vi.fn(), onRemove = vi.fn(), onClear = vi.fn();
    const render = (mentors: AvailableMentor[]) => act(() => root.render(
      <MentorComparisonBar mentors={mentors} onRemove={onRemove} onClear={onClear} onCompare={onCompare} />,
    ));
    render([]);
    expect(container.textContent).toBe("");
    render([mentorA]);
    expect(container.textContent).toContain("Chọn thêm 1 giảng viên");
    const compare = () => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Xem bảng so sánh"))!;
    expect(compare().disabled).toBe(true);
    act(() => compare().click());
    expect(onCompare).not.toHaveBeenCalled();
    render([mentorA, mentorB]);
    expect(container.textContent).toContain("Đã chọn 2/3 giảng viên");
    expect(container.textContent).toContain(mentorB.fullName);
    expect(compare().disabled).toBe(false);
    act(() => compare().click());
    expect(onCompare).toHaveBeenCalledTimes(1);
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Bỏ TS. Ứng viên A khỏi so sánh"]')!;
    act(() => remove.click());
    expect(onRemove).toHaveBeenCalledWith("mentor-a");
    act(() => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Bỏ chọn tất cả"))!.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("renders lightweight MentorComparisonDialog for 2 candidates without fit percentages or quality scores", async () => {
    const mentorA = buildRichMentor("mentor-a", "TS. Ứng viên A");
    const mentorB = buildRichMentor("mentor-b", "ThS. Ứng viên B");
    mentorB.representativePublications = [];

    act(() => {
      root.render(
        <MemoryRouter><MentorComparisonDialog
          mentors={[mentorA, mentorB]}
          canInvite
          onRemove={vi.fn()}
          onAssess={vi.fn()}
          onInvite={vi.fn()}
          onClose={vi.fn()}
        /></MemoryRouter>,
      );
    });
    await flush();

    expect(document.body.textContent).toContain("So sánh ứng viên cố vấn (2)");
    expect(document.body.textContent).toContain("TS. Ứng viên A");
    expect(document.body.textContent).toContain("ThS. Ứng viên B");
    expect(document.body.textContent).toContain("Phân tích tài liệu khoa học bằng LLM");
    expect(document.body.textContent).toContain("Chưa có công trình liên kết");
    expect(document.body.textContent).not.toMatch(/\b\d{1,3}%\b/);
  });
  it("explains partial coverage without promoting unlinked expertise or a publication title into capabilities", () => {
    const mentor = buildRichMentor();
    mentor.expertiseAreas = ["Quantum Computing", "Academic Writing"];
    const detail = buildRichEvidence(mentor);
    detail.publications[0]!.title = "Quantum Computing and Academic Writing";
    const model = buildMentorAssessment(mentor, detail, true);
    expect(model.opportunities.map(row => row.need.needId)).toEqual(["need-llm"]);
    expect(model.unresolved.map(row => row.need.needId)).toEqual(["need-gap"]);
    expect(model.headline).toContain("Một số nhu cầu thiết yếu vẫn cần làm rõ");
    expect(model.rows.flatMap(row => row.terms)).not.toContain("Quantum Computing");
    expect(model.rows.flatMap(row => row.tasks).some(task => task.stage === "Viết bản thảo")).toBe(false);
  });

  it("requires evidence links for declared opportunities and never equates missing data with outside scope", () => {
    const mentor = buildRichMentor();
    mentor.recommendation!.needs[0]!.relationship = "DECLARED_SUPPORT";
    const detail = buildRichEvidence(mentor);
    detail.evidenceItems = [];
    detail.publications = [];
    const model = buildMentorAssessment(mentor, detail, true);
    expect(model.opportunities).toHaveLength(0);
    expect(model.headline).toContain("Chưa đủ căn cứ trực tiếp");
    expect(model.unresolved).toHaveLength(2);
  });

  it("keeps lecturer-confirmed scope limited to its exact need and consolidates student clarification", () => {
    const mentor = buildRichMentor();
    mentor.recommendation!.needs[0]!.relationship = "LECTURER_CONFIRMED";
    mentor.recommendation!.uncertainties.push({ code: "PROJECT_NEEDS_UNCONFIRMED", message: "Needs are unconfirmed" });
    mentor.recommendation!.uncertainties.push({ code: "PROJECT_NEEDS_UNCONFIRMED", message: "Needs are unconfirmed" });
    const model = buildMentorAssessment(mentor, buildRichEvidence(mentor), true);
    expect(model.opportunities[0]!.question).toContain("phạm vi đã xác nhận");
    expect(model.unresolved[0]!.need.needId).toBe("need-gap");
    expect(model.clarify).toHaveLength(2);
    expect(model.unconfirmed).toBe(true);
  });

  it.each([
    ["Systematic Review", "Tổng quan tài liệu"],
    ["Experimental Design", "Thực nghiệm"],
    ["Data Analysis", "Phân tích dữ liệu"],
    ["Academic Writing", "Viết bản thảo"],
  ])("maps explicitly linked %s to a conditional task at %s", (term, stage) => {
    const mentor = buildRichMentor();
    const detail = buildRichEvidence(mentor);
    detail.evidenceItems = [{ id: "declared", source: "PROFILE_DECLARATION", label: term, detail: term, relatedNeedIds: ["need-llm"] }];
    detail.publications = [];
    const row = buildMentorAssessment(mentor, detail, true).opportunities[0]!;
    expect(row.tasks.some(task => task.stage === stage && task.text.startsWith("Có thể đề nghị"))).toBe(true);
    expect(row.definitions.length).toBeGreaterThan(0);
  });

  it("deduplicates evidence display, marks essential linked terms and explains missing publications honestly", async () => {
    const mentor = buildRichMentor();
    mentor.recommendation!.needs[1]!.relationship = "DECLARED_SUPPORT";
    const detail = buildRichEvidence(mentor);
    detail.publications = [];
    detail.evidenceItems = [
      { id: "shared", source: "PROFILE_DECLARATION", label: "Systematic Review", detail: "Systematic Review", relatedNeedIds: ["need-llm", "need-gap"] },
      { id: "shared-alias", source: "PROFILE_DECLARATION", label: "systematic literature review", detail: "systematic literature review", relatedNeedIds: ["need-llm"] },
    ];
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.querySelectorAll('.mentor-assessment-sources > li')).toHaveLength(1);
    expect(document.querySelector('[data-essential-relevance]')?.textContent).toBe("Systematic Review");
    expect(document.querySelectorAll('.mentor-assessment-definitions li')).toHaveLength(1);
    expect(document.body.textContent).toContain("Thiếu dữ liệu công bố không phản ánh năng lực");
    expect(mocks.explainMentor).not.toHaveBeenCalled();
  });

  it("retains source, scope and attribution without unsafe evidence links", async () => {
    const mentor = buildRichMentor();
    const detail = buildRichEvidence(mentor);
    detail.evidenceItems![0]!.href = "javascript:alert(1)";
    detail.publications[0]!.href = "javascript:alert(1)";
    detail.evidenceItems![0]!.scope = "TITLE";
    detail.evidenceItems![0]!.source = "PUBLICATION_TITLE";
    detail.evidenceItems![0]!.attribution = "UNCERTAIN_ATTRIBUTION";
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.body.textContent).toContain("OpenAlex");
    expect(document.body.textContent).toContain("Tiêu đề công trình");
    expect(document.body.textContent).toContain("Chưa xác thực quyền tác giả");
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it.each([401, 403, 404])("does not expose cached assessment details after a %s evidence response", async status => {
    const mentor = buildRichMentor();
    mocks.mentorEvidence.mockRejectedValue({ response: { status } });
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} canInvite onInvite={vi.fn()} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    // Query retry policy in this harness is disabled.
    await flush();
    expect(document.querySelector('.mentor-assessment-intro')).toBeNull();
    expect(document.querySelector('.mentor-assessment-ai')).toBeNull();
    expect(document.body.textContent).not.toContain("Phân tích tài liệu khoa học bằng LLM");
    expect([...document.querySelectorAll('button')].some(button => button.textContent === "Mời giảng viên hướng dẫn")).toBe(false);
  });

});
