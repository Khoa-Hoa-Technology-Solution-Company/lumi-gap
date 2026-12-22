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
  explainMentor: vi.fn(), savedMentorAssessment: vi.fn(), receipts: new Map<string, unknown>(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ language: "vi", t: (k: string) => k }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: Object.assign((selector: (s: { user: { id: string } }) => unknown) => selector({ user: { id: "user-1" } }), { getState: () => ({ user: { id: "user-1" } }) }),
}));

vi.mock("../api/academic-support.api", () => ({
  academicSupportApi: {
    researchNeeds: mocks.researchNeeds,
    analyzeResearchNeeds: mocks.analyzeResearchNeeds,
    saveResearchNeeds: mocks.saveResearchNeeds,
    mentorEvidence: mocks.mentorEvidence,
    savedMentorAssessment: mocks.savedMentorAssessment,
    explainMentor: async (...args: unknown[]) => {
      const analysis = await mocks.explainMentor(...args);
      if (analysis.source !== "AI_VALIDATED") throw Error("AI validation failed");
      const result = { status: "CURRENT", cost: 5, contextHash: analysis.contextHash, analysis };
      mocks.receipts.set(String(args[1]), result); return result;
    },
  },
}));

vi.mock("@/features/credits/api/credits.api", () => ({ creditsApi: { getBalance: async () => ({ success: true, data: { credits: 30 } }) } }));

