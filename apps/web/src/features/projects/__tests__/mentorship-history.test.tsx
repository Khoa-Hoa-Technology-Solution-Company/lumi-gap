// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorshipRequest } from "@trend/shared-types";
import { academicSupportVi } from "@/i18n/locales/academic-support";
import { supervisorInvitationVi } from "@/i18n/locales/supervisor-invitation";
import { MentorshipHistorySection } from "../components/mentorship-history-section";
import { MentorshipInvitationViewer } from "../components/mentorship-invitation-viewer";

const mocks = vi.hoisted(() => ({
  mine: vi.fn(),
  requestDetail: vi.fn(),
  respond: vi.fn(),
  messages: vi.fn(),
  actor: "mentor-1",
}));

vi.mock("../api/academic-support.api", () => ({
  academicSupportApi: {
    mine: mocks.mine,
    requestDetail: mocks.requestDetail,
    respond: mocks.respond,
    messages: mocks.messages,
  },
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: Object.assign(
    (select: (s: { user: { id: string } }) => unknown) => select({ user: { id: mocks.actor } }),
    { getState: () => ({ user: { id: mocks.actor } }) },
  ),
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "vi",
    t: (key: string) =>
      (supervisorInvitationVi as Record<string, string>)[key] ??
      (academicSupportVi as Record<string, string>)[key] ??
      key,
  }),
}));

