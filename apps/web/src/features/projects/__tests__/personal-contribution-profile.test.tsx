// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalPersonalContributionsView, PersonalContributionHistoryExport } from "@trend/shared-types";
import { PersonalContributionProfile } from "../components/personal-contribution-profile";

const mocks = vi.hoisted(() => ({
  myHistory: vi.fn(),
  myGlobal: vi.fn(),
  exportMyHistory: vi.fn(),
  exportMyGlobal: vi.fn(),
  save: vi.fn(),
  review: vi.fn(),
  createIntegrityCase: vi.fn(),
  respondIntegrityCase: vi.fn(),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "vi",
    t: (key: string) => key,
  }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../api/contributions.api", () => ({
  contributionsApi: {
    myHistory: mocks.myHistory,
    myGlobal: mocks.myGlobal,
    exportMyHistory: mocks.exportMyHistory,
    exportMyGlobal: mocks.exportMyGlobal,
    save: mocks.save,
    review: mocks.review,
    createIntegrityCase: mocks.createIntegrityCase,
    respondIntegrityCase: mocks.respondIntegrityCase,
  },
}));

const sampleGlobalView: GlobalPersonalContributionsView = {
  userId: "00000000-0000-4000-8000-000000000001",
  userName: "Nguyễn Minh Anh",
  accountRestricted: false,
  summary: {
    recordedWorkCount: 4,
    acknowledgedCount: 1,
    independentConfirmedCount: 1,
    waitingOnOthersCount: 1,
    needsMyResponseCount: 1,
    projectCount: 2,
  },
  projects: [
    {
      projectId: "proj-1",
      title: "AI trong giáo dục đại học",
      membershipStatus: "ACTIVE",
      projectStatus: "ACTIVE",
      projectDeleted: false,
      canViewWorkspace: true,
      canDeclareContribution: true,
      recordCount: 3,
      pendingCount: 1,
      publicationStatus: "under_review",
    },
    {
      projectId: "proj-2",
      title: "Phân tích dữ liệu y tế MRI",
      membershipStatus: "LEFT",
      projectStatus: "ARCHIVED",
      projectDeleted: false,
      canViewWorkspace: false,
      canDeclareContribution: false,
      recordCount: 1,
      pendingCount: 0,
      publicationStatus: null,
    },
  ],
  items: [
    {
      id: "work:w1",
      sourceRecordId: "w1",
      projectId: "proj-1",
      projectTitle: "AI trong giáo dục đại học",
      projectStatus: "ACTIVE",
      projectDeleted: false,
      membershipStatus: "ACTIVE",
      recordKind: "WORK_CONTRIBUTION",
      title: "Xây dựng phương pháp đánh giá học tập thích ứng",
      summary: "Thiết kế mô hình đánh giá và bộ tiêu chí thực nghiệm.",
      outcome: "Đã ban hành bộ tiêu chí đánh giá gồm 4 chỉ số chuẩn hóa.",
      milestoneTitle: "Mốc 2: Thiết kế thực nghiệm",
      contributorName: "Nguyễn Minh Anh",
      recordedByName: "Trần Quốc Bảo",
      category: "CONCEPTUALIZATION_METHODOLOGY",
      workDate: "2026-10-12T00:00:00.000Z",
      createdAt: "2026-10-12T09:00:00.000Z",
      updatedAt: "2026-10-13T10:00:00.000Z",
      roles: ["METHODOLOGY"],
      sourceKind: "TEAM_DECLARED",
      reconciliationState: "PENDING_RESPONSE",
      rawStatus: "SUBMITTED",
      confirmationScope: "NONE",
      confirmedVersion: null,
      version: 1,
      evidenceCount: 2,
      accessibleEvidenceCount: 2,
      evidenceSources: [
        {
          kind: "TASK",
          id: "t1",
          label: "Task thực nghiệm",
          accessible: true,
          relationship: "LINKED_WORKSPACE_ARTIFACT",
          destinationKind: "EXACT_RECORD",
          href: "/projects/proj-1?tab=tasks",
        },
        {
          kind: "MANUSCRIPT",
          id: "m1",
          label: "Bản thảo chính",
          accessible: true,
          relationship: "LINKED_WORKSPACE_ARTIFACT",
          destinationKind: "EXACT_RECORD",
          href: "/projects/proj-1?tab=manuscripts",
        },
      ],
      evidenceAccessRestricted: false,
      acknowledgements: [],
      manuscriptContext: { title: "AI trong giáo dục đại học", publicationStatus: "under_review" },
      needsMyAction: true,
      actionKind: "ACKNOWLEDGE_CONTRIBUTION",
      canViewWorkspace: true,
      canRequestEdit: true,
      canOpenReviewRequest: true,
      privacyRedacted: false,
    },
    {
      id: "advisor:feedback:f1",
      sourceRecordId: "f1",
      projectId: "proj-1",
      projectTitle: "AI trong giáo dục đại học",
      projectStatus: "ACTIVE",
      projectDeleted: false,
      membershipStatus: "ADVISOR",
      recordKind: "ADVISOR_FEEDBACK",
      title: "Góp ý hướng dẫn nghiên cứu",
      summary: "alo mấy thằng em",
      outcome: null,
      contributorName: "Nguyễn Minh Anh",
      recordedByName: "Nguyễn Minh Anh",
      category: "WRITING_REVISION",
      workDate: "2026-11-25T00:00:00.000Z",
      createdAt: "2026-11-25T09:00:00.000Z",
      roles: [],
      suggestedRoles: ["SUPERVISION"],
      sourceKind: "MENTOR_RECORDED",
      reconciliationState: "RECORDED",
      rawStatus: "PENDING",
      confirmationScope: "NONE",
      version: 2,
      evidenceCount: 1,
      accessibleEvidenceCount: 1,
      evidenceSources: [
        {
          kind: "MENTOR_FEEDBACK",
          id: "f1",
          label: "Góp ý hướng dẫn (kênh cố vấn)",
          accessible: true,
          versionLabel: "v2",
          recordedAt: "2026-11-25T09:00:00.000Z",
          relationship: "RELATED_CONVERSATION",
          destinationKind: "RELATED_CONVERSATION",
          href: "/mentor-workspace?view=project&projectId=proj-1&tab=chat&channel=mentors&feedbackId=f1",
        },
      ],
      advisorFeedbackContext: {
        kind: "MESSAGE",
        status: "PENDING",
        shareTitle: null,
        resultingRevisionRef: null,
        response: null,
      },
      evidenceAccessRestricted: false,
      acknowledgements: [],
      waitingOnOthers: true,
      needsMyAction: false,
      canViewWorkspace: true,
      canRequestEdit: false,
      canOpenReviewRequest: true,
      privacyRedacted: false,
    },
    {
      id: "review:r1",
      sourceRecordId: "r1",
      projectId: "proj-1",
      projectTitle: "AI trong giáo dục đại học",
      projectStatus: "ACTIVE",
      projectDeleted: false,
      membershipStatus: "ADVISOR",
      recordKind: "ACADEMIC_REVIEW",
      title: "Phản biện bản thảo · Vòng 1",
      summary: "Cần bổ sung thử nghiệm độ nhạy.",
      outcome: "Đề nghị chỉnh sửa nhỏ",
      contributorName: "Nguyễn Minh Anh",
      category: "WRITING_REVISION",
      workDate: "2026-11-25T12:00:00.000Z",
      roles: [],
      suggestedRoles: ["WRITING_REVIEW_EDITING"],
      sourceKind: "SYSTEM_RECORDED",
      reconciliationState: "RECORDED",
      rawStatus: "SUBMITTED",
      confirmationScope: "NONE",
      version: 1,
      evidenceCount: 2,
      accessibleEvidenceCount: 2,
      evidenceSources: [
        {
          kind: "HUMAN_REVIEW",
          id: "r1",
          label: "Bản ghi phản biện học thuật · Vòng 1",
          versionLabel: "Bản thảo v1",
          roundLabel: "Vòng 1",
          accessible: true,
          relationship: "PRIMARY_SOURCE",
          destinationKind: "EXACT_REVIEW",
          href: "/mentor-workspace?view=review-request&requestId=rr-1&round=1",
        },
        {
          kind: "SUBMISSION_REVISION",
          id: "sr-1",
          label: "Bản thảo AI (v1)",
          versionLabel: "v1",
          accessible: true,
          relationship: "REVIEWED_REVISION",
          destinationKind: "EXACT_REVIEW",
          href: "/mentor-workspace?view=review-request&requestId=rr-1&round=1",
        },
      ],
      evidenceAccessRestricted: false,
      acknowledgements: [],
      manuscriptContext: { title: "Bản thảo AI", publicationStatus: "under_review" },
      reviewContext: {
        assignmentId: "asg-1",
        reviewRequestId: "rr-1",
        submissionId: "sub-1",
        revisionId: "sr-1",
        revisionNumber: 1,
        roundNumber: 1,
        overallAssessment: "MINOR_REVISION",
        reviewStatus: "SUBMITTED",
        commentExcerpt: "Cần bổ sung thử nghiệm độ nhạy.",
        submittedAt: "2026-11-25T12:00:00.000Z",
      },
      needsMyAction: false,
      canViewWorkspace: true,
      canRequestEdit: false,
      canOpenReviewRequest: true,
      privacyRedacted: false,
    },
    {
      id: "work:w2",
      sourceRecordId: "w2",
      projectId: "proj-2",
      projectTitle: "Phân tích dữ liệu y tế MRI",
      projectStatus: "ARCHIVED",
      projectDeleted: false,
      membershipStatus: "LEFT",
      recordKind: "WORK_CONTRIBUTION",
      title: "Tiền xử lý tập dữ liệu ảnh MRI",
      summary: "Chuẩn hóa dữ liệu đầu vào và loại nhiễu ảnh.",
      outcome: "Giảm nhiễu nhãn xuống dưới 2%.",
      category: "LITERATURE_DATA",
      workDate: "2026-09-01T00:00:00.000Z",
      roles: ["DATA_CURATION"],
      sourceKind: "SELF_DECLARED",
      reconciliationState: "ACKNOWLEDGED",
      rawStatus: "ACCEPTED",
      confirmationScope: "INDEPENDENT_PEER",
      confirmedVersion: 1,
      version: 1,
      evidenceCount: 1,
      accessibleEvidenceCount: 0,
      evidenceSources: [
        {
          kind: "TASK",
          id: "t2",
          label: "Task dữ liệu",
          accessible: false,
          relationship: "LINKED_WORKSPACE_ARTIFACT",
          destinationKind: "METADATA_ONLY",
        },
      ],
      evidenceAccessRestricted: true,
      acknowledgements: [
        {
          userId: "peer-1",
          name: "PGS. Trần Minh Quân",
          decision: "ACCEPT",
          scope: "INDEPENDENT_PEER",
          version: 1,
          note: "Đã kiểm chứng kết quả tiền xử lý.",
          createdAt: "2026-09-05T00:00:00.000Z",
        },
      ],
      needsMyAction: false,
      canViewWorkspace: false,
      canRequestEdit: false,
      canOpenReviewRequest: true,
      privacyRedacted: true,
    },
  ],
  cases: [
    {
      id: "case-1",
      projectId: "proj-2",
      projectTitle: "Phân tích dữ liệu y tế MRI",
      kind: "CONTRIBUTION_DISPUTE",
      status: "UNDER_REVIEW",
      title: "Làm rõ vai trò xử lý dữ liệu trước khi rời nhóm",
      myRole: "REPORTER",
      targetKind: "WORK_CONTRIBUTION",
      targetId: "w2",
      resolutionSummary: null,
      createdAt: "2026-10-20T00:00:00.000Z",
      updatedAt: "2026-10-21T00:00:00.000Z",
    },
  ],
  attributionLimitations: [
    "Các công việc thực hiện ngoài LumiGap chỉ xuất hiện khi được khai báo kèm minh chứng.",
  ],
  meta: { page: 1, pageSize: 50, total: 4, totalPages: 1, hasNext: false },
  generatedAt: "2026-11-25T10:00:00.000Z",
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function renderProfile(props: { scope: "project" | "global"; projectId?: string }) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <PersonalContributionProfile {...props} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  mocks.myGlobal.mockResolvedValue(sampleGlobalView);
  mocks.review.mockResolvedValue({});
  mocks.save.mockResolvedValue({});
  mocks.exportMyGlobal.mockResolvedValue(sampleGlobalView);
  mocks.createIntegrityCase.mockResolvedValue({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  vi.unstubAllGlobals();
});

describe("PersonalContributionProfile", () => {
  it("renders calm Research Contribution Portfolio with compact summary strip, clear status tabs, and non-duplicated rows", async () => {
    await renderProfile({ scope: "global" });

    expect(host.textContent).toContain("Đóng góp của tôi");
    expect(host.textContent).toContain("Hồ sơ công lao và minh chứng nghiên cứu.");
    expect(host.textContent).toContain("Tổng bản ghi");
    expect(host.textContent).toContain("Đóng góp đã xác nhận");
    expect(host.textContent).toContain("Mục cần bạn phản hồi");
    expect(host.textContent).toContain("Xây dựng phương pháp đánh giá học tập thích ứng");
    expect(host.textContent).toContain("Góp ý hướng dẫn nghiên cứu");
    expect(host.textContent).toContain("Phản biện bản thảo · Vòng 1");
    expect(host.textContent).toContain("Tiền xử lý tập dữ liệu ảnh MRI");
    expect(host.textContent).toContain("Yêu cầu xem xét liên quan đến bạn");

    // Non-overlapping status tabs (no redundant status select dropdown)
    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map(b => b.textContent?.replace(/\d+$/, "").trim())).toEqual([
      "Tất cả",
      "Chờ xác nhận",
      "Đã xác nhận",
      "Cần phản hồi",
      "Lưu trữ",
    ]);
    expect(host.querySelector('select[aria-label="Trạng thái đối soát"]')).toBeNull();
  });

  it("filters to 'Cần phản hồi' and displays reported outcome, milestone, and inline acknowledgement in detail drawer", async () => {
    await renderProfile({ scope: "global" });

    const pendingTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(btn =>
      btn.textContent?.includes("Cần phản hồi"),
    )!;
    await act(async () => pendingTab.click());

    expect(host.querySelectorAll(".pcp-row")).toHaveLength(1);
    const rowBtn = host.querySelector<HTMLButtonElement>(".pcp-row-trigger")!;
    await act(async () => rowBtn.click());

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("Đã ban hành bộ tiêu chí đánh giá gồm 4 chỉ số chuẩn hóa.");
    expect(bodyText).toContain("Mốc 2: Thiết kế thực nghiệm");
    expect(bodyText).toContain("Methodology (Xây dựng phương pháp)");

    const confirmBtn = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(btn =>
      btn.textContent?.includes("Xác nhận thông tin về tôi"),
    )!;
    await act(async () => confirmBtn.click());

    expect(mocks.review).toHaveBeenCalledWith("proj-1", "w1", {
      expectedVersion: 1,
      decision: "ACKNOWLEDGE",
      note: "",
    });
  });

  it("preserves short advisor feedback unmodified, labels conversation destination honestly, explains missing confirmers, and allows supplementing", async () => {
    await renderProfile({ scope: "global" });

    const fbBtn = [...host.querySelectorAll<HTMLButtonElement>(".pcp-row-trigger")].find(btn =>
      btn.textContent?.includes("Góp ý hướng dẫn nghiên cứu"),
    )!;
    await act(async () => fbBtn.click());

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("alo mấy thằng em");
    expect(bodyText).toContain("Chưa có kết quả áp dụng được ghi nhận.");
    expect(bodyText).toContain("Mở cuộc trao đổi liên quan");
    expect(bodyText).toContain("Vai trò CRediT gợi ý tự động");
    expect(bodyText).toContain("Hệ thống không tự hiển thị danh tính người xác nhận");

    // Clicking supplement opens declaration dialog with source preserved
    const supplementBtn = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(btn =>
      btn.textContent?.includes("Bổ sung đóng góp từ hoạt động này"),
    )!;
    await act(async () => supplementBtn.click());
    expect(document.body.textContent).toContain("Based on an existing research activity.");
    expect(document.querySelectorAll('.contribution-role-chips li')).toHaveLength(0);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it("displays structured academic review details and exact review link without fabricating confirmation", async () => {
    await renderProfile({ scope: "global" });

    const reviewBtn = [...host.querySelectorAll<HTMLButtonElement>(".pcp-row-trigger")].find(btn =>
      btn.textContent?.includes("Phản biện bản thảo · Vòng 1"),
    )!;
    await act(async () => reviewBtn.click());

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("Chi tiết vòng phản biện học thuật");
    expect(bodyText).toContain("Vòng 1 · v1");
    expect(bodyText).toContain("Cần chỉnh sửa nhỏ");
    expect(bodyText).toContain("Mở bản phản biện");
    expect(bodyText).toContain("không tự động thiết lập quyền tác giả");
  });

  it("displays restricted-evidence explanation and independent confirmation actor for departed member record without leaking files", async () => {
    await renderProfile({ scope: "global" });

    const mriBtn = [...host.querySelectorAll<HTMLButtonElement>(".pcp-row-trigger")].find(btn =>
      btn.textContent?.includes("Tiền xử lý tập dữ liệu ảnh MRI"),
    )!;
    await act(async () => mriBtn.click());

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain(
      "Minh chứng gốc không còn thuộc phạm vi truy cập của bạn. Hồ sơ ghi nhận công việc vẫn được bảo toàn.",
    );
    expect(bodyText).toContain("PGS. Trần Minh Quân");
    expect(bodyText).toContain("Xác nhận độc lập");
  });

  it("supports choosing CONFIRMED_ONLY vs FULL_HISTORY in export dialog", async () => {
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    await renderProfile({ scope: "global" });
    const exportBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Xuất hồ sơ"),
    )!;
    await act(async () => exportBtn.click());

    const confirmedRadio = document.body.querySelector<HTMLInputElement>(
      'input[name="exportScope"][value="CONFIRMED_ONLY"]',
    )!;
    await act(async () => confirmedRadio.click());

    const downloadBtn = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Tải tệp JSON"),
    )!;
    await act(async () => downloadBtn.click());

    expect(mocks.exportMyGlobal).toHaveBeenCalledWith({ exportScope: "CONFIRMED_ONLY" });
  });

  it("renders honest error state with retry instead of fake zeros when API fails", async () => {
    mocks.myGlobal.mockRejectedValueOnce(new Error("Network error"));
    await renderProfile({ scope: "global" });

    expect(host.textContent).toContain("Chưa thể tải hồ sơ đóng góp. Vui lòng thử lại.");
    expect(host.querySelector(".pcp-summary-strip")).toBeNull();
  });

  it("preserves history and allows an attribution request without an existing contribution record",  async () => {
    const deletedProjectHistory: PersonalContributionHistoryExport = {
      schemaVersion: "LUMIGAP_CONTRIBUTION_EVIDENCE_V1",
      projectId: "proj-del",
      projectTitle: "Dự án đã lưu trữ và gỡ bỏ",
      projectStatus: "DELETED",
      projectDeleted: true,
      canViewWorkspace: false,
      canDeclareInProject: false,
      canFileReviewRequest: true,
      userId: "user-1",
      userName: "Trần An",
      membershipStatus: "ADVISOR",
      mentorships: [{ status: "ENDED_EARLY", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-06-01T00:00:00Z" }],
      membershipIntervals: [{ joinedAt: "2026-01-01T00:00:00Z", leftAt: "2026-06-01T00:00:00Z" }],
      workContributions: [],
      allocations: [],
      advisorContributions: [],
      unifiedRecords: [],
      integrityCases: [],
      privacyRedacted: true,
      generatedAt: "2026-11-25T10:00:00.000Z",
      integrityDigestSha256: "abc123",
    };
    mocks.myHistory.mockResolvedValue(deletedProjectHistory);
    await renderProfile({ scope: "project", projectId: "proj-del" });

    expect(host.textContent).toContain("hồ sơ ghi nhận công lao cá nhân của bạn vẫn được bảo toàn");
    expect(host.textContent).toContain("Hướng dẫn kết thúc sớm");
    const action = [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === "Yêu cầu xem xét ghi nhận");
    expect(action).toBeDefined();
    await act(async () => action?.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain(deletedProjectHistory.projectTitle);
    expect(dialog.querySelector('option[value="FALSE_ATTRIBUTION"]')).not.toBeNull();
  });
});
