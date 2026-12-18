// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorCapacity, MentorshipRequest } from "@trend/shared-types";
import { supervisorInvitationVi } from "@/i18n/locales/supervisor-invitation";
import {
  MentorCapacityOverviewCard,
  PendingInvitationCard,
  WithdrawInvitationDialog,
} from "../components/mentor-invitation-lifecycle";
import { academicSupportApi } from "../api/academic-support.api";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => (supervisorInvitationVi as Record<string, string>)[key] ?? key,
    language: "vi",
  }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: Object.assign(
    (selector: (s: { user: { id: string } }) => unknown) => selector({ user: { id: "owner-1" } }),
    { getState: () => ({ user: { id: "owner-1" } }) },
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("../api/academic-support.api", () => ({
  academicSupportApi: {
    respond: vi.fn(),
  },
}));

const sampleRequest = (overrides: Partial<MentorshipRequest> = {}): MentorshipRequest => ({
  kind: "REQUEST",
  id: "req-1",
  projectId: "proj-1",
  direction: "PROJECT_TO_LECTURER",
  status: "PENDING",
  viewer: "SENDER",
  mentorUser: {
    _id: "mentor-1",
    fullName: "TS. Lê Đức Hưng",
    institutionName: "Đại học Công nghệ & Khoa học LumiGap",
  },
  requestedBy: { _id: "owner-1", fullName: "Nguyễn Minh Anh" },
  message: "Nội dung lời mời dài không nên hiển thị trực tiếp trên card.",
  createdAt: "2026-12-01T08:00:00.000Z",
  updatedAt: "2026-12-01T08:00:00.000Z",
  expiresAt: "2026-12-08T08:00:00.000Z",
  emailDelivery: { status: "SENT", sentAt: "2026-12-01T08:01:00.000Z" },
  actions: { accept: false, decline: false, cancel: true, end: false, openProject: false },
  ...overrides,
});

describe("mentor invitation lifecycle UI", () => {
  let root: Root;
  let host: HTMLDivElement;
  let client: QueryClient;

  const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); });
  const renderUi = async (node: React.ReactElement) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>{node}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await tick();
  };
  const findButton = (label: RegExp) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => label.test(b.textContent ?? ""));

  beforeEach(() => {
    vi.clearAllMocks();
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

  it("renders 0/2 active, 1 pending, 1 remaining and enables Invite CTA", async () => {
    const cap: MentorCapacity = { active: 0, pendingOutgoing: 1, used: 1, maximum: 2, remaining: 1, overCapacity: false };
    const onInvite = vi.fn();
    await renderUi(<MentorCapacityOverviewCard capacity={cap} canInvite onInviteClick={onInvite} />);
    expect(host.querySelector('[data-testid="capacity-active-value"]')?.textContent).toBe("0/2");
    expect(host.querySelector('[data-testid="capacity-pending-value"]')?.textContent).toBe("1");
    expect(host.querySelector('[data-testid="capacity-remaining-value"]')?.textContent).toBe("1");
    const btn = findButton(/Mời giảng viên/i)!;
    expect(btn.disabled).toBe(false);
    await act(async () => { btn.click(); });
    expect(onInvite).toHaveBeenCalledTimes(1);
  });

  it("disables Invite CTA with concise notice when capacity is full (1+1)", async () => {
    const capFull: MentorCapacity = { active: 1, pendingOutgoing: 1, used: 2, maximum: 2, remaining: 0, overCapacity: false };
    await renderUi(<MentorCapacityOverviewCard capacity={capFull} canInvite onInviteClick={vi.fn()} />);
    expect(findButton(/Mời giảng viên/i)?.disabled).toBe(true);
    expect(host.textContent).toContain("Đã dùng hết 2 suất");
  });

  it("renders compact pending card without dumping message text and shows honest email delivery statuses", async () => {
    const onView = vi.fn();
    await renderUi(<PendingInvitationCard item={sampleRequest()} onView={onView} onWithdraw={vi.fn()} />);
    expect(host.textContent).toContain("TS. Lê Đức Hưng");
    expect(host.textContent).toContain("Chờ giảng viên phản hồi");
    expect(host.textContent).toContain("01/12/2026");
    expect(host.textContent).toContain("08/12/2026");
    expect(host.textContent).toContain("Email đã gửi");
    expect(host.textContent).not.toContain("Nội dung lời mời dài");
    await act(async () => { findButton(/Xem lời mời/i)!.click(); });
    expect(onView).toHaveBeenCalledTimes(1);

    // Honest non-SENT states & legacy no-deadline
    await renderUi(
      <PendingInvitationCard
        item={sampleRequest({ expiresAt: undefined, emailDelivery: { status: "DISABLED" } })}
        onView={onView}
        onWithdraw={vi.fn()}
      />,
    );
    expect(host.textContent).toContain("Không đặt hạn");
    expect(host.textContent).toContain("Không gửi email");
    expect(host.textContent).not.toContain("Email đã gửi");
  });

  it("allows confirming withdrawal without requiring a reason and refreshes state", async () => {
    const updated = sampleRequest({ status: "CANCELED_BY_PROJECT" });
    vi.mocked(academicSupportApi.respond).mockResolvedValue(updated);
    const onOpenChange = vi.fn();
    const onWithdrawn = vi.fn();

    await renderUi(
      <WithdrawInvitationDialog
        item={sampleRequest()}
        open
        onOpenChange={onOpenChange}
        onWithdrawn={onWithdrawn}
      />,
    );
    expect(document.body.textContent).toContain("Thu hồi lời mời hướng dẫn?");
    expect(findButton(/^Giữ lời mời$/)).toBeDefined();
    const confirmBtn = findButton(/^Xác nhận thu hồi$/)!;
    expect(confirmBtn.disabled).toBe(false);

    await act(async () => { confirmBtn.click(); });
    await tick();
    expect(academicSupportApi.respond).toHaveBeenCalledWith(expect.objectContaining({ id: "req-1" }), "cancel", "");
    expect(onWithdrawn).toHaveBeenCalledWith(updated);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
