// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { User } from "@trend/shared-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordPage } from "@/pages/reset-password";
import { useAuthStore } from "@/stores/auth-store";

const mocks = vi.hoisted(() => ({
  resetPassword: vi.fn(),
}));

vi.mock("@/features/auth", async () => {
  const actual = await vi.importActual<typeof import("@/features/auth")>("@/features/auth");
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      resetPassword: mocks.resetPassword,
    },
  };
});

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string) => key,
    setLanguage: vi.fn(),
  }),
}));

const sampleUser: User = {
  id: "user-1",
  email: "user@lumigap.test",
  fullName: "Test User",
  role: "user",
  systemRole: "USER",
  accountStatus: "ACTIVE",
  onboarding: { completed: true },
  emailVerifiedAt: "2026-12-01T00:00:00.000Z",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

let host: HTMLDivElement;
let root: Root;
let latestSearch = "";

function LocationProbe() {
  const location = useLocation();
  latestSearch = location.search;
  return null;
}

async function tick(ms = 25) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  latestSearch = "";
  useAuthStore.getState().setAuth({
    user: sampleUser,
    tokens: {
      accessToken: "stale-access",
      refreshToken: "stale-refresh",
      accessTokenExpiresAt: "2026-12-05T00:00:00.000Z",
    },
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useAuthStore.getState().clear();
  host.remove();
  document.querySelector('meta[name="referrer"]')?.remove();
  vi.unstubAllGlobals();
});

describe("ResetPasswordPage security hardening", () => {
  it("strips ?token= from URL, enforces no-referrer, and clears local auth store after password reset", async () => {
    mocks.resetPassword.mockResolvedValueOnce(undefined);

    await act(async () => {
      root.render(
        <MemoryRouter
          initialEntries={["/reset-password?token=reset-token-secret"]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <LocationProbe />
          <Routes>
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>,
      );
    });
    await tick();

    expect(latestSearch).toBe("");
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe("no-referrer");

    const inputs = host.querySelectorAll<HTMLInputElement>("input[type='password']");
    expect(inputs.length).toBe(2);
    await act(async () => {
      setInputValue(inputs[0]!, "ResetStrongPass123!");
      setInputValue(inputs[1]!, "ResetStrongPass123!");
    });
    await tick();

    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await tick();

    expect(mocks.resetPassword).toHaveBeenCalledWith("reset-token-secret", "ResetStrongPass123!");
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().tokens).toBeNull();
    expect(host.textContent).toContain("Password updated");
  });
});
