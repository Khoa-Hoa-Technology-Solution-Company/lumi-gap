// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { AcademicProfileCase } from "@trend/shared-types";
import { AcademicSafetyWorkspace } from "../components/academic-safety-workspace";
import { ProfileReportMenu } from "../components/profile-report-menu";

const mocks = vi.hoisted(() => ({ user: { id: "viewer", emailVerifiedAt: "2026-12-01", accountStatus: "ACTIVE" } as { id: string; emailVerifiedAt?: string; accountStatus?: string } | null, language: "en", row: {} as AcademicProfileCase, report: vi.fn(), list: vi.fn(), details: vi.fn(), claim: vi.fn(), decide: vi.fn(), respond: vi.fn(), appeal: vi.fn(), decideAppeal: vi.fn() }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: mocks.language, t: (s: string) => s }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: mocks.user }) }));
vi.mock("@/features/admin", () => ({ useAdminUsers: () => ({ data: { data: [{ id: "viewer", fullName: "Admin reviewer" }] } }) }));
vi.mock("../api/academic-safety.api", () => ({ academicSafetyApi: { report: (...args: unknown[]) => mocks.report(...args), list: (...args: unknown[]) => mocks.list(...args), details: (...args: unknown[]) => mocks.details(...args), claim: (...args: unknown[]) => mocks.claim(...args), decide: (...args: unknown[]) => mocks.decide(...args), respond: (...args: unknown[]) => mocks.respond(...args), appeal: (...args: unknown[]) => mocks.appeal(...args), decideAppeal: (...args: unknown[]) => mocks.decideAppeal(...args) } }));
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks(); mocks.language = "en"; mocks.user = { id: "viewer", emailVerifiedAt: "2026-12-01", accountStatus: "ACTIVE" };
  mocks.row = { id: "case", targetUserId: "subject", category: "INCORRECT_AFFILIATION", claimScope: "AFFILIATION", status: "AWAITING_CLARIFICATION", version: 3, createdAt: "2026-12-01", updatedAt: "2026-12-01", viewerRole: "SUBJECT", publicReason: "Please correct or clarify your current institution.", events: [{ id: "event", kind: "CLARIFY", message: "Please clarify the current institution.", createdAt: "2026-12-01" }], appeals: [], canRespond: true, canAppeal: false };
  mocks.list.mockImplementation(async () => ({ data: [mocks.row], meta: { total: 1, totalPages: 1, statusCounts: { AWAITING_CLARIFICATION: 1 } } })); mocks.details.mockImplementation(async () => mocks.row);
  for (const fn of [mocks.respond, mocks.appeal, mocks.claim, mocks.decide, mocks.decideAppeal]) fn.mockResolvedValue({}); mocks.report.mockResolvedValue({ id: "new-case" });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container); client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); });
async function render(element: React.ReactNode, path = "/profile-reports?case=case&view=received") { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{element}</MemoryRouter></QueryClientProvider>)); await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); }); }
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === text)!;
async function type(element: HTMLTextAreaElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); }); }

it("hides reporting on one's own profile and for unauthenticated users", async () => { await render(<ProfileReportMenu targetUserId="viewer" />); expect(container.querySelector("button")).toBeNull(); mocks.user = null; await act(async () => root.render(<ProfileReportMenu targetUserId="subject" />)); expect(container.querySelector("button")).toBeNull(); });
it("submits through the shared dialog and provides a persisted tracking destination", async () => {
  await render(<ProfileReportMenu targetUserId="subject" targetName="Lecturer" />);
  const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Profile options"]')!;
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const menuItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(e => e.textContent === "Report profile")!;
  await act(async () => menuItem.click());
  const dialog = document.querySelector('[role="dialog"]')!; expect(dialog.querySelectorAll("option")).toHaveLength(6);
  await type(dialog.querySelector("textarea")!, "This profile has incorrect current employment information; please review the official record.");
  await act(async () => dialog.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.report.mock.calls[0]?.[0]).toMatchObject({ targetUserId: "subject", category: "OTHER", claimScope: "PROFILE" });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(dialog.querySelector('a[href="/profile-reports?case=new-case"]')).not.toBeNull();
});
it("routes recipient responses to the same case with the current optimistic version", async () => { await render(<AcademicSafetyWorkspace />); expect(container.textContent).toContain("Please correct or clarify"); const field = container.querySelector("textarea")!; await type(field, "I corrected the institution and have supplied the current official faculty record."); await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); expect(mocks.respond).toHaveBeenCalledWith("case", 3, expect.stringContaining("corrected the institution"), []); expect(container.textContent).not.toContain("Reporter context"); });
it("supports an adverse-decision appeal without exposing Admin-only controls", async () => { mocks.row = { ...mocks.row, status: "RESOLVED", adverseDecision: "RESTRICT", decision: "RESTRICT", canRespond: false, canAppeal: true }; await render(<AcademicSafetyWorkspace />); await act(async () => button("Appeal this decision").click()); await type(container.querySelector("textarea")!, "Please review the new institution record which resolves the earlier inconsistency."); await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); expect(mocks.appeal).toHaveBeenCalledWith("case", 3, expect.stringContaining("new institution record"), []); expect(container.textContent).not.toContain("Assign to Admin"); });
it("keeps reporter tracking read-only and shows only the sanitized outcome", async () => { mocks.row = { ...mocks.row, viewerRole: "REPORTER", status: "RESOLVED", publicReason: "Review completed", events: [], canRespond: false }; await render(<AcademicSafetyWorkspace />); expect(container.textContent).toContain("Review completed"); expect(container.querySelector("textarea")).toBeNull(); });
it("shows Admin evidence, related cases, safe links and the existing verification/account routes", async () => { mocks.row = { ...mocks.row, viewerRole: "ADMIN", assignedToId: "viewer", canRespond: false, description: "Reported current affiliation concern", evidenceLinks: ["https://university.edu/staff"], verificationRequestId: "verification", currentSnapshot: { name: "Current person", institution: "Current institution", capturedAt: "2026-12-01", provenance: "AUTHORIZED_PUBLIC_PROFILE" }, relatedCount: 2 }; await render(<AcademicSafetyWorkspace admin />, "/admin/trust-safety?scope=academic&case=case"); expect(container.querySelector('a[href="https://university.edu/staff"]')?.textContent).toContain("Evidence"); expect(container.querySelector('a[href="/admin/academic-verifications?requestId=verification"]')).not.toBeNull(); expect(container.querySelector('a[href="/admin/users?userId=subject"]')).not.toBeNull(); expect(container.textContent).toContain("2 other reports"); expect(container.textContent).toContain("Evidence-based findings"); });
it("retains a retry path when the queue is unavailable", async () => { mocks.list.mockRejectedValue(new Error("offline")); await render(<AcademicSafetyWorkspace />); expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not load cases"); expect(button("Refresh")).not.toBeNull(); });
it("provides Vietnamese tracking and clarification labels", async () => { mocks.language = "vi"; await render(<AcademicSafetyWorkspace />); expect(container.textContent).toContain("Yêu cầu gửi đến tôi"); expect(container.textContent).toContain("Gửi phản hồi"); });
