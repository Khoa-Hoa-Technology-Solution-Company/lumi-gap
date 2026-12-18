// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InstitutionalEmailVerificationStatus } from "@trend/shared-types";
import { InstitutionalEmailPanel } from "../components/institutional-email-panel";
import { authIdentityEn } from "@/i18n/locales/auth-identity";

const mocks = vi.hoisted(() => ({
  actor: "student", data: { verified: false, trustedInstitution: false, accountEmailVerified: true } as InstitutionalEmailVerificationStatus,
  status: vi.fn(), challenge: vi.fn(), verify: vi.fn(), remove: vi.fn(),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string, values: Record<string, unknown> = {}) => (authIdentityEn[key as keyof typeof authIdentityEn] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name] ?? "")) }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: mocks.actor } }) }));
vi.mock("../api/academic-profile.api", () => ({ academicProfileApi: { institutionalEmailStatus: mocks.status, requestInstitutionalEmailChallenge: mocks.challenge, verifyInstitutionalEmail: mocks.verify, removeInstitutionalEmail: mocks.remove } }));

let root: Root, container: HTMLDivElement, client: QueryClient;
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === label)!;
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); }); }
async function mount(props: Parameters<typeof InstitutionalEmailPanel>[0] = {}) {
  await act(async () => root.render(<QueryClientProvider client={client}><InstitutionalEmailPanel {...props} /></QueryClientProvider>)); await settle();
}
async function click(label: string) { await act(async () => button(label).click()); await settle(); }
async function fill(selector: string, value: string) {
  await act(async () => { const input = container.querySelector<HTMLInputElement>(selector)!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,value); input.dispatchEvent(new Event("input",{bubbles:true})); });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true); vi.clearAllMocks(); mocks.actor="student";
  mocks.data={verified:false,trustedInstitution:false,accountEmailVerified:true};
  mocks.status.mockImplementation(async()=>mocks.data);
  mocks.challenge.mockImplementation(async(email:string)=>{mocks.data={...mocks.data,email,trustedInstitution:true,pending:true,expiresAt:new Date(Date.now()+300000).toISOString(),resendAt:new Date(Date.now()+60000).toISOString()};return mocks.data;});
  mocks.verify.mockImplementation(async()=>{mocks.data={...mocks.data,verified:true,pending:false,institutionId:"school-b",institutionName:"University B",selectedInstitutionId:"school-a",matchesSelectedInstitution:false,canRemove:true};return mocks.data;});
  mocks.remove.mockImplementation(async()=>{mocks.data={verified:false,trustedInstitution:false,accountEmailVerified:true};return mocks.data;});
  client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  container=document.createElement("div");document.body.append(container);root=createRoot(container);
});
afterEach(async()=>{await act(async()=>root.unmount());client.clear();container.remove();vi.unstubAllGlobals();});

it("keeps institutional email optional and does not request a challenge on mount",async()=>{
  await mount();
  expect(container.textContent).toContain("Not linked · Optional");
  expect(container.textContent).not.toContain("Not verified");
  expect(mocks.challenge).not.toHaveBeenCalled();
  expect(container.querySelector('input[type="email"]')).toBeNull();
});
it("completes the shared send/verify/remove workflow without claiming a different selected institution",async()=>{
  const confirmed=vi.fn(); await mount({onVerified:confirmed});
  await click("Add institutional email");await fill('input[type="email"]',"student@university-b.edu");await click("Send verification code");
  expect(mocks.challenge.mock.calls[0]?.[0]).toBe("student@university-b.edu");
  expect(container.textContent).toContain("Awaiting verification");
  expect([...container.querySelectorAll("button")].find(node=>node.textContent?.startsWith("Resend in"))?.disabled).toBe(true);
  await fill('input[autocomplete="one-time-code"]',"123456");await click("Verify email");
  expect(mocks.verify).toHaveBeenCalledWith("123456","student@university-b.edu");
  expect(confirmed).toHaveBeenCalledWith(expect.objectContaining({institutionId:"school-b",matchesSelectedInstitution:false}));
  expect(container.textContent).toContain("Your selected academic institution remains unchanged.");
  expect(container.textContent).not.toContain("Lecturer verified");
  await click("Remove institutional email");expect(container.textContent).toContain("Not linked · Optional");
});
it("shows unsupported-domain outcomes without asking ordinary users for documents",async()=>{
  mocks.challenge.mockRejectedValue({response:{data:{error:{code:"INSTITUTIONAL_EMAIL_DOMAIN_UNAPPROVED"}}}});
  await mount();await click("Add institutional email");await fill('input[type="email"]',"person@unknown.edu");await click("Send verification code");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("This email domain is not supported");
  expect(container.textContent).not.toContain("manual verification");
});
it("shows rate limiting without losing the institutional email draft",async()=>{
  mocks.challenge.mockRejectedValue({response:{status:429,data:{success:false,message:"Too many email verification requests"}}});
  await mount();await click("Add institutional email");await fill('input[type="email"]',"student@university-b.edu");await click("Send verification code");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Too many verification attempts");
  expect(container.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("student@university-b.edu");
});
it("retains the entered address when a code is rejected and permits retry",async()=>{
  mocks.verify.mockRejectedValueOnce({response:{data:{error:{code:"BAD_REQUEST"}}}});
  await mount();await click("Add institutional email");await fill('input[type="email"]',"student@university-b.edu");await click("Send verification code");
  await fill('input[autocomplete="one-time-code"]',"123456");await click("Verify email");
  expect(container.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("student@university-b.edu");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("invalid or expired");
  await fill('input[autocomplete="one-time-code"]',"654321");await click("Verify email");expect(container.textContent).toContain("Institutional email verified");
});
it("restores a pending challenge after refresh and prevents an expired code from submission",async()=>{
  mocks.data={...mocks.data,email:"student@university-b.edu",trustedInstitution:true,pending:false,expiresAt:new Date(Date.now()-1000).toISOString(),resendAt:new Date(Date.now()-2000).toISOString()};
  await mount();await fill('input[autocomplete="one-time-code"]',"123456");
  expect(container.textContent).toContain("This code has expired");expect(button("Verify email").disabled).toBe(true);expect(mocks.verify).not.toHaveBeenCalled();
});
it("does not mix private mailbox status when the authenticated actor changes",async()=>{
  mocks.data={...mocks.data,email:"first@university.edu",verified:true};await mount();
  await click("Use another institutional email");
  expect(client.getQueryData(["academic-profile","institutional-email","student"])).toMatchObject({email:"first@university.edu"});
  mocks.actor="researcher";mocks.data={verified:false,trustedInstitution:false,accountEmailVerified:true};await mount();
  expect(container.textContent).not.toContain("first@university.edu");
  expect(container.querySelector<HTMLInputElement>('input[type="email"]')?.value).not.toBe("first@university.edu");
  expect(client.getQueryData(["academic-profile","institutional-email","researcher"])).toMatchObject({verified:false});
});
it("preserves the institution constraint when reused for formal Lecturer verification",async()=>{
  mocks.data={...mocks.data,institutionId:"school-a",approvedEmailDomains:[{domain:"school-a.edu",allowSubdomains:false}]};
  await mount({requiredInstitutionId:"school-a",institutionName:"University A"});await fill('input[type="email"]',"lecturer@school-b.edu");
  expect(button("Send verification code").disabled).toBe(true);expect(mocks.challenge).not.toHaveBeenCalled();
  expect(container.querySelector('[role="status"]')?.textContent).toContain("University A");
});