async function openAlignmentTab() { await act(async () => document.getElementById("mentor-assessment-tab-alignment")!.click()); await flush(); }
async function openOverviewTab() { await act(async () => document.getElementById("mentor-assessment-tab-profile")!.click()); await flush(); }
async function openAiTab() { await act(async () => document.getElementById("mentor-assessment-tab-ai")!.click()); await flush(); }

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
    method: "HYBRID_EVIDENCE_V2", assessmentContextHash: "ctx-hash-1",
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
    kind: "NEED_EVIDENCE_ASSESSMENT",
    summary: "Căn cứ liên quan đến truy xuất tài liệu, phạm vi hướng dẫn cần xác nhận.",
    invitationDraft: { text: "Bản nháp lời mời cá nhân hóa để nhóm chỉnh sửa.", requiresUserReview: true },
    researchProfile: [],
    needNotes: [
      { needId: "need-llm", note: "Với dự án tổng hợp tài liệu của nhóm, truy xuất là tìm đoạn nguồn để kiểm tra câu trả lời LLM thay vì chỉ đọc bản tóm tắt tự động.", evidenceIds: ["ev-pub-p-1"], uncertainty: "Chưa có xác nhận hỗ trợ nhiệm vụ này từ giảng viên." },
      { needId: "need-gap", note: "Với mục tiêu xác định Research Gap, nhóm cần đối chiếu nhiều bài để phân biệt hạn chế đơn lẻ và câu hỏi chưa được giải quyết.", evidenceIds: [], uncertainty: "Chưa có căn cứ trực tiếp về nhu cầu này, cần làm rõ phạm vi." },
    ],
    evidenceNotes: [
      { evidenceId: "ev-pub-p-1", note: "Đoạn tóm tắt về truy xuất và tổng hợp tài liệu liên quan đến việc giữ nguồn dẫn cho câu trả lời của hệ thống nhóm.", uncertainty: "Đoạn trích chưa cho biết cách đánh giá độ chính xác của hệ thống nhóm." },
    ],
    discussionQuestions: [],
    uncertainties: [],
    validated: true,
    source,
    promptVersion: "mentor-assessment-v3.0",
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
    vi.clearAllMocks(); mocks.receipts.clear();
    mocks.savedMentorAssessment.mockImplementation(async (_p, mentor) => mocks.receipts.get(mentor) ?? { status: "NONE", cost: 5, contextHash: "ctx-hash-1" });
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

    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find(b => b.textContent?.trim() === "Xác nhận nội bộ");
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
          knownFacets={{ specializations: [], interests: ["Medical AI"], institutions: ["FPT"], positions: ["Lecturer"] }}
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

  it("shows rule-based taxonomy evidence alongside useful profile, scope, conditions, and publications without calling legacy assessment or AI endpoints", async () => {
    const mentor = buildRichMentor("rule-mentor", "TS. Rule Based Lecturer");
    delete mentor.recommendation;
    delete mentor.recommendationEvidence;
    mentor.department = "Khoa Khoa học Máy tính";
    mentor.biography = "Hướng dẫn đánh giá LLM và thiết kế thực nghiệm.";
    mentor.preferredSupervisionTopics = ["LLM Evaluation"];
    mentor.academicRelevance = {
      relevanceClass: "DIRECTLY_RELATED",
      reasonCodes: ["DIRECT_LINKED_PUBLICATION_TOPIC"],
      matchedTopics: [{ id: "topic-1", name: "Large Language Models", sources: ["LINKED_PUBLICATION"] }],
      matchedSubfields: [],
      matchedFields: [],
      eligibleForSuggestion: true,
    };
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.body.textContent).toContain("Khớp chủ đề nghiên cứu");
    expect(document.body.textContent).toContain("Large Language Models");
    expect(document.body.textContent).toContain("Chủ đề trong công trình gắn với danh tính xác minh");
    expect(document.body.textContent).toContain("Khoa Khoa học Máy tính");
    expect(document.body.textContent).toContain("Hướng dẫn đánh giá LLM và thiết kế thực nghiệm.");
    expect(document.body.textContent).toContain("Chuyên môn và hướng nghiên cứu");
    expect(document.body.textContent).toContain("Phạm vi nhận hướng dẫn");
    expect(document.body.textContent).toContain("Sức chứa & điều kiện đồng hành");
    expect(document.body.textContent).toContain("Công trình nghiên cứu tiêu biểu");
    expect(document.getElementById("mentor-assessment-tab-ai")).toBeNull();
    expect(mocks.mentorEvidence).not.toHaveBeenCalled();
    expect(mocks.explainMentor).not.toHaveBeenCalled();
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

    // Long name preserved and needs summarized into 1 concise line (no raw enum EXPERIMENT_DESIGN, no fit %)
    expect(container.textContent).toContain("PGS.TS. Nguyễn Hoàng Minh Bảo Ngọc Trường Sơn");
    expect(container.textContent).toContain("Đáp ứng 1/1 nhu cầu");
    expect(container.textContent).toContain("Hồ sơ tự khai");
    expect(container.textContent).toContain("Thiết kế thực nghiệm");
    expect(container.textContent).toContain("Chưa có công trình liên kết");
    expect(container.textContent).not.toContain("EXPERIMENT_DESIGN");
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).not.toMatch(/\b\d{1,3}%\b/);
    expect(container.textContent).toContain("Xem chi tiết");

    // Comparison toggle lives cleanly in the ⋯ overflow menu
    const moreBtn = container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    expect(moreBtn).toBeTruthy();
    await act(async () => {
      moreBtn!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await flush();
    const compareItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item =>
      item.textContent?.includes("Chọn so sánh"),
    );
    expect(compareItem).toBeTruthy();
    await act(async () => {
      compareItem!.click();
    });
    expect(onToggleCompare).toHaveBeenCalledWith(sparseMentor);
    expect(container.querySelectorAll(`a[href="/academics/${sparseMentor._id}"]`)).toHaveLength(1);

    // Capacity-reached invite CTA is disabled
    const capBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Đã đủ chỉ tiêu"));
    expect(capBtn).toBeTruthy();
    expect(capBtn?.disabled).toBe(true);
  });

  it("renders descriptive evidence beside inline AI, clears candidate results and preserves explicit invitations", async () => {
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

    // Only original-source detail disclosure; no nested AI reports or percentages
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Tổng quan");
    expect(document.body.textContent).not.toMatch(/\b\d{1,3}%\b/);
    // Evidence provenance & deduplicated source line (no "Phạm vi hỗ trợ khai báo (Phạm vi hỗ trợ khai báo)")
    expect(document.body.textContent).toContain("TS. Synthetic Lecturer A (Demo)");
    const profileLink = document.querySelector('.mentor-first-header a[href="/academics/mentor-a"]');
    expect(profileLink?.textContent).toContain("Xem hồ sơ học thuật");
    expect(profileLink?.getAttribute("target")).toBe("_blank");
    expect(profileLink?.getAttribute("href")).toBe("/academics/mentor-a");
    expect(document.body.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    expect(document.body.textContent).toContain("Đối chiếu từ tóm tắt");
    expect(document.body.textContent).toContain("Liên kết qua định danh học thuật");
    expect(document.body.textContent).not.toContain("Phạm vi hỗ trợ khai báo (Phạm vi hỗ trợ khai báo)");
    // Directly usable without AI via baseline discussion questions
    await openAlignmentTab();
    expect(document.body.textContent).toContain("Những nội dung có thể trao đổi");
    expect(document.body.textContent).toContain("Nhóm chưa xác định phương pháp nghiên cứu.");
    expect(document.querySelector("table")).not.toBeNull();
    expect(mocks.explainMentor).not.toHaveBeenCalled();

    await openAiTab();
    // Trigger on-demand AI Discussion Preparation
    const prepBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Phân tích bằng AI"),
    );
    expect(prepBtn).toBeTruthy();
    await act(async () => {
      prepBtn?.click();
    });
    await flush();

    expect(mocks.explainMentor).toHaveBeenCalledWith("proj-test", "mentor-a", "vi", expect.objectContaining({ requestKey: expect.any(String), contextHash: "ctx-hash-1" }));
    const needRow = document.querySelector('[data-ai-need="need-llm"]')!;
    expect(needRow.textContent).toContain("tìm đoạn nguồn để kiểm tra câu trả lời LLM");
    expect(JSON.parse(needRow.getAttribute("data-ai-cites")!)).toEqual(["ev-pub-p-1"]);
    expect(needRow.querySelector('[data-evidence-id="ev-pub-p-1"] a')?.getAttribute("href")).toBe("https://doi.org/10.9999/demo.a1");
    expect(document.querySelector('[data-ai-need="need-gap"]')?.textContent).toContain("phân biệt hạn chế đơn lẻ");
    const publicationRow = document.querySelector('.mentor-assessment-ai-workspace [data-evidence-id="ev-pub-p-1"]')!;
    expect(publicationRow.querySelector('[data-ai-evidence="ev-pub-p-1"]')?.textContent).toContain("giữ nguồn dẫn");
    expect(publicationRow.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    expect(publicationRow.textContent).toContain("Liên kết qua định danh học thuật");
    expect(publicationRow.querySelector('.mentor-assessment-excerpt')?.textContent).toBe("Information Retrieval and Large Language Models improve evidence synthesis.");
    expect(document.querySelector('.mentor-assessment-ai-output')).toBeNull();
    expect(document.body.textContent).not.toContain("1. Vì sao có thể liên hệ");
    expect(onInvite).not.toHaveBeenCalled();
    const invite = [...document.querySelectorAll('button')].find(button => button.textContent === "Chuẩn bị lời mời");
    act(() => invite?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onInvite).toHaveBeenCalledWith(mentorA, buildAiPreparationPlan().invitationDraft!.text);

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
    expect(document.querySelector("[data-ai-need]")).toBeNull();
    await openAlignmentTab();
    expect(document.body.textContent).toContain("Những nội dung có thể trao đổi");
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

    await openAiTab();
    const prepBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Phân tích bằng AI"),
    );
    await act(async () => {
      prepBtn?.click();
    });
    await flush();

    expect(document.body.textContent).toContain("Chưa thể lưu phân tích AI");
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(document.body.textContent).not.toContain("Kế hoạch chuẩn bị từ dữ liệu hệ thống");

    // Next click fails — shows non-blocking warning while keeping evidence intact
    mocks.explainMentor.mockRejectedValueOnce(new Error("AI timeout"));
    const refreshBtn = Array.from(document.body.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Phân tích bằng AI"),
    );
    await act(async () => {
      refreshBtn?.click();
    });
    await flush();

    expect(document.body.textContent).toContain("Chưa thể lưu phân tích AI");
    await openOverviewTab();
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
    expect(model.headline).toContain("Một số nhu cầu thiết yếu vẫn chưa có căn cứ trực tiếp");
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
    mentor.recommendation!.needs[0]!.evidenceIds = ["declared"];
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
    if (detail.evidenceItems) for (const need of detail.recommendation?.needs ?? []) {
      need.evidenceIds = detail.evidenceItems.filter(ev => ev.relatedNeedIds.includes(need.needId)).map(ev => ev.id);
    }
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAlignmentTab();
    const firstNeed = document.querySelector('[data-assessment-need="need-llm"]')!;
    expect(firstNeed.querySelectorAll('.mentor-first-evidence-cell li')).toHaveLength(1);
    expect(JSON.parse(firstNeed.querySelector('[data-evidence-ids]')!.getAttribute('data-evidence-ids')!)).toEqual(['shared', 'shared-alias']);
    expect(firstNeed.querySelector(".mentor-first-source-name")?.textContent).toBe("Systematic Review");
    expect(document.querySelector('.mentor-first-discussion')?.textContent).toContain('lập câu tìm kiếm');
    await openOverviewTab();
    expect(document.body.textContent).toContain("Thông tin công bố chưa đầy đủ không phản ánh năng lực");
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
    if (detail.evidenceItems) for (const need of detail.recommendation?.needs ?? []) {
      need.evidenceIds = detail.evidenceItems.filter(ev => ev.relatedNeedIds.includes(need.needId)).map(ev => ev.id);
    }
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.body.textContent).toContain("OpenAlex");
    await openAlignmentTab();
    expect(document.body.textContent).toContain("Tiêu đề công trình");
    expect(document.body.textContent).toContain("Chưa xác thực quyền tác giả");
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it.each([401, 403, 404, 409])("does not expose cached assessment details after a %s evidence response", async status => {
    const mentor = buildRichMentor();
    mocks.mentorEvidence.mockRejectedValue({ response: { status } });
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} canInvite onInvite={vi.fn()} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    // Query retry policy in this harness is disabled.
    await flush();
    expect(document.querySelector('.mentor-assessment-grid')).toBeNull();
    expect(document.querySelector('.mentor-assessment-side')).toBeNull();
    expect(document.body.textContent).not.toContain("Phân tích tài liệu khoa học bằng LLM");
    expect([...document.querySelectorAll('button')].some(button => button.textContent === "Chuẩn bị lời mời")).toBe(false);
  });

  it("treats availability='accepting' as clean default in MentorDiscoveryToolbar and toggles to/from 'all'", async () => {
    const onChangeFilter = vi.fn();
    act(() => {
      root.render(
        <MentorDiscoveryToolbar
          projectId="proj-test"
          filters={{ availability: "accepting" }}
          showAdvanced={false}
          onToggleAdvanced={vi.fn()}
          onChangeFilter={onChangeFilter}
          onClearFilters={vi.fn()}
          projectAreas={[]}
          otherAreas={[]}
          knownFacets={{ specializations: [], interests: [], institutions: [], positions: [] }}
        />,
      );
    });
    await flush();
    expect(container.querySelector(".mentor-toolbar-active")).toBeNull();
    const toggleBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Đang nhận nhóm"))!;
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");
    act(() => toggleBtn.click());
    expect(onChangeFilter).toHaveBeenCalledWith("availability", "all");

    act(() => {
      root.render(
        <MentorDiscoveryToolbar
          projectId="proj-test"
          filters={{ availability: "all" }}
          showAdvanced={false}
          onToggleAdvanced={vi.fn()}
          onChangeFilter={onChangeFilter}
          onClearFilters={vi.fn()}
          projectAreas={[]}
          otherAreas={[]}
          knownFacets={{ specializations: [], interests: [], institutions: [], positions: [] }}
        />,
      );
    });
    await flush();
    expect(container.textContent).toContain("Tất cả đủ điều kiện");
    const chipRemove = container.querySelector('button[aria-label="Remove filter: Tất cả cố vấn đủ điều kiện"]') as HTMLButtonElement | null;
    expect(chipRemove).toBeTruthy();
    act(() => chipRemove?.click());
    expect(onChangeFilter).toHaveBeenCalledWith("availability", "accepting");
  });

  it("keeps MentorCandidateCard availability pill and disabled CTA consistent for pending, active, and not-accepting mentors", async () => {
    for (const [state, expectedLabel] of [
      ["PENDING_REQUEST", "Lời mời đang chờ phản hồi"],
      ["ACTIVE_MENTOR", "Đang hướng dẫn nhóm"],
      ["NOT_ACCEPTING", "Tạm ngưng nhận nhóm"],
    ] as const) {
      const mentor = buildRichMentor(`mentor-${state}`, `TS. ${state}`);
      mentor.recommendation!.eligibility.currentAvailability = state;
      mentor.recommendation!.eligibility.canInvite = false;
      if (state === "PENDING_REQUEST") mentor.mentorshipStatus = "PENDING";
      if (state === "ACTIVE_MENTOR") mentor.mentorshipStatus = "ACTIVE";

      act(() => {
        root.render(
          <MemoryRouter>
            <MentorCandidateCard
              mentor={mentor}
              canInvite
              disabled={false}
              editingPreferences={false}
              isFetching={false}
              isAlreadySuggested={false}
              onViewEvidence={vi.fn()}
              onInviteOrSuggest={vi.fn()}
              onOpenExistingRequest={vi.fn()}
            />
          </MemoryRouter>,
        );
      });
      await flush();

      const pill = container.querySelector(".mentor-availability-pill");
      expect(pill?.classList.contains("is-full")).toBe(true);
      expect(pill?.textContent).toContain(expectedLabel);
      const cta = container.querySelector<HTMLButtonElement>(".mentor-card-invite-btn")!;
      expect(cta.disabled).toBe(true);
      expect(cta.title).toBeTruthy();
    }
  });

  it("clears inline AI when project context, needs or evidence change and ignores a late response", async () => {
    const mentor = buildRichMentor();
    const detail = { ...buildRichEvidence(mentor), assessmentContextHash: "ctx-hash-1" };
    mocks.mentorEvidence.mockResolvedValue(detail);
    mocks.explainMentor.mockResolvedValueOnce(buildAiPreparationPlan());
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAiTab();
    const analyze = () => [...document.querySelectorAll('button')].find(button => button.textContent === "Phân tích bằng AI · 5 credits")!;
    await act(async () => analyze().click()); await flush();
    expect(document.querySelector('[data-ai-need]')).not.toBeNull();
    const queryKey = ["academic-support", "user-1", "mentor-evidence", "proj-test", mentor._id, "vi"];
    act(() => qc.setQueryData(queryKey, { ...detail, recommendation: { ...detail.recommendation!, generatedAt: "2026-11-29T12:00:00.000Z" } })); await flush();
    expect(document.querySelector('[data-ai-need]')).not.toBeNull();
    const changed = { ...detail, assessmentContextHash: "ctx-hash-2", assessmentContext: { title: "Changed project", stage: "DISCOVERY", researchContext: "Different objective", needs: [] } };
    act(() => qc.setQueryData(queryKey, changed)); mocks.receipts.clear(); await flush(); await flush();
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(mocks.explainMentor).toHaveBeenCalledTimes(1);
    let resolve!: (value: ValidatedMentorAiExplanation) => void;
    mocks.explainMentor.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await act(async () => analyze().click()); await flush();
    act(() => qc.setQueryData(queryKey, { ...changed, assessmentContextHash: "ctx-hash-3" }));
    await act(async () => resolve({ ...buildAiPreparationPlan(), contextHash: "ctx-hash-2" })); await flush();
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(mocks.explainMentor).toHaveBeenCalledTimes(2);
  });

  it("refuses a server result for newer evidence until the user requests analysis again", async () => {
    const mentor = buildRichMentor();
    const detail = { ...buildRichEvidence(mentor), assessmentContextHash: "ctx-old" };
    mocks.mentorEvidence.mockResolvedValue(detail);
    mocks.explainMentor.mockResolvedValue({ ...buildAiPreparationPlan(), contextHash: "ctx-new" });
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAiTab();
    const analyze = [...document.querySelectorAll('button')].find(button => button.textContent === "Phân tích bằng AI · 5 credits")!;
    await act(async () => analyze.click()); await flush();
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(mocks.explainMentor).toHaveBeenCalledTimes(1);
    expect(mocks.mentorEvidence).toHaveBeenCalledTimes(1);
  });

  it("keeps useful original assessment when AI is disabled and never sends an invitation from AI output", async () => {
    const mentor = buildRichMentor(), invite = vi.fn();
    mocks.mentorEvidence.mockResolvedValue({ ...buildRichEvidence(mentor), canGenerateAiExplanation: false, aiExplanationDisabledReason: "Chính sách AI của dự án đang tắt." });
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} canInvite={false} onInvite={invite} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAiTab();
    expect(document.body.textContent).toContain("Chính sách AI của dự án đang tắt");
    await openOverviewTab();
    expect([...document.querySelectorAll('button')].find(button => button.textContent === "Phân tích bằng AI")).toBeUndefined();
    expect(document.body.textContent).toContain("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    expect(mocks.explainMentor).not.toHaveBeenCalled();
    expect(invite).not.toHaveBeenCalled();
  });

  it("uses descriptive evidence names and provenance, with one AI action alongside project alignment", async () => {
    const mentor = buildRichMentor();
    mocks.mentorEvidence.mockResolvedValue({ ...buildRichEvidence(mentor), assessmentContext: { title: "Đối chiếu nguồn cho tổng hợp tài liệu", stage: "DISCOVERY", researchContext: "Scientific synthesis", needs: [] } });
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAlignmentTab();
    expect(document.querySelector('#assessment-alignment-heading')?.textContent).toContain("Đối chiếu nguồn");
    await openAlignmentTab();
    const need = document.querySelector('[data-assessment-need="need-llm"]')!;
    const original = need.querySelector('[data-evidence-id="ev-pub-p-1"]')!;
    expect(original.querySelector('a')?.textContent).toBe("Grounded Retrieval-Augmented LLMs for Scientific Synthesis");
    expect(original.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(original.textContent).toContain('Tóm tắt công trình');
    expect(original.textContent).toContain('OpenAlex'); expect(original.textContent).toContain('ACL Findings');
    expect(original.textContent).toContain('Liên kết qua định danh học thuật');
    expect(original.getAttribute('title')).toBeNull();
    expect(document.querySelector('a[href^="#assessment-source-"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\[\d+\]/);
    expect(document.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    expect(document.querySelectorAll('details')).toHaveLength(0);
    expect(document.querySelector('.mentor-assessment-side')).toBeNull();
    await openAiTab();
    expect([...document.querySelectorAll('button')].filter(button => button.textContent === "Phân tích bằng AI · 5 credits")).toHaveLength(1);
    expect(mocks.explainMentor).not.toHaveBeenCalled();
  });

  it("keeps different sources separate and displays recorded mentoring activity without inventing experience", async () => {
    const mentor = buildRichMentor();
    const detail = buildRichEvidence(mentor);
    detail.publications = [];
    detail.evidenceItems = [
      { id: 'declared-method', source: 'PROFILE_DECLARATION', label: 'Systematic Review', detail: 'Systematic Review', relatedNeedIds: ['need-llm'] },
      { id: 'confirmed-method', source: 'LECTURER_CONFIRMED_SCOPE', label: 'Systematic Review', detail: 'Chỉ hỗ trợ góp ý tiêu chí chọn bài.', relatedNeedIds: ['need-llm'] },
      { id: 'recorded-activity', source: 'PLATFORM_RECORDED_ACTIVITY', label: 'Phản hồi quy trình tổng quan tài liệu', detail: 'LumiGap ghi nhận phản hồi được chia sẻ.', relatedNeedIds: ['need-llm'] },
    ];
    mentor.recommendation!.needs[0]!.relationship = 'LECTURER_CONFIRMED';
    if (detail.evidenceItems) for (const need of detail.recommendation?.needs ?? []) {
      need.evidenceIds = detail.evidenceItems.filter(ev => ev.relatedNeedIds.includes(need.needId)).map(ev => ev.id);
    }
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAlignmentTab();
    const need = document.querySelector('[data-assessment-need="need-llm"]')!;
    expect(need.getAttribute('data-status')).toBe('confirmed');
    expect(need.querySelector('[data-evidence-id="declared-method"]')?.getAttribute('data-source')).toBe('PROFILE_DECLARATION');
    expect(need.querySelector('[data-evidence-id="confirmed-method"]')?.textContent).toContain('Chỉ hỗ trợ góp ý tiêu chí chọn bài.');
    expect(need.querySelector('[data-source="PLATFORM_RECORDED_ACTIVITY"]')?.textContent).toContain('LumiGap ghi nhận phản hồi được chia sẻ.');
    expect(document.querySelector('[data-assessment-need="need-gap"]')?.getAttribute('data-status')).toBe('unresolved');
    expect(document.body.textContent).not.toMatch(/kinh nghiệm (?:phong phú|dày dặn)|proven experience|\d+%/i);
  });

  it("makes missing publications, history, needs and working conditions explicit without negative competence claims", async () => {
    const mentor = buildRichMentor();
    const detail = buildRichEvidence(mentor);
    detail.publications = []; detail.evidenceItems = [];
    detail.recommendation = { ...mentor.recommendation!, needs: [] };
    if (detail.evidenceItems) for (const need of detail.recommendation?.needs ?? []) {
      need.evidenceIds = detail.evidenceItems.filter(ev => ev.relatedNeedIds.includes(need.needId)).map(ev => ev.id);
    }
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.body.textContent).toContain('Chưa có công trình liên kết');
    expect(document.body.textContent).toContain('không phản ánh năng lực');
    expect(document.body.textContent).toContain('Chưa có thông tin kinh nghiệm');
    expect(document.body.textContent).toContain('Tần suất trao đổi · Thời gian đồng hành · Hình thức trao đổi');
    await openAlignmentTab();
    expect(document.body.textContent).toContain('Chưa có nhu cầu nghiên cứu để đối chiếu.');
    expect(document.querySelector('[data-ai-need]')).toBeNull();
    expect(mocks.explainMentor).not.toHaveBeenCalled();
  });

  it.each(['ACCEPTING', 'CAPACITY_REACHED', 'NOT_ACCEPTING', 'PENDING_REQUEST', 'ACTIVE_MENTOR', 'COOLDOWN', 'UNVERIFIED'] as const)("preserves actual %s availability and invitation permissions in the redesigned layout", async state => {
    const mentor = buildRichMentor();
    mentor.recommendation!.eligibility.currentAvailability = state;
    mentor.recommendation!.eligibility.canInvite = state === 'ACCEPTING';
    mocks.mentorEvidence.mockResolvedValue(buildRichEvidence(mentor));
    const invite = vi.fn();
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} canInvite onInvite={invite} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.querySelector('.mentor-first-availability')?.getAttribute('data-state')).toBe(state);
    expect([...document.querySelectorAll('button')].some(button => button.textContent === 'Mời hướng dẫn')).toBe(state === 'ACCEPTING');
    expect(invite).not.toHaveBeenCalled();
  });

  it("moves clarifications and questions after the research grid and lists only the missing schedule fields", async () => {
    const mentor = { ...buildRichMentor(), expectedFrequency: 'WEEKLY' };
    mocks.mentorEvidence.mockResolvedValue(buildRichEvidence(mentor));
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    expect(document.querySelector('.mentor-first-conditions')?.textContent).toContain('Hàng tuần');
    expect(document.body.textContent).toContain('Chưa có thông tin: Thời gian đồng hành · Hình thức trao đổi');
    expect(document.querySelector('.mentor-assessment-side')).toBeNull();
    await openAlignmentTab();
    expect(document.body.textContent).toContain('Nhóm chưa xác định phương pháp nghiên cứu');
    expect(document.querySelector('table')).not.toBeNull();

  });

  it("highlights declared expertise once in its original evidence and removes redundant publication scope labels", async () => {
    const mentor = buildRichMentor();
    mocks.mentorEvidence.mockResolvedValue(buildRichEvidence(mentor));
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAlignmentTab();
    const need = document.querySelector('[data-assessment-need="need-llm"]')!;
    expect(need.querySelectorAll('[data-source="MENTORING_PREFERENCE"]')).toHaveLength(1);
    expect(need.querySelector('[data-evidence-id="ev-support-1"] .mentor-first-source-name')?.textContent).toBe('Thiết kế thực nghiệm');
    expect(need.querySelector('[data-evidence-id="ev-pub-p-1"]')?.textContent).toContain('Tóm tắt công trình');
    expect(need.querySelector('[data-evidence-id="ev-pub-p-1"]')?.getAttribute('data-source')).toBe('PUBLICATION_ABSTRACT');
    expect(need.querySelector('[data-evidence-id="ev-pub-p-1"]')?.getAttribute('data-scope')).toBe('ABSTRACT');
  });

  it("keeps the original broad declaration distinct from the research task and exposes its provenance progressively", async () => {
    const mentor = buildRichMentor(), detail = buildRichEvidence(mentor);
    mentor.expertiseAreas = ["Software Engineering"];
    detail.recommendation!.needs = [{ ...detail.recommendation!.needs[0]!, needId: "question-se", needTitle: "Formulating research questions in Software Engineering", category: "RESEARCH_STAGE", relationship: "NEEDS_DISCUSSION", evidenceIds: ["source-se"], status: "SUGGESTED", source: "AI_SUGGESTED" }];
    detail.evidenceItems = [{ id: "source-se", source: "PROFILE_DECLARATION", label: "Declared expertise in profile", detail: "Software Engineering", relatedNeedIds: ["question-se"], matches: [{ sourceValue: "Software Engineering", sourceField: "expertiseAreas", requirement: "Formulating research questions in Software Engineering", reason: "TERM_OVERLAP", specificity: "BROAD_DOMAIN" }] }];
    detail.publications = [];
    detail.assessmentContext = { title: "Software quality study", stage: "PLANNING", researchContext: "Draft a feasible question", needs: [{ id: "question-se", description: "Góp ý bản nháp câu hỏi và nguồn bằng chứng dự kiến.", status: "SUGGESTED", source: "AI_SUGGESTED", relatedTerms: ["Software Engineering"] }] };
    mocks.mentorEvidence.mockResolvedValue(detail);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAlignmentTab();
    expect(document.querySelector('#assessment-alignment-heading')?.textContent).toBe("Software quality study");
    const row = document.querySelector('[data-assessment-need="question-se"]')!;
    expect(row.getAttribute('data-status')).toBe('unresolved');
    expect(row.textContent).toContain("Nhu cầu chưa xác nhận");
    expect(row.textContent).toContain("Giao thoa lĩnh vực rộng");
    expect(row.querySelector('.mentor-first-source-name')?.textContent).toBe("Software Engineering");
    expect(row.querySelector('[data-original-field="expertiseAreas"]')?.textContent).toContain("Software Engineering");
    expect(row.querySelector('details')).toBeNull();
    expect(row.querySelector('[data-ai-need]')).toBeNull();
    expect(mocks.explainMentor).not.toHaveBeenCalled();
  });

  it("integrates concise AI tasks, questions and provisional scope without nested AI explanation blocks", async () => {
    const mentor = buildRichMentor(), detail = buildRichEvidence(mentor);
    mocks.mentorEvidence.mockResolvedValue(detail);
    const analysis = buildAiPreparationPlan();
    analysis.summary = "Căn cứ truy xuất nguồn có thể giúp nhóm thảo luận cách kiểm tra bản tóm tắt; phạm vi hỗ trợ vẫn chưa xác nhận.";
    analysis.needNotes[0]!.supportRequest = "Góp ý bảng đối chiếu câu trả lời và đoạn nguồn.";
    analysis.discussionQuestions = ["Cách đối chiếu đoạn nguồn nào cần được nhóm chuẩn bị trước?", "Thầy/cô có thể góp ý cách ghi nhận câu trả lời thiếu nguồn không?"];
    analysis.provisionalScope = "Trao đổi bảng đối chiếu nguồn, nếu giảng viên xác nhận phạm vi này.";
    mocks.explainMentor.mockResolvedValue(analysis);
    act(() => root.render(<QueryClientProvider client={qc}><MemoryRouter><MentorMatchEvidenceDialog projectId="proj-test" mentor={mentor} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>));
    await flush();
    await openAiTab();
    await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === "Phân tích bằng AI · 5 credits")!.click()); await flush();
    expect(document.querySelector('.mentor-assessment-ai-workspace section p')?.textContent).toBe(analysis.summary);
    expect(document.querySelector('[data-ai-need="need-llm"] .mentor-assessment-request')?.textContent).toContain(analysis.needNotes[0]!.supportRequest);
    expect(document.querySelector('.mentor-assessment-ai-workspace')?.textContent).toContain(analysis.provisionalScope);
    expect(document.querySelector('.mentor-assessment-ai-workspace')?.textContent).toContain(analysis.discussionQuestions[0]);
    expect(document.querySelectorAll('.mentor-assessment-ai-workspace')).toHaveLength(1);
    expect(document.querySelector('[data-ai-need] [data-ai-evidence]')).not.toBeNull();
    expect(document.querySelector('.mentor-assessment-need-evidence [data-ai-evidence]')).not.toBeNull();
    expect(mocks.explainMentor).toHaveBeenCalledTimes(1);
  });

  it("keeps a title-only match from inheriting another need's abstract label and excerpt", () => {
    const mentor = buildRichMentor(), detail = buildRichEvidence(mentor);
    const source = detail.evidenceItems![0]!;
    source.needMatches = [{ needId: "need-llm", scope: "TITLE", matchedTerms: ["LLM"] }, { needId: "need-gap", scope: "ABSTRACT", matchedTerms: ["Research Gap"], excerpt: "Gap-specific abstract content" }];
    const row = buildMentorAssessment(mentor, detail, true).rows[0]!;
    expect(row.linked[0]?.source).toBe("PUBLICATION_TITLE");
    expect(row.linked[0]?.scope).toBe("TITLE");
    expect(row.linked[0]?.excerpt).toBeUndefined();
    expect(row.terms).not.toContain("Research Gap");
  });

});
