// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type {
  AdminUserDetail,
  AdminUserItem,
  AdminUserSessionsResponse,
  AdminUserSummary,
  User,
} from "@trend/shared-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "@/pages/admin/users";

const apiMocks = vi.hoisted(() => ({
  list: vi.fn(),
  summary: vi.fn(),
  detail: vi.fn(),
  sessions: vi.fn(),
  auditLogs: vi.fn(),
  create: vi.fn(),
  inviteAdmin: vi.fn(),
  resendInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
  confirmAdminInvitation: vi.fn(),
  update: vi.fn(),
  updateRole: vi.fn(),
  updateStatus: vi.fn(),
  revokeSessions: vi.fn(),
  revokeSession: vi.fn(),
  requestEmailChange: vi.fn(),
  sendPasswordReset: vi.fn(),
  sendEmailVerification: vi.fn(),
}));

const authMocks = vi.hoisted(() => ({
  currentUser: {
    id: "admin-1",
    email: "admin@lumigap.io.vn",
    fullName: "Platform Admin",
    role: "admin",
    systemRole: "ADMIN",
    accountStatus: "ACTIVE",
    onboarding: { completed: true },
    emailVerifiedAt: "2026-12-01T00:00:00.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  } as User,
  language: "vi" as "vi" | "en",
}));

vi.mock("@/features/admin/api/admin-users.api", () => ({
  adminUsersApi: apiMocks,
}));

vi.mock("@/features/auth", async () => {
  const actual = await vi.importActual<typeof import("@/features/auth")>("@/features/auth");
  return {
    ...actual,
    useCurrentUser: () => ({ data: { user: authMocks.currentUser }, isLoading: false }),
  };
});

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: authMocks.language,
    t: (key: string) => key,
    setLanguage: vi.fn(),
  }),
}));

const sampleSummary: AdminUserSummary = {
  total: 24,
  active: 21,
  suspended: 2,
  disabled: 1,
  unverifiedEmail: 3,
  pendingInvitations: 2,
  pendingAdminConfirmations: 1,
  byRole: { USER: 22, ADMIN: 2 },
  byAcademicRole: { STUDENT: 10, LECTURER: 6, RESEARCHER: 5, UNSPECIFIED: 3 },
};

const sampleUser: AdminUserItem = {
  id: "user-123",
  email: "researcher@fpt.edu.vn",
  fullName: "Nguyễn Minh Anh",
  role: "USER",
  accountStatus: "ACTIVE",
  isActive: true,
  institution: "FPT University",
  academicRole: "LECTURER",
  verificationStatus: "VERIFIED",
  emailVerifiedAt: "2026-12-01T08:00:00.000Z",
  lastLoginAt: "2026-12-04T09:00:00.000Z",
  createdAt: "2026-11-10T08:00:00.000Z",
  updatedAt: "2026-12-04T09:00:00.000Z",
  activationState: "AWAITING_ADMIN_CONFIRMATION",
  invitationStatus: "AWAITING_ADMIN_CONFIRMATION",
  invitationIntendedRole: "ADMIN",
  invitationDeliveryStatus: "SENT",
  hasPendingEmailChange: false,
};

const sampleDetail: AdminUserDetail = {
  ...sampleUser,
  activationState: "AWAITING_ADMIN_CONFIRMATION",
  authenticationMethods: ["PASSWORD"],
  emails: [
    {
      email: "researcher@fpt.edu.vn",
      isPrimary: true,
      purpose: "ACCOUNT",
      verifiedAt: "2026-12-01T08:00:00.000Z",
    },
  ],
  invitation: {
    id: "inv-1",
    email: "researcher@fpt.edu.vn",
    intendedRole: "ADMIN",
    status: "AWAITING_ADMIN_CONFIRMATION",
    deliveryStatus: "SENT",
    createdAt: "2026-12-03T10:00:00.000Z",
    consumedAt: "2026-12-03T11:00:00.000Z",
    lastSentAt: "2026-12-03T10:00:00.000Z",
  },
  pendingEmailChange: null,
  sessionSummary: {
    activeSessionCount: 12,
    totalSessionCount: 15,
    lastLoginAt: "2026-12-04T09:00:00.000Z",
    latestSessionStartedAt: "2026-12-04T09:00:00.000Z",
    latestSessionDevice: "Chrome · Windows",
  },
  activeSessions: [],
  points: 0,
  credits: 100,
  penaltyPoints: 0,
  capabilities: ["BASIC_RESEARCH"],
  recentActivity: [],
  researchActivity: {
    ownedProjects: 3,
    memberProjects: 1,
    activeMentorships: 2,
    reviewAssignments: 4,
    aiRuns: 5,
    failedAiRuns: 0,
  },
};

