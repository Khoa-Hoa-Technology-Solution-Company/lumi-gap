// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MentorDiscoverySettings } from "../components/mentor-discovery-settings";

const mocks = vi.hoisted(() => ({ settings: vi.fn(), previewTeamDossier: vi.fn().mockResolvedValue({ team: { teamMemberCount: 2, consentedMembers: [] } }), saveSettings: vi.fn(), myProfileConsent: vi.fn().mockResolvedValue({ shared: false, profileVisibility: "PUBLIC" }), updateMyProfileConsent: vi.fn() }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: mocks }));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { academicOnboardingOptions: async () => ({ researchAreas: [] }) } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "owner" } }), { getState: () => ({ user: { id: "owner" } }) }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("../components/research-area-select", () => ({ ResearchAreaSelect: () => null }));
vi.mock("../components/workspace-common", () => ({ useUnsavedWorkspace: () => {}, canLeaveWorkspace: async () => true }));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMocks }));
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => { await cleanup?.(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("retains dirty mentor preferences and their original version after a background refetch fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const settings = { id: "project", title: "Study", summary: "Original safe project summary", discovery: "CLOSED", expertise: [], researchAreas: [], mentoringNeeds: "", stage: "ACTIVE", version: 1 };
  mocks.settings.mockResolvedValue(settings); mocks.saveSettings.mockResolvedValue({ ...settings, mentoringNeeds: "Keep these experiment details", version: 2 });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" startEditing /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  const press = async (label: string) => { await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === label)!.click()); };
  await press("Tiếp tục");
  const needs = host.querySelector<HTMLTextAreaElement>('textarea[id$="-needs"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(needs, "Keep these experiment details"); needs.dispatchEvent(new Event("input", { bubbles: true })); });
  mocks.settings.mockRejectedValue(new Error("Background connection interrupted"));
  await act(async () => { await client.invalidateQueries({ queryKey: ["academic-support", "owner", "discovery-settings", "project"] }); });
  expect(host.querySelector<HTMLTextAreaElement>('textarea[id$="-needs"]')).toBe(needs);
  expect(needs.value).toBe("Keep these experiment details");
  await press("Tiếp tục");
  await press("Lưu nháp");
  expect(mocks.saveSettings).toHaveBeenCalledWith("project", expect.objectContaining({ discovery: "CLOSED", mentoringNeeds: "Keep these experiment details", expectedVersion: 1 }));
});

it("shows only authorized academic profiles and refreshes consent independently of the project version", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const roster = [{ userId: "owner", fullName: "Owner visible internally", role: "OWNER", consented: true, profileVisibility: "PRIVATE", effectiveVisibleToLecturers: false }, { userId: "other", fullName: "Other member visible internally", role: "MEMBER", consented: false, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: false }];
  const settings = { id: "project", title: "Study", summary: "Safe research summary", discovery: "CLOSED", expertise: [], researchAreas: [], mentoringNeeds: "", stage: "ACTIVE", version: 1, memberConsentSummary: { totalMembers: 2, consentedCount: 0, members: roster } };
  mocks.settings.mockResolvedValue(settings);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(host.textContent).toContain("2 thành viên");
  expect(host.textContent).not.toContain("hồ sơ đã đồng ý chia sẻ");
  expect(host.textContent).not.toContain("Other member visible internally");
  expect(host.textContent).toContain("Hồ sơ học thuật của bạn đang ở chế độ Riêng tư");
  const privacyLink = host.querySelector('a[href="/settings/security#academic-profile-visibility"]');
  expect(privacyLink?.textContent).toContain("Mở cài đặt để bật công khai");
  expect(privacyLink?.getAttribute("target")).toBe("_blank");
  expect(mocks.myProfileConsent).not.toHaveBeenCalled();
  mocks.previewTeamDossier.mockResolvedValue({ team: { teamMemberCount: 2, consentedMembers: [
    { userId: "other", fullName: "Approved academic profile", projectRole: "MEMBER", skills: [], researchInterests: [], featuredWorks: [] },
  ] } });
  await act(async () => { await client.invalidateQueries({ queryKey: ["academic-support", "owner", "team-dossier", "owner-preview", "project"] }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(mocks.updateMyProfileConsent).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Approved academic profile");
  expect(host.textContent).not.toContain("Owner visible internally");
  expect(host.textContent).toContain("Hồ sơ học thuật của thành viên");
});

it("clearly warns and labels as hidden draft when introduction is placeholder text, and publishes once valid", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const initial = { id: "project", title: "12", summary: "", discovery: "CLOSED", expertise: [], researchAreas: [], mentoringNeeds: "", stage: "PLANNING", version: 1 };
  mocks.settings.mockResolvedValue(initial);
  mocks.saveSettings
    .mockResolvedValueOnce({ ...initial, summary: "121221121212", discovery: "CLOSED", version: 2 })
    .mockResolvedValueOnce({ ...initial, summary: "Nhóm nghiên cứu AI hỗ trợ phân tích tài liệu khoa học", discovery: "SEEKING_MENTOR", version: 3 });

  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" startEditing /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  const setTextarea = async (selector: string, value: string) => {
    const el = host.querySelector<HTMLTextAreaElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const findButton = (label: string) => [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === label);
  const press = async (label: string) => { await act(async () => { findButton(label)!.click(); }); };

  await setTextarea('textarea[id$="-summary"]', "121221121212");
  expect(host.textContent).toContain("chỉ gồm số hoặc bị lặp");

  await press("Tiếp tục");
  await press("Tiếp tục");

  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Hồ sơ chưa thể hiển thị với giảng viên");
  expect(findButton("Quay lại sửa giới thiệu")).toBeDefined();
  expect(findButton("Lưu nháp (chưa hiển thị)")).toBeDefined();
  expect(findButton("Lưu nháp")).toBeUndefined();

  await press("Lưu nháp (chưa hiển thị)");
  expect(mocks.saveSettings).toHaveBeenNthCalledWith(1, "project", expect.objectContaining({ discovery: "CLOSED", summary: "121221121212" }));
  expect(toastMocks.warning).toHaveBeenCalledWith(expect.stringContaining("hồ sơ vẫn đang ẩn"));

  // Read-only view clearly explains hidden state and lets user edit to publish
  expect(host.textContent).toContain("Đang ẩn khỏi khám phá");
  await press("Sửa để bật hiển thị");
  await setTextarea('textarea[id$="-summary"]', "Nhóm nghiên cứu AI hỗ trợ phân tích tài liệu khoa học");
  await press("Tiếp tục");
  await press("Tiếp tục");

  expect(findButton("Lưu và mở tìm cố vấn")).toBeDefined();
  expect(host.textContent).toContain("Hồ sơ đã đạt yêu cầu");

  await press("Lưu và mở tìm cố vấn");
  expect(mocks.saveSettings).toHaveBeenNthCalledWith(2, "project", expect.objectContaining({ discovery: "SEEKING_MENTOR", summary: "Nhóm nghiên cứu AI hỗ trợ phân tích tài liệu khoa học" }));
  expect(toastMocks.success).toHaveBeenCalledWith("Đã hiển thị hồ sơ tìm cố vấn");
});

it("lets owner publish a valid hidden profile in one click from read-only view", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const initial = { id: "project", title: "LumiGap", summary: "Nhóm nghiên cứu hệ thống phân tích khoảng trống nghiên cứu", discovery: "CLOSED", expertise: [], researchAreas: [], mentoringNeeds: "", stage: "PLANNING", version: 4 };
  mocks.settings.mockResolvedValue(initial);
  mocks.saveSettings.mockResolvedValue({ ...initial, discovery: "SEEKING_MENTOR", version: 5 });

  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  const publishButton = [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === "Mở tìm cố vấn");
  expect(publishButton).toBeDefined();
  await act(async () => { publishButton!.click(); });

  expect(mocks.saveSettings).toHaveBeenCalledWith("project", expect.objectContaining({ discovery: "SEEKING_MENTOR", expectedVersion: 4 }));
  expect(toastMocks.success).toHaveBeenCalledWith("Đã hiển thị hồ sơ tìm cố vấn");
});

it("avoids duplicate idea buttons and collapses generic support checkboxes when specific shared needs exist", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const initial = {
    id: "project",
    title: "LumiGap",
    summary: "Nhóm nghiên cứu hệ thống phân tích tài liệu khoa học",
    discovery: "SEEKING_MENTOR",
    expertise: [],
    researchAreas: [],
    supportTypes: [],
    mentoringNeeds: "",
    stage: "ACTIVE",
    version: 2,
    mentorshipProfile: {
      supportUndecided: false,
      ongoingSupport: false,
      researchSupportNeeds: [
        {
          id: "n1",
          title: "Chọn và giải thích phương pháp nghiên cứu",
          description: "Cần góp ý thiết kế phương pháp",
          category: "METHODOLOGY",
          priority: "ESSENTIAL",
          taxonomyNodeIds: [],
          relatedTerms: [],
          rationale: "Cốt lõi",
          source: "GROUP_DECLARED",
          status: "CONFIRMED",
          sharedWithMentors: true,
        },
      ],
    },
  };
  mocks.settings.mockResolvedValue(initial);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" startEditing /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  const press = async (label: string) => { await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === label)!.click()); };
  await press("Tiếp tục");

  expect(host.textContent).toContain("Nhu cầu đã chọn chia sẻ");
  expect(host.textContent).toContain("Chọn và giải thích phương pháp nghiên cứu");
  expect(host.textContent).toContain("Thêm nhóm hỗ trợ chung (tùy chọn)");
  expect(host.textContent).not.toContain("Hình thức & tần suất trao đổi (tùy chọn)");
  expect(host.textContent).not.toContain("Gợi ý để cân nhắc");
  const details = host.querySelector("details")!;
  expect(details.open).toBe(false);
});

it("keeps project research fields unchecked by default and lets owner select all from project in one click", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const initial = {
    id: "project",
    title: "LumiGap",
    summary: "Nhóm nghiên cứu ứng dụng AI trong giáo dục lập trình",
    discovery: "CLOSED",
    expertise: [],
    researchAreas: [],
    projectResearchField: "Computer Science",
    projectResearchAreas: ["Artificial Intelligence", "Data Science"],
    mentoringNeeds: "",
    stage: "ACTIVE",
    version: 3,
  };
  mocks.settings.mockResolvedValue(initial);
  mocks.saveSettings.mockResolvedValue({
    ...initial,
    researchAreas: ["Computer Science", "Artificial Intelligence", "Data Science"],
    discovery: "SEEKING_MENTOR",
    version: 4,
  });

  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" startEditing /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

  const findButton = (label: string) => [...host.querySelectorAll("button")].find(button => button.textContent?.trim() === label);

  // Privacy contract: project fields are shown as options but NOT auto-selected before explicit action.
  expect(findButton("Computer Science")?.getAttribute("aria-pressed")).toBe("false");
  expect(findButton("Artificial Intelligence")?.getAttribute("aria-pressed")).toBe("false");
  expect(findButton("Data Science")?.getAttribute("aria-pressed")).toBe("false");

  const selectAllButton = findButton("Chọn tất cả từ dự án");
  expect(selectAllButton).toBeDefined();
  await act(async () => { selectAllButton!.click(); });

  expect(findButton("Computer Science")?.getAttribute("aria-pressed")).toBe("true");
  expect(findButton("Artificial Intelligence")?.getAttribute("aria-pressed")).toBe("true");
  expect(findButton("Data Science")?.getAttribute("aria-pressed")).toBe("true");
  expect(findButton("Chọn tất cả từ dự án")).toBeUndefined();

  await act(async () => { findButton("Tiếp tục")!.click(); });
  await act(async () => { findButton("Tiếp tục")!.click(); });
  await act(async () => { findButton("Lưu và mở tìm cố vấn")!.click(); });

  expect(mocks.saveSettings).toHaveBeenCalledWith("project", expect.objectContaining({
    discovery: "SEEKING_MENTOR",
    researchAreas: ["Computer Science", "Artificial Intelligence", "Data Science"],
    expectedVersion: 3,
  }));
});
