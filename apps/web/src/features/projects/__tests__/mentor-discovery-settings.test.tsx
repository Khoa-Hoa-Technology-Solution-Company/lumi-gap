// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MentorDiscoverySettings } from "../components/mentor-discovery-settings";

const mocks = vi.hoisted(() => ({ settings: vi.fn(), saveSettings: vi.fn(), myProfileConsent: vi.fn().mockResolvedValue({ shared: false, profileVisibility: "PUBLIC" }), updateMyProfileConsent: vi.fn() }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: mocks }));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { academicOnboardingOptions: async () => ({ researchAreas: [] }) } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "owner" } }), { getState: () => ({ user: { id: "owner" } }) }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("../components/research-area-select", () => ({ ResearchAreaSelect: () => null }));
vi.mock("../components/workspace-common", () => ({ useUnsavedWorkspace: () => {}, canLeaveWorkspace: async () => true }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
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
  const needs = host.querySelector<HTMLTextAreaElement>('textarea[id$="-needs"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(needs, "Keep these experiment details"); needs.dispatchEvent(new Event("input", { bubbles: true })); });
  mocks.settings.mockRejectedValue(new Error("Background connection interrupted"));
  await act(async () => { await client.invalidateQueries({ queryKey: ["academic-support", "owner", "discovery-settings", "project"] }); });
  expect(host.querySelector<HTMLTextAreaElement>('textarea[id$="-needs"]')).toBe(needs);
  expect(needs.value).toBe("Keep these experiment details");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.saveSettings).toHaveBeenCalledWith("project", expect.objectContaining({ mentoringNeeds: "Keep these experiment details", expectedVersion: 1 }));
});

it("shows internal member statuses, permits only self consent and refreshes same-version sharing counts", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const roster = [{ userId: "owner", fullName: "Owner visible internally", role: "OWNER", consented: false, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: false }, { userId: "other", fullName: "Other member visible internally", role: "MEMBER", consented: false, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: false }];
  const settings = { id: "project", title: "Study", summary: "Safe research summary", discovery: "CLOSED", expertise: [], researchAreas: [], mentoringNeeds: "", stage: "ACTIVE", version: 1, memberConsentSummary: { totalMembers: 2, consentedCount: 0, members: roster } };
  mocks.settings.mockResolvedValue(settings);
  mocks.myProfileConsent.mockResolvedValue({ shared: false, profileVisibility: "PUBLIC" });
  mocks.updateMyProfileConsent.mockImplementation(async () => {
    mocks.myProfileConsent.mockResolvedValue({ shared: true, profileVisibility: "PUBLIC" });
    mocks.settings.mockResolvedValue({ ...settings, memberConsentSummary: { ...settings.memberConsentSummary, consentedCount: 1, members: [{ ...roster[0], consented: true, effectiveVisibleToLecturers: true }, roster[1]] } });
    return { shared: true, profileVisibility: "PUBLIC" };
  });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  await act(async () => { root.render(<QueryClientProvider client={client}><MentorDiscoverySettings projectId="project" /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(host.textContent).toContain("0/2 hồ sơ được chia sẻ");
  expect(host.textContent).toContain("Other member visible internally");
  for (let attempt = 0; attempt < 10 && ![...host.querySelectorAll("button")].some(b => b.textContent === "Đồng ý chia sẻ"); attempt++) { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
  const controls = [...host.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent === "Đồng ý chia sẻ");
  expect(controls).toHaveLength(1);
  await act(async () => controls[0]!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(mocks.updateMyProfileConsent).toHaveBeenCalledWith("project", { shared: true, roleNote: "" });
  expect(host.textContent).toContain("1/2 hồ sơ được chia sẻ");
  expect(host.querySelector('input[aria-label="Trách nhiệm nghiên cứu dự kiến trong dự án"]')).not.toBeNull();
});