const sampleSessions: AdminUserSessionsResponse = {
  summary: sampleDetail.sessionSummary,
  data: [
    {
      id: "fam-1",
      status: "ACTIVE",
      device: "Desktop",
      browser: "Chrome",
      os: "Windows",
      ipAddress: "203.0.x.x",
      startedAt: "2026-12-04T09:00:00.000Z",
      lastUsedAt: "2026-12-04T10:00:00.000Z",
      expiresAt: "2026-12-18T09:00:00.000Z",
      rotationCount: 3,
      createdAt: "2026-12-04T09:00:00.000Z",
    },
  ],
  meta: { total: 12, page: 1, pageSize: 10, totalPages: 2 },
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function tick(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mount(initialPath = "/admin/users") {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[initialPath]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/admin/users" element={<AdminUsersPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await tick();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  authMocks.language = "vi";

  apiMocks.summary.mockResolvedValue(sampleSummary);
  apiMocks.list.mockResolvedValue({
    data: [sampleUser],
    meta: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
  });
  apiMocks.detail.mockResolvedValue(sampleDetail);
  apiMocks.sessions.mockResolvedValue(sampleSessions);
  apiMocks.auditLogs.mockResolvedValue({
    data: [],
    meta: { total: 0, page: 1, pageSize: 15, totalPages: 1 },
  });

  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
});

describe("AdminUsersPage & User Detail Sheet", () => {
  it("renders summary KPIs, pending admin confirmation banner, and Vietnamese user rows without raw enum leakage", async () => {
    await mount("/admin/users");

    expect(host.textContent).toContain("Nguyễn Minh Anh");
    expect(host.textContent).toContain("researcher@fpt.edu.vn");
    expect(host.textContent).toContain("Có 1 lời mời quản trị viên đã kích hoạt và đang chờ xác nhận nâng quyền");
    expect(host.textContent).toContain("Chờ xác nhận ADMIN");
    expect(host.textContent).not.toContain("AWAITING_ADMIN_CONFIRMATION");
  });

  it("deep-links directly to the Sessions tab via ?userId=&tab=sessions and shows accurate logical counts (>10)", async () => {
    await mount("/admin/users?userId=user-123&tab=sessions");
    await tick(60);

    expect(apiMocks.detail).toHaveBeenCalledWith("user-123");
    expect(apiMocks.sessions).toHaveBeenCalled();

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("Tổng quan");
    expect(bodyText).toContain("Hồ sơ học thuật");
    expect(bodyText).toContain("Quyền & bảo mật");
    expect(bodyText).toContain("Phiên đăng nhập");
    expect(bodyText).toContain("Nhật ký");
    expect(bodyText).toContain("12");
    expect(bodyText).toContain("Chrome");
    expect(bodyText).toContain("203.0.x.x");
  });

  it("shows a truthful error panel on the Sessions tab instead of faking 0 sessions when loading fails", async () => {
    apiMocks.sessions.mockRejectedValueOnce(new Error("Database temporarily unreachable"));

    await mount("/admin/users?userId=user-123&tab=sessions");
    await tick(60);

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("Không thể tải danh sách phiên đăng nhập");
  });

  it("shows a truthful error panel when users list query fails instead of empty state", async () => {
    apiMocks.list.mockRejectedValueOnce(new Error("Service unavailable"));

    await mount("/admin/users");
    await tick(50);

    expect(host.textContent).toContain("Không thể tải danh sách người dùng");
  });
});
