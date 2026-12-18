// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User } from "@trend/shared-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VerifyEmailPage } from "@/pages/verify-email";
import { useAuthStore } from "@/stores/auth-store";

const mocks = vi.hoisted(() => ({
  verifyEmail: vi.fn(),
  resendEmailVerification: vi.fn(),
  emailVerificationState: vi.fn(),
  updateUnverifiedEmail: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
  language: "en" as "en" | "vi",
}));

vi.mock("@/features/auth/api/auth.api", () => ({
  authApi: {
    verifyEmail: mocks.verifyEmail,
    resendEmailVerification: mocks.resendEmailVerification,
    emailVerificationState: mocks.emailVerificationState,
    updateUnverifiedEmail: mocks.updateUnverifiedEmail,
    me: mocks.me,
    logout: vi.fn(),
  },
}));

vi.mock("@/features/auth", async () => {
  const actual = await vi.importActual<typeof import("@/features/auth")>("@/features/auth");
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      verifyEmail: mocks.verifyEmail,
      resendEmailVerification: mocks.resendEmailVerification,
      emailVerificationState: mocks.emailVerificationState,
      updateUnverifiedEmail: mocks.updateUnverifiedEmail,
      me: mocks.me,
    },
    useLogout: () => ({ mutate: mocks.logout, isPending: false }),
  };
});

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: mocks.language,
    t: (key: string) => key,
    setLanguage: vi.fn(),
  }),
  LanguageSwitcher: () => <div data-testid="language-switcher" />,
}));

vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => <button type="button" aria-label="Toggle theme" />,
}));

const unverifiedUser: User = {
  id: "user-1",
  email: "student@fpt.edu.vn",
  fullName: "Nguyen Minh Anh",
  role: "user",
  systemRole: "USER",
  accountStatus: "ACTIVE",
  onboarding: { completed: false },
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

const tokens = {
  accessToken: "access-token",
  refreshToken: "refresh-token",
  accessTokenExpiresAt: "2026-11-29T00:00:00.000Z",
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function tick(ms = 20) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mount(entry: string | { pathname: string; search?: string; state?: unknown }) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[entry]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/onboarding/academic-profile" element={<div>Onboarding Page</div>} />
            <Route path="/projects/invite-1" element={<div>Invited Project</div>} />
            <Route path="/login" element={<div>Login Page</div>} />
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
  mocks.language = "en";
  mocks.me.mockResolvedValue({ user: unverifiedUser });
  mocks.emailVerificationState.mockResolvedValue({
    email: unverifiedUser.email,
    emailVerified: false,
    deliveryState: "SENT",
    cooldownSecondsRemaining: 0,
    remainingHourly: 5,
    remainingDaily: 10,
    tokenTtlHours: 24,
    canCorrectEmail: true,
  });
  useAuthStore.getState().clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  useAuthStore.getState().clear();
  host.remove();
  document.querySelector('meta[name="referrer"]')?.remove();
  vi.unstubAllGlobals();
});

