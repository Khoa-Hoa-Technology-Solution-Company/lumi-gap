// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User } from "@trend/shared-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OAuthCallbackPage } from "@/pages/oauth-callback";
import { storeAuthReturnTo } from "./auth-return";
import { storePostLogoutProjectPath } from "@/features/projects/utils/project-workspace-navigation";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), setAuth: vi.fn(), toastError: vi.fn() }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ setAuth: mocks.setAuth }) }));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { exchangeOAuthCode: mocks.exchange } }));
vi.mock("@/features/auth", async () => {
  const { resolvePostAuthPath } = await import("./post-auth-redirect");
  return { resolvePostAuthPath };
});
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));

const member: User = {
  id: "recreated-member", email: "member@example.test", fullName: "Member",
  role: "user", systemRole: "USER", accountStatus: "ACTIVE",
  emailVerifiedAt: "2026-10-09T00:00:00.000Z", onboarding: { completed: true },
  createdAt: "2026-10-09T00:00:00.000Z", updatedAt: "2026-10-09T00:00:00.000Z",
};
const tokens = { accessToken: "new-access-token", refreshToken: "new-refresh-token", accessTokenExpiresAt: "2026-10-09T01:00:00.000Z" };
let client: QueryClient, container: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear(); container.remove(); sessionStorage.clear(); vi.unstubAllGlobals();
});
function VerificationDestination() { return <p>{JSON.stringify(useLocation().state)}</p>; }
async function renderCallback(entry = "/auth/oauth-callback?code=exchange-code") {
  await act(async () => root.render(
    <StrictMode><QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/auth/oauth-callback" element={<OAuthCallbackPage />} />
          <Route path="/home" element={<p>Member home</p>} />
          <Route path="/verify-email" element={<VerificationDestination />} />
          <Route path="/login" element={<p>Sign in</p>} />
          <Route path="/mentor-workspace" element={<p>Mentor workspace</p>} />
          <Route path="/invitations/example" element={<p>Project invitation</p>} />
          <Route path="/admin" element={<p>Admin workspace</p>} />
          <Route path="/onboarding/academic-profile" element={<p>Academic onboarding</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider></StrictMode>,
  ));
}

describe("Google OAuth callback after an account reset", () => {
  it("preserves restricted-session verification delivery and the original invitation", async () => {
    storeAuthReturnTo("/invitations/example");
    const { emailVerifiedAt: _verified, ...unverified } = member;
    mocks.exchange.mockResolvedValue({ user: unverified, tokens, verificationEmailDelivery: "FAILED" });
    await renderCallback();
    expect(container.textContent).toContain('"verificationEmailDelivery":"FAILED"');
    expect(container.textContent).toContain('"from":"/invitations/example"');
    expect(mocks.setAuth).toHaveBeenCalledWith({ user: unverified, tokens });
  });
  it.each(["GOOGLE_OAUTH_CANCELLED", "GOOGLE_OAUTH_EXPIRED", "GOOGLE_LINK_REQUIRED", "GOOGLE_ACCOUNT_CONFLICT"])("shows the safe localized %s outcome without exchanging a code", async outcome => {
    await renderCallback(`/auth/oauth-callback?error=${outcome}`);
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringMatching(/^identity\.google\./));
    expect(container.textContent).toBe("Sign in");
  });
  it("lands lecturers in their workspace instead of a previously signed-out project", async () => {
    const lecturer = { ...member, academicRole: "LECTURER" as const, academicRoleVerificationStatus: "VERIFIED" as const, positionVerificationStatus: "VERIFIED" as const };
    storePostLogoutProjectPath(lecturer.id, "/projects/previous?tab=tasks");
    mocks.exchange.mockResolvedValue({ user: lecturer, tokens });
    await renderCallback();
    expect(container.textContent).toBe("Mentor workspace");
    expect(localStorage.getItem(`lumigap.postLogoutProject:${lecturer.id}`)).toBeNull();
  });

  it("keeps explicit invitations for lecturers after OAuth", async () => {
    storeAuthReturnTo("/invitations/example");
    mocks.exchange.mockResolvedValue({ user: { ...member, academicRole: "LECTURER" }, tokens });
    await renderCallback();
    expect(container.textContent).toBe("Project invitation");
  });

  it("replaces the previous user's cached data and rejects a stale admin return URL", async () => {
    client.setQueryData(["current-user"], { user: { ...member, id: "previous-admin", systemRole: "ADMIN" } });
    client.setQueryData(["projects"], [{ id: "previous-user-private-project" }]);
    storeAuthReturnTo("/admin");
    mocks.exchange.mockResolvedValue({ user: member, tokens });

    await renderCallback();

    expect(mocks.exchange).toHaveBeenCalledTimes(1);
    expect(mocks.exchange).toHaveBeenCalledWith("exchange-code");
    expect(mocks.setAuth).toHaveBeenCalledWith({ user: member, tokens });
    expect(client.getQueryData(["current-user"])).toEqual({ user: member });
    expect(client.getQueryData(["projects"])).toBeUndefined();
    expect(container.textContent).toBe("Member home");
    expect(sessionStorage.getItem("lumigap.auth.returnTo")).toBeNull();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("takes a recreated account without an academic profile to onboarding", async () => {
    storeAuthReturnTo("/admin");
    mocks.exchange.mockResolvedValue({ user: { ...member, onboarding: { completed: false } }, tokens });
    await renderCallback();
    expect(container.textContent).toBe("Academic onboarding");
  });
});
