// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LecturerDeliveryNotice } from "../components/lecturer-delivery-notice";
import { WEBSITE_REJECTION } from "../utils/lecturer-verification-form";
import { lecturerDeliveryStore as store, type LecturerDelivery } from "../services/lecturer-delivery-store";

const mocks = vi.hoisted(() => ({ userId: "", upload: vi.fn(), submit: vi.fn(), status: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth-store", () => {
  const getState = () => ({ user: { id: mocks.userId }, tokens: { accessToken: "test-token" } });
  return { useAuthStore: Object.assign((selector: (value: ReturnType<typeof getState>) => unknown) => selector(getState()), { getState }) };
});
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("../api/academic-profile.api", () => ({ academicProfileApi: { stageLecturerEvidence: mocks.upload, submitLecturerVerification: mocks.submit, verificationStatus: mocks.status } }));
let container: HTMLDivElement, root: Root, client: QueryClient;
function Route() { const navigate = useNavigate(), location = useLocation(); return <><button onClick={() => navigate("/papers")}>Continue research</button><output>{location.pathname}</output></>; }
function job(state: LecturerDelivery["state"] = "QUEUED"): LecturerDelivery {
  const id = crypto.randomUUID();
  return { userId: mocks.userId, id, institutionName: "University", state, uploads: {}, input: { submissionKey: id, type: "POSITION", evidenceType: "DOCUMENT", path: "MANUAL", institutionId: "institution" }, sources: [{ id: "source", type: "OFFICIAL_FACULTY_PROFILE", sourceKind: "URL", reference: "https://university.edu/staff", additionalExplanation: "", customEvidenceName: "" }] };
}
async function render() { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><Route /><LecturerDeliveryNotice /></MemoryRouter></QueryClientProvider>)); }
async function waitFor(check: () => void) { await vi.waitFor(async () => { await act(async () => {}); check(); }); }
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.userId = crypto.randomUUID(); mocks.upload.mockReset(); mocks.submit.mockReset(); mocks.status.mockReset().mockResolvedValue({ submission: null }); mocks.success.mockReset(); mocks.error.mockReset();
  client = new QueryClient(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); await store.update(mocks.userId, () => undefined); container.remove(); client.clear(); });
it("continues sending across page navigation and confirms receipt without redirecting", async () => {
  const saved = job(); await store.enqueue(saved);
  let acknowledge!: (value: unknown) => void;
  mocks.submit.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
  await render(); await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1));
  expect(container.textContent).toContain("Sending verification in the background");
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Continue research")!.click());
  expect(container.querySelector("output")!.textContent).toBe("/papers");
  await act(async () => acknowledge({ accepted: true, requestId: "request", submissionKey: saved.id, status: "PENDING" }));
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Verification request submitted"));
  expect(mocks.success).toHaveBeenCalledTimes(1);
  expect(container.querySelector("output")!.textContent).toBe("/papers");
  expect(container.querySelector("aside")).toBeNull();
  expect((await store.read(mocks.userId))?.receipt?.requestId).toBe("request");
});
it("shows a durable failure notice on return and lets the owner retry the saved delivery", async () => {
  const saved = job("FAILED"); await store.enqueue(saved);
  mocks.submit.mockResolvedValue({ accepted: true, requestId: "retry-request", submissionKey: saved.id, status: "PENDING" });
  await render(); await waitFor(() => expect(container.textContent).toContain("Evidence delivery needs your attention"));
  expect(mocks.error).toHaveBeenCalled(); expect(mocks.submit).not.toHaveBeenCalled();
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Retry delivery")!.click());
  await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  expect(mocks.submit).toHaveBeenCalledTimes(1);
});
it("edits a rejected link without replaying the failed payload or losing other evidence", async () => {
  const saved = job("FAILED");
  saved.error = WEBSITE_REJECTION;
  saved.input.supplementsRequestId = "original-request";
  saved.sources[0]!.reference = "https://elsewhere.edu/staff";
  saved.sources.push({ ...saved.sources[0]!, id: "document", type: "STAFF_ID", sourceKind: "DOCUMENT", reference: "", retainedSourceId: "retained-card" });
  saved.payload = { ...saved.input, sources: [{ type: "OFFICIAL_FACULTY_PROFILE", sourceKind: "URL", reference: saved.sources[0]!.reference }] };
  await store.enqueue(saved);
  mocks.submit.mockImplementation(async input => ({ accepted: true, requestId: "updated", submissionKey: input.submissionKey, status: "PENDING" }));
  await render();
  const button = (label: string) => [...document.querySelectorAll("button")].find(item => item.textContent === label)!;
  await waitFor(() => expect(button("Review and resubmit")).toBeDefined());
  expect(button("Retry delivery")).toBeUndefined();
  const link = () => document.querySelector<HTMLInputElement>("#lecturer-primary-evidence")!;
  const enter = async (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(link(), value);
    link().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Review and resubmit").click());
  expect(button("Retry delivery").disabled).toBe(false);
  await enter("https://university.edu/changed");
  await act(async () => button("Cancel").click());
  expect((await store.read(saved.userId))?.sources).toEqual(saved.sources);
  await act(async () => button("Review and resubmit").click());
  expect(link().value).toBe("https://elsewhere.edu/staff");
  await enter("http://other.edu/staff");
  expect(button("Retry delivery").disabled).toBe(true);
  await enter("https://another.edu/staff");
  await act(async () => button("Retry delivery").click());
  await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  expect(mocks.submit.mock.calls[0]![0]).toMatchObject({
    submissionKey: expect.not.stringMatching(saved.id), supplementsRequestId: "original-request",
    sources: [{ reference: "https://another.edu/staff" }, { retainedSourceId: "retained-card" }],
  });
  expect(mocks.status).not.toHaveBeenCalled();
  expect(mocks.upload).not.toHaveBeenCalled();
});
it("does not display or send another account's saved files", async () => {
  const other = { ...job(), userId: "different-user" }; await store.enqueue(other);
  await render(); await act(async () => {});
  expect(container.querySelector("aside")).toBeNull(); expect(mocks.submit).not.toHaveBeenCalled();
  await store.update("different-user", () => undefined);
});
it("does not show success toast on reload when delivery was already sent", async () => {
  const saved = job("SENT"); await store.enqueue(saved);
  await render(); await act(async () => {});
  expect(mocks.success).not.toHaveBeenCalled();
  expect(mocks.error).not.toHaveBeenCalled();
  expect(container.querySelector("aside")).toBeNull();
});
