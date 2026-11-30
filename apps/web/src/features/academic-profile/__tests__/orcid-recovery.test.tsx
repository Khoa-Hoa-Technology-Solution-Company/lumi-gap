// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OrcidOwnershipConflict, OrcidRecoveryView } from "@trend/shared-types";
import { OrcidConflictResolution } from "../components/orcid-conflict-resolution";
import { OrcidRecoveryRequests } from "../components/orcid-recovery-requests";
import { AdminOrcidRecoveryPage } from "@/pages/admin/orcid-recovery";
import { orcidConflictFromError } from "../orcid-recovery";

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), complete: vi.fn(), respond: vi.fn(), admin: vi.fn(), review: vi.fn(), confirm: vi.fn(), logout: vi.fn() }));
vi.mock("../api/academic-profile.api", () => ({ academicProfileApi: { orcidRecoveryRequests: mocks.list, createOrcidRecovery: mocks.create, completeOrcidRecovery: mocks.complete, respondOrcidRecovery: mocks.respond, adminOrcidRecovery: mocks.admin, reviewOrcidRecovery: mocks.review } }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "destination" } }) }));
vi.mock("@/services/confirmation", () => ({ confirmAction: mocks.confirm }));
vi.mock("@/features/auth/hooks/use-auth", () => ({ useLogout: () => ({ isPending: false, mutateAsync: mocks.logout }) }));
const conflict: OrcidOwnershipConflict = { reason: "ORCID_ALREADY_LINKED", orcid: "0000-0002-1825-0097", environment: "PRODUCTION", proofToken: "z".repeat(43), proofExpiresAt: "2099-01-01T00:00:00.000Z" };
const request = (status: OrcidRecoveryView["status"] = "PENDING"): OrcidRecoveryView => ({ id: "case-reference", orcid: conflict.orcid, environment: "PRODUCTION", status, version: 1, createdAt: "2026-11-30T00:00:00.000Z", expiresAt: "2026-12-07T00:00:00.000Z", viewer: "DESTINATION", disputed: false, canCancel: status === "PENDING", canConsent: false, canComplete: status === "APPROVED", canDispute: false, history: [{ event: "REQUESTED", at: "2026-11-30T00:00:00.000Z" }] });
let root: Root, host: HTMLDivElement, client: QueryClient;
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function mount(ui: React.ReactNode) { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)); await tick(); }
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === label)!;
async function click(label: string) { await act(async () => button(label).click()); await tick(); }
async function write(value: string) { await act(async () => { const input = document.querySelector("textarea")!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); sessionStorage.clear();
  mocks.list.mockResolvedValue([]); mocks.create.mockResolvedValue(request()); mocks.confirm.mockResolvedValue(true);
  mocks.admin.mockResolvedValue({ items: [{ ...request(), viewer: "ADMIN", destinationUserId: "destination", sourceUserId: "source", ownershipEvidence: "Evidence submitted privately" }], total: 1 });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("renders both recovery paths and the authenticated iD without holder information or persisted proof", async () => {
  await mount(<OrcidConflictResolution conflict={{ ...conflict, ...({ email: "private@holder.invalid", fullName: "PRIVATE HOLDER" }) }} />);
  expect(host.textContent).toContain("ORCID đã được liên kết"); expect(host.textContent).toContain(conflict.orcid);
  expect(host.textContent).not.toMatch(/private@|PRIVATE HOLDER/); expect(host.innerHTML).not.toContain(conflict.proofToken);
  expect(button("Tôi vẫn truy cập được tài khoản cũ")).toBeTruthy(); expect(button("Tôi không thể truy cập tài khoản cũ")).toBeTruthy();
  expect(host.querySelector('a[href="/profile?tab=academic"]')).not.toBeNull(); expect(sessionStorage.length).toBe(0);
  await click("Tôi vẫn truy cập được tài khoản cũ"); expect(host.textContent).toContain("hủy liên kết ORCID"); expect(mocks.logout).not.toHaveBeenCalled();
});
it("prefers original-account recovery and submits evidence only on explicit request using fresh proof", async () => {
  await mount(<OrcidConflictResolution conflict={conflict} />); await click("Tôi không thể truy cập tài khoản cũ");
  expect(host.querySelector('a[href="/forgot-password"]')).not.toBeNull(); expect(button("Gửi yêu cầu hỗ trợ").disabled).toBe(true);
  await write("Bộ phận hỗ trợ có thể kiểm tra bản ghi khôi phục tài khoản đã xác minh của tôi.");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await tick();
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ proofToken: conflict.proofToken, ownershipEvidence: expect.any(String), clientKey: expect.any(String) }));
  expect(mocks.complete).not.toHaveBeenCalled();
});
it("blocks expired OAuth proof and preserves the support evidence after a submission error", async () => {
  mocks.create.mockRejectedValue({ response: { data: { error: { message: "PRIVATE HOLDER" } } } });
  await mount(<OrcidConflictResolution conflict={conflict} />); await click("Tôi không thể truy cập tài khoản cũ");
  const evidence = "Tôi có bằng chứng tài khoản cũ có thể được xác minh qua bộ phận hỗ trợ.";
  await write(evidence); await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await tick();
  expect(host.querySelector("textarea")!.value).toBe(evidence); expect(host.textContent).not.toContain("PRIVATE HOLDER");
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><OrcidConflictResolution conflict={{ ...conflict, proofExpiresAt: "2000-01-01T00:00:00.000Z" }} /></MemoryRouter></QueryClientProvider>));
  expect(button("Gửi yêu cầu hỗ trợ").disabled).toBe(true);
});
it("shows pending status and safe resolution history without granting ownership", async () => {
  mocks.list.mockResolvedValue([request()]); await mount(<OrcidRecoveryRequests />);
  expect(host.textContent).toContain("Đang chờ xác minh quyền sở hữu"); expect(host.textContent).toContain("Đã gửi yêu cầu");
  expect(button("Hủy yêu cầu")).toBeTruthy(); expect(host.textContent).not.toContain("Hoàn tất chuyển liên kết");
});
it("uses explicit confirmation for source consent and allows reporting without disclosing the requester", async () => {
  mocks.list.mockResolvedValue([{ ...request(), viewer: "SOURCE", canCancel: false, canConsent: true, canDispute: true }]); mocks.respond.mockResolvedValue(request("APPROVED"));
  await mount(<OrcidRecoveryRequests />); await click("Tôi cho phép chuyển liên kết");
  expect(mocks.confirm).toHaveBeenCalled(); expect(mocks.respond).toHaveBeenCalledWith("case-reference", { action: "CONSENT", expectedVersion: 1, confirmed: true });
  expect(mocks.complete).not.toHaveBeenCalled(); expect(host.textContent).toContain("mã yêu cầu khớp");
});
it("requires a new OAuth step after approval and completes only with an unexpired proof", async () => {
  mocks.list.mockResolvedValue([request("APPROVED")]); mocks.complete.mockResolvedValue(request("COMPLETED"));
  await mount(<OrcidRecoveryRequests />); expect(button("Xác thực lại ORCID để hoàn tất")).toBeTruthy(); expect(mocks.complete).not.toHaveBeenCalled();
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><OrcidRecoveryRequests conflict={conflict} /></MemoryRouter></QueryClientProvider>)); await tick();
  await click("Hoàn tất chuyển liên kết");
  expect(mocks.complete).toHaveBeenCalledWith("case-reference", { proofToken: conflict.proofToken, expectedVersion: 1, confirmed: true });
});
it("requires independent review evidence in the admin interface and never approves from OAuth alone", async () => {
  await mount(<AdminOrcidRecoveryPage />); expect(button("Duyệt quyền chuyển liên kết").disabled).toBe(true);
  expect(host.textContent).toContain("không chứng minh quyền sở hữu");
  await write("Tài khoản đã được đối chiếu qua hồ sơ hỗ trợ độc lập, tham chiếu REC-12345.");
  await act(async () => { const select = host.querySelector("select")!; select.value = "VERIFIED_ACCOUNT_RECORDS"; select.dispatchEvent(new Event("change", { bubbles: true })); host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
  expect(button("Duyệt quyền chuyển liên kết").disabled).toBe(false); await click("Duyệt quyền chuyển liên kết");
  expect(mocks.review).toHaveBeenCalledWith("case-reference", expect.objectContaining({ ownershipVerified: true, verificationBasis: "VERIFIED_ACCOUNT_RECORDS", verificationReference: expect.any(String), decision: "APPROVE" }));
  expect(mocks.complete).not.toHaveBeenCalled();
});
it("recognizes only a bounded structured ownership conflict, never arbitrary 409 messages", () => {
  expect(orcidConflictFromError({ response: { status: 409, data: { error: { message: "already linked" } } } })).toBeUndefined();
  expect(orcidConflictFromError({ response: { status: 409, data: { error: { details: { ...conflict, email: "secret@holder.invalid" } } } } })).toEqual(conflict);
  expect(orcidConflictFromError({ response: { status: 409, data: { error: { details: { ...conflict, proofToken: "invalid" } } } } })).toBeUndefined();
});