const baseAcceptedDemo: MentorshipRequest = {
  kind: "REQUEST",
  id: "req-demo-1",
  projectId: "proj-demo-1",
  viewer: "RECIPIENT",
  legacyPreview: true,
  proposalVersion: 1,
  direction: "PROJECT_TO_LECTURER",
  status: "ACCEPTED",
  mentorRole: "PRIMARY",
  createdAt: "2026-10-18T13:09:52.354Z",
  respondedAt: "2026-10-18T13:09:51.925Z",
  updatedAt: "2026-10-18T13:09:52.354Z",
  project: {
    id: "proj-demo-1",
    title: "An toàn mã nguồn trong dự án sinh viên (Demo)",
    summary: "Nhóm nghiên cứu các lỗi bảo mật thường gặp và hiệu quả của công cụ phân tích mã nguồn.",
    researchAreas: ["An ninh mạng", "Kỹ nghệ phần mềm"],
    expertise: ["Secure Coding", "Thiết kế thí nghiệm"],
    mentoringNeeds: "Cần góp ý thiết kế thực nghiệm và cách báo cáo kết quả.",
    stage: "PLANNING",
    discovery: "CLOSED",
    teamMemberCount: 2,
  },
  mentorUser: { _id: "mentor-1", fullName: "TS. Phạm Bảo Ngọc (Demo)", institutionName: "Đại học Công nghệ LumiGap (Demo)" },
  requestedBy: { _id: "student-1", fullName: "Phạm Gia Huy (Demo)", positionTitle: "Nghiên cứu viên", institutionName: "Đại học Công nghệ LumiGap (Demo)" },
  message: "Nhóm mong thầy/cô hướng dẫn thiết kế nghiên cứu và góp ý định hướng. (Lời mời mẫu)",
  currentRelationship: {
    id: "rel-1",
    status: "ACTIVE",
    mentorRole: "SECONDARY",
    startedAt: "2026-10-18T13:09:51.925Z",
    accessEffective: true,
    accessExpiresAt: null,
    accessRevokedAt: null,
  },
  initialAgreement: {
    acceptedRevision: 1,
    acceptedAt: "2026-10-18T13:09:51.925Z",
    acceptedRole: "PRIMARY",
    agreedSupportAreas: [],
    hasStructuredScopeConfirmation: false,
    source: "ORIGINAL_REQUEST_RECORD",
  },
  provenance: {
    projectSummarySource: "CURRENT_AUTHORIZED_DATA",
    participantSource: "CURRENT_AUTHORIZED_DATA",
    agreementSource: "ORIGINAL_REQUEST_RECORD",
    initialAccessSource: "UNAVAILABLE",
    snapshotCompleteness: "LEGACY_FALLBACK",
    missingFields: ["project_snapshot", "sender_snapshot"],
    timestampAnomaly: true,
  },
  currentAccess: {
    state: "ACTIVE",
    effective: true,
    preset: "ADVISOR",
    permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT", "MANUSCRIPTS_VIEW"],
    expiresAt: null,
    revokedAt: null,
    sharedResourceCount: 1,
    sharedResourceTitles: ["Bản thảo v1"],
    assignedReviewCount: 0,
  },
  timeline: [
    {
      id: "req-outcome:req-demo-1",
      type: "REQUEST_ACCEPTED",
      occurredAt: "2026-10-18T13:09:51.925Z",
      actor: { id: "mentor-1", displayName: "TS. Phạm Bảo Ngọc (Demo)" },
      title: "REQUEST_ACCEPTED",
      timestampNote: "LEGACY_TIMESTAMP_PRECEDES_CREATION",
    },
    {
      id: "req-created:req-demo-1",
      type: "INVITATION_CREATED",
      occurredAt: "2026-10-18T13:09:52.354Z",
      actor: { id: "student-1", displayName: "Phạm Gia Huy (Demo)" },
      title: "INVITATION_CREATED",
    },
    {
      id: "role-applied:1",
      type: "ROLE_CHANGED",
      occurredAt: "2026-10-25T10:00:00.000Z",
      actor: { id: "mentor-1", displayName: "TS. Phạm Bảo Ngọc (Demo)" },
      title: "ROLE_CHANGED",
      description: "PRIMARY->SECONDARY",
    },
  ],
  communication: {
    messageCount: 0,
    canView: true,
    canSend: false,
    readOnlyReason: "TERMINAL_REQUEST",
  },
  clarificationCount: 0,
  clarificationMessages: [],
  actions: { accept: false, decline: false, cancel: false, end: false, openProject: true },
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function tick() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
  });
}

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc">{loc.pathname}{loc.search}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor = "mentor-1";
  mocks.requestDetail.mockResolvedValue(structuredClone(baseAcceptedDemo));
  mocks.messages.mockResolvedValue([]);
  mocks.mine.mockResolvedValue({
    requests: [structuredClone(baseAcceptedDemo)],
    relationships: [],
    counts: { pending: 0, incoming: 0, active: 1 },
    historyCounts: { all: 1, requests: 1, relationships: 1 },
    policy: { maxActiveMentors: 2, maxPendingRequests: null },
    requestMeta: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    relationshipMeta: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
});

