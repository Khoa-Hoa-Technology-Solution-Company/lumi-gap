// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ProjectInvitationPreview } from "@trend/shared-types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProjectInvitationPage } from "@/pages/projects/project-invitation";

const mocks = vi.hoisted(() => ({ resend: vi.fn(), refetch: vi.fn(), respond: vi.fn(), logout: vi.fn(), invitation: null as ProjectInvitationPreview | null }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (s: string) => s, language: "en" }) }));
vi.mock("@/features/auth", () => ({ useLogout: () => ({ mutateAsync: mocks.logout, isPending: false }) }));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { resendEmailVerification: mocks.resend } }));
vi.mock("../hooks/use-projects", () => ({
  useProjectInvitationPreview: () => ({ data: mocks.invitation, refetch: mocks.refetch, isFetching: false }),
  useRespondToProjectInvitationToken: () => ({ mutateAsync: mocks.respond, isPending: false }),
}));

let container: HTMLDivElement, root: Root;
const preview: ProjectInvitationPreview = {
  id: "invite", projectId: "", projectTitle: "", invitedEmail: "", inviterName: "", role: "MEMBER",
  status: "PENDING", expiresAt: "2026-12-08T10:56:55Z", createdAt: "2026-12-01T10:56:55Z",
  authenticated: true, emailMatches: false, alreadyMember: false,
  identityState: "EMAIL_VERIFICATION_REQUIRED", verificationEmail: "recipient@example.org",
};
async function render() {
  await act(async () => root.render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/invitations/token"]}>
      <Routes>
        <Route path="/invitations/:token" element={<ProjectInvitationPage />} />
        <Route path="/projects/:id" element={<div data-testid="project-destination">Opened project page</div>} />
      </Routes>
    </MemoryRouter>,
  ));
}
function button(label: string) { return [...container.querySelectorAll("button")].find(b => b.textContent === label)!; }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers(); vi.resetAllMocks(); mocks.invitation = { ...preview };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("explains the matching mailbox and sends verification only on explicit request, respecting cooldown", async () => {
  mocks.resend.mockResolvedValue({ accepted: true, delivery: "SENT", retryAfterSeconds: 60 });
  await render();
  expect(container.textContent).toContain("You are signed in with the invited email");
  expect(container.textContent).not.toContain("another verified identity");
  expect(button("Accept invitation")).toBeUndefined();
  expect(button("Switch account")).toBeUndefined();
  expect(mocks.resend).not.toHaveBeenCalled();
  await act(async () => button("Verify invited email").click());
  expect(mocks.resend).toHaveBeenCalledOnce();
  expect(mocks.resend).toHaveBeenCalledWith("recipient@example.org", "en");
  expect(container.textContent).toContain("Verification email sent.");
  expect(button("Wait before resending").disabled).toBe(true);
  await act(async () => vi.advanceTimersByTime(60_000));
  expect(button("Verify invited email").disabled).toBe(false);
  await act(async () => button("Check again").click());
  expect(mocks.refetch).toHaveBeenCalledOnce();
  expect(mocks.respond).not.toHaveBeenCalled();
});

it.each(["FAILED", "DISABLED"])("does not claim successful delivery when mail is %s", async delivery => {
  mocks.resend.mockResolvedValue({ accepted: false, delivery });
  await render(); await act(async () => button("Verify invited email").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not be sent");
  expect(container.textContent).not.toContain("Verification email sent.");
});

it("handles server resend limits without granting membership", async () => {
  mocks.resend.mockRejectedValue({ isAxiosError: true, response: { status: 429, data: { error: { details: { retryAfterSeconds: 90 } } } } });
  await render(); await act(async () => button("Verify invited email").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Please wait");
  await act(async () => vi.advanceTimersByTime(60_000));
  expect(button("Wait before resending").disabled).toBe(true);
  await act(async () => vi.advanceTimersByTime(30_000));
  expect(button("Verify invited email").disabled).toBe(false);
  expect(mocks.respond).not.toHaveBeenCalled();
});

it("keeps unrelated identities private and offers account switching", async () => {
  mocks.invitation = { ...preview, identityState: "OTHER_ACCOUNT", verificationEmail: undefined };
  await render();
  expect(container.textContent).toContain("another verified identity");
  expect(button("Switch account")).toBeDefined();
  expect(button("Verify invited email")).toBeUndefined();
  expect(container.textContent).not.toContain("recipient@example.org");
});

it.each(["EXPIRED", "CANCELLED", "DECLINED"] as const)("does not ask for verification for a %s invitation", async status => {
  mocks.invitation = { ...preview, status };
  await render();
  expect(container.textContent).toContain("no longer active");
  expect(button("Verify invited email")).toBeUndefined();
});

it("shows consent actions after proof and navigates directly to the project upon acceptance", async () => {
  mocks.respond.mockResolvedValue({ status: "ACCEPTED", alreadyMember: false, projectId: "project" });
  await render();
  mocks.invitation = { ...preview, identityState: "MATCHED", verificationEmail: undefined, emailMatches: true, projectId: "project", projectTitle: "Private research", invitedEmail: "recipient@example.org" };
  await render();
  expect(container.textContent).toContain("Private research");
  expect(button("Accept invitation")).toBeDefined();
  expect(button("Verify invited email")).toBeUndefined();
  expect(mocks.respond).not.toHaveBeenCalled();

  await act(async () => button("Accept invitation").click());
  expect(mocks.respond).toHaveBeenCalledWith("accept");
  expect(container.querySelector('[data-testid="project-destination"]')?.textContent).toBe("Opened project page");
});

it("shows Open project link if the user is already a member", async () => {
  mocks.invitation = { ...preview, identityState: "MATCHED", verificationEmail: undefined, emailMatches: true, projectId: "project", projectTitle: "Private research", invitedEmail: "recipient@example.org", status: "ACCEPTED", alreadyMember: true };
  await render();
  expect(container.querySelector('a[href="/projects/project"]')?.textContent).toContain("Open project");
});