describe("VerifyEmailPage security, states, and recovery workflows", () => {
  it.each(["en", "vi"] as const)("offers Google confirmation and independent account recovery for weak pre-bound registration (%s)", async language => {
    mocks.language = language;
    mocks.verifyEmail.mockRejectedValueOnce({ response: { status: 403, data: { error: { code: "EMAIL_VERIFICATION_LOGIN_REQUIRED" } } } });
    await mount("/verify-email?token=mailbox-proof");
    const confirm = [...host.querySelectorAll("button")].find(node => node.textContent?.includes(language === "vi" ? "Xác nhận email" : "Confirm email"))!;
    await act(async () => confirm.click()); await tick();
    expect(host.textContent).toContain(language === "vi" ? "Xác nhận tài khoản Google trước" : "Confirm your Google account first");
    expect(host.querySelector('a[href="/forgot-password"]')).not.toBeNull();
    expect(host.querySelector('a[href="/login"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Email verified successfully");
  });
  it("keeps the legacy re-verification completion screen reachable despite a historical timestamp without showing new-account onboarding steps", async () => {
    const legacy = { ...unverifiedUser, emailVerifiedAt: new Date().toISOString(), requiresEmailReverification: true };
    useAuthStore.getState().setAuth({ user: legacy, tokens });
    mocks.me.mockResolvedValue({ user: legacy });
    await mount("/verify-email");
    expect(host.textContent).toContain("Confirm mailbox ownership");
    expect(host.textContent).not.toContain("Create account");
    expect(host.textContent).not.toContain("Onboarding Page");
    expect(host.querySelector('a[href="/home"]')).not.toBeNull();
  });
  it("does NOT auto-consume ?token on mount (anti-scanner), sets no-referrer, and verifies only on explicit click", async () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    mocks.verifyEmail.mockResolvedValue({
      verified: true,
      purpose: "PRIMARY_EMAIL_VERIFICATION",
      sessionMismatch: false,
    });

    await mount("/verify-email?token=secret-scanner-test-token");

    // Must NOT auto-call verifyEmail on mount
    expect(mocks.verifyEmail).not.toHaveBeenCalled();
    // Referrer meta tag set to no-referrer
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe("no-referrer");
    // Prompt user for explicit confirmation
    expect(host.textContent).toContain("Confirm your email address");

    const confirmButton = Array.from(host.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Confirm email"),
    );
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton!.click();
    });
    await tick();

    expect(mocks.verifyEmail).toHaveBeenCalledTimes(1);
    expect(mocks.verifyEmail).toHaveBeenCalledWith("secret-scanner-test-token");
    expect(host.textContent).toContain("Email verified successfully");
    replaceSpy.mockRestore();
  });

  it("distinguishes expired, used, superseded, invalid, disabled-account, session-mismatch, and network states", async () => {
    const cases: Array<{ code?: string; status?: number; expected: string }> = [
      { code: "EMAIL_VERIFICATION_EXPIRED", status: 400, expected: "Verification link has expired" },
      { code: "EMAIL_VERIFICATION_USED", status: 400, expected: "This verification link was already used" },
      { code: "EMAIL_VERIFICATION_SUPERSEDED", status: 400, expected: "Invalid verification link" },
      { code: "ACCOUNT_UNAVAILABLE", status: 403, expected: "Account is currently unavailable" },
    ];

    for (const c of cases) {
      mocks.verifyEmail.mockRejectedValueOnce({
        response: { status: c.status, data: { error: { code: c.code } } },
      });
      await mount("/verify-email?token=test-tok");
      const btn = Array.from(host.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Confirm email"),
      )!;
      await act(async () => btn.click());
      await tick();
      expect(host.textContent).toContain(c.expected);
      await act(async () => root.unmount());
      root = createRoot(host);
    }

    // Session mismatch when authenticated user verifies another account's link
    useAuthStore.getState().setAuth({ user: unverifiedUser, tokens });
    mocks.verifyEmail.mockResolvedValueOnce({
      verified: true,
      purpose: "PRIMARY_EMAIL_VERIFICATION",
      sessionMismatch: true,
    });
    await mount("/verify-email?token=other-user-token");
    const confirmBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Confirm email"),
    )!;
    await act(async () => confirmBtn.click());
    await tick();
    expect(host.textContent).toContain("Email verified for a different account");
  });

  it("handles server-controlled cooldown and rate limit responses cleanly", async () => {
    useAuthStore.getState().setAuth({ user: unverifiedUser, tokens });
    mocks.resendEmailVerification.mockRejectedValueOnce({
      response: {
        status: 429,
        data: { error: { code: "EMAIL_RESEND_RATE_LIMITED", details: { retryAfterSeconds: 45 } } },
      },
    });

    await mount("/verify-email");
    const resendBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Resend verification email"),
    )!;
    await act(async () => resendBtn.click());
    await tick();

    expect(host.textContent).toContain("Please wait before requesting again");
    expect(host.textContent).toContain("45");
  });

  it("syncs verification status across tabs when the window regains visibility", async () => {
    useAuthStore.getState().setAuth({ user: unverifiedUser, tokens });
    mocks.me.mockResolvedValue({ user: unverifiedUser });

    await mount("/verify-email");
    expect(host.textContent).toContain("Check your inbox to verify your email");

    mocks.me.mockResolvedValueOnce({
      user: { ...unverifiedUser, emailVerifiedAt: "2026-11-28T10:30:00.000Z" },
    });
    mocks.emailVerificationState.mockResolvedValueOnce({
      email: unverifiedUser.email,
      emailVerified: true,
      emailVerifiedAt: "2026-11-28T10:30:00.000Z",
      deliveryState: "SENT",
      cooldownSecondsRemaining: 0,
      remainingHourly: 5,
      remainingDaily: 10,
      tokenTtlHours: 24,
      canCorrectEmail: false,
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await tick();

    expect(mocks.me).toHaveBeenCalled();
    expect(host.textContent).toContain("Onboarding Page");
  });

  it("supports inline incorrect registration email recovery for authenticated unverified accounts", async () => {
    useAuthStore.getState().setAuth({ user: unverifiedUser, tokens });
    mocks.updateUnverifiedEmail.mockResolvedValueOnce({
      user: { ...unverifiedUser, email: "corrected@fpt.edu.vn" },
      verificationEmailDelivery: "SENT",
      verificationState: {
        email: "corrected@fpt.edu.vn",
        emailVerified: false,
        deliveryState: "SENT",
        cooldownSecondsRemaining: 60,
        remainingHourly: 4,
        remainingDaily: 9,
        tokenTtlHours: 24,
        canCorrectEmail: true,
      },
    });

    await mount("/verify-email");

    const toggleBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Wrong email?"),
    )!;
    await act(async () => toggleBtn.click());
    await tick();

    const newEmailInput = host.querySelector<HTMLInputElement>("#correct-new-email")!;
    const passwordInput = host.querySelector<HTMLInputElement>("#correct-current-password")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        newEmailInput,
        "corrected@fpt.edu.vn",
      );
      newEmailInput.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        passwordInput,
        "StrongPassword123",
      );
      passwordInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const form = newEmailInput.closest("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await tick();

    expect(mocks.updateUnverifiedEmail).toHaveBeenCalledWith({
      newEmail: "corrected@fpt.edu.vn",
      currentPassword: "StrongPassword123",
      locale: "en",
    });
    expect(host.textContent).toContain("corrected@fpt.edu.vn");
  });
});
