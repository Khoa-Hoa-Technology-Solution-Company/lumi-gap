// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectMembersTab } from "../components/project-members-tab";
import { getNotificationDestination } from "@/features/notifications/utils/notification-destination";

const mocks = vi.hoisted(() => ({
  removeMember: vi.fn(),
  memberOffboardingImpact: vi.fn(),
  memberHistory: vi.fn(),
  cancelInvitation: vi.fn(),
  resendInvitation: vi.fn(),
  transferOwnership: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("../api/projects.api", () => ({ projectsApi: mocks }));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "owner-1" } }),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.memberOffboardingImpact.mockResolvedValue({
    unfinishedTasks: 3,
    activeScreeningAssignments: 2,
    pendingContributionAcknowledgements: 1,
    manuscriptAttributions: 1,
    openDisputes: 0,
  });
  mocks.memberHistory.mockResolvedValue({
    items: [
      {
        userId: "former-1",
        fullName: "Tran Van Cuu",
        status: "LEFT",
        joinedAt: "2026-09-01T00:00:00Z",
        endedAt: "2026-11-01T00:00:00Z",
        periods: [{ joinedAt: "2026-09-01T00:00:00Z", leftAt: "2026-11-01T00:00:00Z" }],
      },
      {
        userId: "former-2",
        fullName: "Le Thi Cu",
        status: "REMOVED",
        joinedAt: "2026-09-10T00:00:00Z",
        endedAt: "2026-11-15T00:00:00Z",
        periods: [{ joinedAt: "2026-09-10T00:00:00Z", leftAt: "2026-11-15T00:00:00Z" }],
      },
    ],
  });
  mocks.removeMember.mockResolvedValue({
    _id: "proj-1",
    offboardingSummary: { alreadyEnded: false, unassignedTaskCount: 3, revokedScreeningCount: 2 },
  });

  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Collaboration Offboarding UI & Notification Routing", () => {
  it("keeps former members out of the active roster and displays them in collapsible Lịch sử thành viên with neutral LEFT vs REMOVED labels", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ProjectMembersTab
              projectId="proj-1"
              projectTitle="AI Healthcare"
              ownerId="owner-1"
              currentUserId="owner-1"
              pendingInvitations={[]}
              members={[
                { targetKind: "User", targetId: { _id: "owner-1", fullName: "Nguyen Chu Nhiem", email: "owner@test.dev" }, role: "OWNER", status: "ACTIVE" } as never,
                { targetKind: "User", targetId: { _id: "member-1", fullName: "Pham Thanh Vien", email: "member@test.dev" }, role: "MEMBER", status: "ACTIVE" } as never,
              ]}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await settle();

    // Active list must NOT mix former members before expanding history
    expect(container.textContent).toContain("Pham Thanh Vien");
    expect(container.textContent).not.toContain("Tran Van Cuu");
    expect(mocks.memberHistory).not.toHaveBeenCalled();

    // Expanding Lịch sử thành viên loads former members with neutral labels
    const historyBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Lịch sử thành viên"))!;
    await act(async () => historyBtn.click());
    await settle();

    expect(mocks.memberHistory).toHaveBeenCalledWith("proj-1");
    expect(container.textContent).toContain("Tran Van Cuu");
    expect(container.textContent).toContain("Đã rời nhóm");
    expect(container.textContent).toContain("Le Thi Cu");
    expect(container.textContent).toContain("Đã kết thúc cộng tác");
  });

  it("routes offboarding notifications to non-member-safe destinations instead of dead project workspace URLs", () => {
    expect(
      getNotificationDestination(
        { type: "PROJECT_MEMBER_REMOVED", targetKind: "project", targetId: "proj-1" },
        false,
      ),
    ).toBe("/academics/contributions");

    expect(
      getNotificationDestination(
        { type: "PROJECT_MEMBER_LEFT", targetKind: "project", targetId: "proj-1" },
        false,
      ),
    ).toBe("/projects/proj-1?tab=tasks&assignee=unassigned");

    expect(
      getNotificationDestination(
        { type: "MENTOR_ACCESS_REVOKED", targetKind: "project", targetId: "proj-1" },
        false,
      ),
    ).toBe("/academics/contributions");

    expect(
      getNotificationDestination(
        {
          type: "MANUSCRIPT_ATTRIBUTION_REQUEST",
          targetKind: "project",
          targetId: "proj-1",
          manuscriptId: "ms-1",
          manuscriptSnapshotId: "snap-1",
        },
        false,
      ),
    ).toBe("/projects/proj-1/manuscripts/ms-1/attribution/snap-1");
  });
});