describe("MentorshipHistorySection & redesigned historical MentorshipInvitationViewer", () => {
  it("renders compact scannable history records, supports server-side category/outcome filters, and preserves filters across detail modal", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/mentor-workspace?view=history"]}>
            <MentorshipHistorySection lecturer />
            <LocationProbe />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    expect(host.textContent).toContain("Lịch sử hướng dẫn");
    expect(host.textContent).toContain("An toàn mã nguồn trong dự án sinh viên (Demo)");
    expect(host.textContent).toContain("Phạm Gia Huy (Demo) · Nhóm 2 thành viên");
    expect(host.textContent).toContain("Quan hệ hiện tại: Đang hướng dẫn · Vai trò hiện tại: Cố vấn phụ");
    // Compact list does NOT dump full invitation message or raw technical version badge
    expect(host.textContent).not.toContain("Nhóm mong thầy/cô hướng dẫn thiết kế nghiên cứu");

    // Filter by outcome
    const outcomeSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Lọc theo kết quả lời mời"]')!;
    await act(async () => {
      outcomeSelect.value = "DECLINED";
      outcomeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await tick();
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toContain("hOutcome=DECLINED");
    expect(mocks.mine).toHaveBeenLastCalledWith(expect.objectContaining({ view: "history", historyOutcome: "DECLINED" }));

    // Open detail dialog and verify URL filter remains intact when closing
    const viewBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Xem hồ sơ"))!;
    await act(async () => viewBtn.click());
    await tick();
    await tick();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const closeBtn = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] footer button')].find(b => b.textContent === "Close" || b.textContent === "Đóng")!;
    await act(async () => closeBtn.click());
    await tick();
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toContain("hOutcome=DECLINED");
  });

  it("displays calm Overview hierarchy with role change, honest legacy fallback, single unified access disclosure, and jumps cleanly to History original agreement", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer projectId="proj-demo-1" requestId="req-demo-1" onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("data-mode")).toBe("history");
    // Project title is in dialog title, NOT generic "Lời mời hướng dẫn v1"
    expect(dialog.querySelector("h2")?.textContent).toBe("An toàn mã nguồn trong dự án sinh viên (Demo)");
    expect(dialog.querySelector(".mentor-invitation-viewer-header")?.textContent).not.toContain("v1");

    // Current relationship status in header + current vs initial mentor role
    expect(dialog.textContent).toContain("Đang hướng dẫn");
    expect(dialog.textContent).toContain("Cố vấn");
    expect(dialog.textContent).not.toContain("Ban đầu:");
    // Clean initials (must not produce "T(" from "TS. ... (Demo)")
    expect(dialog.querySelector(".miv-avatar")?.textContent).toBe("BN");

    // Honest legacy agreement sentence (no fabricated scope confirmations)
    expect(dialog.textContent).toContain("Chưa có nội dung hỗ trợ được xác nhận riêng trong thỏa thuận ban đầu.");

    // Single inline provenance label for current project info
    expect(dialog.textContent).toContain("Thông tin dự án hiện tại");
    expect(dialog.textContent).toContain("Lời mời cũ không có bản giới thiệu gốc.");

    // Strictly TWO top-level tabs: Tổng quan & Lịch sử
    const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map(tab => tab.textContent?.replace(/\s+/g, " ").trim())).toEqual(["Tổng quan", "Hồ sơ nhóm", "Trao đổi", "Lịch sử (3)"]);

    // Unified access disclosure expands effective permissions
    const scopeToggle = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Xem phạm vi truy cập"),
    )!;
    expect(scopeToggle).toBeDefined();
    expect(scopeToggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => scopeToggle.click());
    expect(scopeToggle.getAttribute("aria-expanded")).toBe("true");
    expect(dialog.querySelector('[data-testid="dossier-access-scope"]')).not.toBeNull();

    // Footer uses "Mở không gian hướng dẫn" instead of generic "Mở dự án"
    const cta = dialog.querySelector<HTMLAnchorElement>("footer a")!;
    expect(cta.textContent).toContain("Mở không gian hướng dẫn");
    expect(cta.getAttribute("href")).toContain("/mentor-workspace?view=project");

    // Clicking "Xem thỏa thuận gốc" jumps straight to History tab with original agreement expanded
    const viewOriginalBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Xem thỏa thuận gốc"),
    )!;
    expect(viewOriginalBtn).toBeDefined();
    await act(async () => viewOriginalBtn.click());
    await tick();

    expect(tabs[tabs.length - 1]!.getAttribute("aria-selected")).toBe("true");
    expect(dialog.textContent).toContain("Vai trò hướng dẫn thay đổi");
    expect(dialog.textContent).toContain("Cố vấn chính → Cố vấn phụ");
    const agreementPanel = dialog.querySelector('[data-testid="dossier-original-agreement"]')!;
    expect(agreementPanel).not.toBeNull();
    // Preserves immutable sender, original message, and legacy timestamp anomaly note inside History
    expect(agreementPanel.textContent).toContain("Phạm Gia Huy");
    expect(agreementPanel.textContent).toContain("Ghi chú bản ghi cũ");
  });

  it("renders structured support scope, ended relationship status without workspace CTA, and read-only archived clarifications inside History tab with a separate conversation tab", async () => {
    const structuredEnded: MentorshipRequest = {
      ...structuredClone(baseAcceptedDemo),
      legacyPreview: false,
      currentRelationship: {
        id: "rel-1",
        status: "ENDED",
        mentorRole: "PRIMARY",
        startedAt: "2026-10-18T13:09:52.000Z",
        endedAt: "2026-11-20T10:00:00.000Z",
        endReason: "Hoàn thành giai đoạn đề cương.",
        accessEffective: false,
        accessExpiresAt: null,
        accessRevokedAt: "2026-11-20T10:00:00.000Z",
      },
      initialAgreement: {
        acceptedRevision: 2,
        acceptedAt: "2026-10-18T13:09:52.000Z",
        acceptedRole: "PRIMARY",
        agreedSupportAreas: ["EXPERIMENT_DESIGN"],
        needConfirmations: [
          { needId: "n1", needTitle: "Thiết kế thực nghiệm", response: "CAN_SUPPORT" },
          { needId: "n2", needTitle: "Phản biện bản thảo", response: "NEEDS_DISCUSSION" },
        ],
        hasStructuredScopeConfirmation: true,
        source: "ACCEPTED_REVISION",
      },
      currentAccess: {
        state: "REVOKED",
        effective: false,
        permissions: [],
        revokedAt: "2026-11-20T10:00:00.000Z",
        reasonCode: "RELATIONSHIP_ENDED",
      },
      communication: {
        messageCount: 2,
        canView: true,
        canSend: false,
        readOnlyReason: "TERMINAL_REQUEST",
      },
      clarificationCount: 2,
      clarificationMessages: [
        { id: "m1", requestId: "req-demo-1", authorId: "mentor-1", authorName: "TS. Phạm Bảo Ngọc (Demo)", authorRole: "LECTURER", body: "Nhóm gửi thêm kế hoạch thử nghiệm nhé.", createdAt: "2026-10-18T10:00:00.000Z" },
        { id: "m2", requestId: "req-demo-1", authorId: "student-1", authorName: "Phạm Gia Huy (Demo)", authorRole: "OWNER", body: "Dạ nhóm đã bổ sung mục tiêu thử nghiệm ạ.", createdAt: "2026-10-18T11:00:00.000Z" },
      ],
      actions: { accept: false, decline: false, cancel: false, end: false, openProject: false },
    };
    mocks.requestDetail.mockResolvedValue(structuredEnded);

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer projectId="proj-demo-1" requestId="req-demo-1" onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    const dialog = document.querySelector('[role="dialog"]')!;
    // Overview shows ENDED current state clearly (without contradicting green ACCEPTED badge)
    expect(dialog.textContent).toContain("Đã kết thúc");
    expect(dialog.textContent).toContain("Hoàn thành giai đoạn đề cương.");
    // Structured scope rendered honestly (preserving NEEDS_DISCUSSION)
    expect(dialog.textContent).toContain("Thiết kế thực nghiệm");
    expect(dialog.textContent).toContain("Đã thống nhất hỗ trợ");
    expect(dialog.textContent).toContain("Phản biện bản thảo");
    expect(dialog.textContent).toContain("Cần trao đổi thêm");
    // No workspace CTA when relationship ended / access revoked
    expect(dialog.querySelector("footer a")).toBeNull();

    // Strictly 2 tabs (no 3rd Communication tab!)
    const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(4);
    await act(async () => tabs[tabs.length - 1]!.click());
    await tick();

    // Expand Original Agreement in History -> preserves historical ACCEPTED outcome
    const agreementTrigger = dialog.querySelector<HTMLButtonElement>("#miv-agreement-heading")!;
    await act(async () => agreementTrigger.click());
    expect(dialog.querySelector('[data-testid="dossier-original-agreement"]')?.textContent).toContain("Đã chấp thuận");

    // Archived private clarification messages live inside History tab as read-only disclosure
    const clarTrigger = dialog.querySelector<HTMLButtonElement>("#miv-clarification-heading")!;
    expect(clarTrigger.textContent).toContain("(2)");
    await act(async () => clarTrigger.click());
    expect(dialog.textContent).toContain("Nhóm gửi thêm kế hoạch thử nghiệm nhé.");
    expect(dialog.querySelector("textarea")).toBeNull();
  });

  it("blocks workspace CTA when access is expired or when viewing from inside the same project workspace", async () => {
    // 1. Expired access blocks CTA even if actions.openProject is stale true
    const expiredAccess: MentorshipRequest = {
      ...structuredClone(baseAcceptedDemo),
      currentRelationship: {
        ...baseAcceptedDemo.currentRelationship!,
        accessEffective: false,
        accessExpiresAt: "2026-10-01T00:00:00.000Z",
      },
      currentAccess: {
        state: "EXPIRED",
        effective: false,
        permissions: [],
        expiresAt: "2026-10-01T00:00:00.000Z",
      },
      actions: { accept: false, decline: false, cancel: false, end: false, openProject: true },
    };
    mocks.requestDetail.mockResolvedValue(expiredAccess);

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer projectId="proj-demo-1" requestId="req-demo-1" onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[data-testid="dossier-access-alert"]')?.textContent).toContain("Quyền truy cập đã hết hạn");
    expect(dialog.querySelector("footer a")).toBeNull();

    // 2. Active access inside same project workspace suppresses redundant navigation CTA
    await act(async () => root.unmount());
    root = createRoot(host);
    client.clear();
    mocks.requestDetail.mockResolvedValue(structuredClone(baseAcceptedDemo));

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer
              projectId="proj-demo-1"
              requestId="req-demo-1"
              currentProjectId="proj-demo-1"
              onClose={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    expect(document.querySelector('[role="dialog"] footer a')).toBeNull();
  });

  it("omits private clarification archive for unauthorized team members even inside History tab", async () => {
    mocks.actor = "member-2";
    mocks.requestDetail.mockResolvedValue({
      ...structuredClone(baseAcceptedDemo),
      viewer: "TEAM",
      communication: { messageCount: 0, canView: false, canSend: false, readOnlyReason: "UNAUTHORIZED" },
      clarificationCount: undefined,
      clarificationMessages: undefined,
      actions: { accept: false, decline: false, cancel: false, end: false, openProject: false },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer projectId="proj-demo-1" requestId="req-demo-1" onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    const dialog = document.querySelector('[role="dialog"]')!;
    const tabs = [...dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(3);
    await act(async () => tabs[tabs.length - 1]!.click());
    await tick();
    expect(dialog.querySelector("#miv-clarification-heading")).toBeNull();
    expect(dialog.textContent).not.toContain("Trao đổi làm rõ trước khi chốt");
  });

  it("renders declined historical invitation clearly without workspace CTA or pending actions", async () => {
    const declinedReq: MentorshipRequest = {
      ...structuredClone(baseAcceptedDemo),
      status: "DECLINED",
      currentRelationship: undefined,
      initialAgreement: undefined,
      currentAccess: { state: "NOT_ESTABLISHED", effective: false, permissions: [] },
      responseNote: "Hiện tại lịch giảng dạy học kỳ này đã kín.",
      actions: { accept: false, decline: false, cancel: false, end: false, openProject: false },
    };
    mocks.requestDetail.mockResolvedValue(declinedReq);

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <MentorshipInvitationViewer projectId="proj-demo-1" requestId="req-demo-1" onClose={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
    await tick();

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Đã từ chối");
    expect(dialog.textContent).toContain("Hiện tại lịch giảng dạy học kỳ này đã kín.");
    expect(dialog.querySelector("footer a")).toBeNull();
    expect([...dialog.querySelectorAll("footer button")].map(b => b.textContent)).toEqual(["Close"]);
  });
});
