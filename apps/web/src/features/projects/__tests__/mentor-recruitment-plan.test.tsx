// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorRecruitmentPlan as Plan } from "@trend/shared-types";
import { MentorRecruitmentPlan, AddMentorCandidate } from "../components/mentor-recruitment-plan";

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
const api = vi.hoisted(() => ({ plan: vi.fn(), changePlan: vi.fn() }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: api }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: "owner" } }) }));
let root: Root, host: HTMLDivElement, client: QueryClient, data: Plan;
const onSend = vi.fn(), onClose = vi.fn();
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (label: string) => buttons().find(b => b.textContent === label)!;
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); }
async function mount(add = false) {
  await act(async () => root.render(<QueryClientProvider client={client}>{add ? <AddMentorCandidate projectId="project" mentor={{ _id: "lecturer", fullName: "Giảng viên An", expertiseAreas: [], researchInterests: [], matchedTerms: [], sameInstitution: false, acceptingMentorships: true }} onClose={onClose} /> : <MentorRecruitmentPlan projectId="project" onSend={onSend} />}</QueryClientProvider>)); await tick();
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  data = { id: "plan", version: 3, parallelInvitations: false, autoSend: false, closedRoles: [], currentMentors: [], currentInvitations: [], canManage: true,
    positions: { UNASSIGNED: { role: "UNASSIGNED", status: "VACANT", pendingRequests: 0 }, PRIMARY: { role: "PRIMARY", status: "VACANT", pendingRequests: 0 }, SECONDARY: { role: "SECONDARY", status: "VACANT", pendingRequests: 0 } },
    candidates: [{ id: "first", mentorUserId: "an", fullName: "Giảng viên An", mentorRole: "PRIMARY", priority: 1, status: "READY", canSend: true }, { id: "backup", mentorUserId: "binh", fullName: "Giảng viên Bình", mentorRole: "PRIMARY", priority: 2, status: "READY", canSend: true }] };
  api.plan.mockImplementation(async () => data); api.changePlan.mockImplementation(async () => data);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("allows any shortlisted candidate to open preview without a role or mandatory sequence", async () => {
  await mount(); expect(host.textContent).toContain("2/4 ứng viên");
  const send = buttons().filter(b => b.textContent === "Xem trước và gửi lời mời");
  expect(send).toHaveLength(2);
  await act(async () => send[1]!.click());
  expect(onSend).toHaveBeenCalledWith(data.candidates[1], 3); expect(api.changePlan).not.toHaveBeenCalled();
  expect(host.querySelector("select")).toBeNull(); expect(host.textContent).not.toContain("Mentor chính");
});
it("reorders only planned candidates and sends the requested direction", async () => {
  await mount(); await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Ưu tiên Giảng viên Bình"]')!.click()); await tick();
  expect(api.changePlan).toHaveBeenCalledWith("project", { action: "move", candidateId: "backup", offset: -1, expectedVersion: 3 });
});
it("preserves pending connections and hides sending when active capacity is full", async () => {
  data.capacity = { active: 2, pendingOutgoing: 0, used: 2, maximum: 2, remaining: 0 };
  await mount(); expect(host.textContent).toContain("Đã đủ 2 người hướng dẫn");
  expect(buttons().some(b => b.textContent === "Xem trước và gửi lời mời")).toBe(false);
  expect(host.textContent).not.toContain("Mở đợt");
});
it("keeps the candidate on server conflicts without requiring a role", async () => {
  api.changePlan.mockRejectedValue({ response: { data: { error: { message: "Kế hoạch đã thay đổi" } } } });
  await mount(true); expect(document.querySelector("select")).toBeNull();
  await act(async () => button("Thêm vào danh sách").click()); await tick();
  expect(api.changePlan).toHaveBeenCalledWith("project", { action: "add", mentorUserId: "lecturer", expectedVersion: 3 });
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Kế hoạch đã thay đổi"); expect(onClose).not.toHaveBeenCalled();
});
it("disables mutations on read-only projects", async () => {
  data.canManage = false; await mount();
  expect(button("Xem trước và gửi lời mời").disabled).toBe(true);
});
it("can save a candidate without choosing a role even when the historical primary is assigned", async () => {
  data.positions.PRIMARY.status = "ASSIGNED"; await mount(true);
  expect(document.querySelector("select")).toBeNull(); expect(button("Thêm vào danh sách").disabled).toBe(false);
});
