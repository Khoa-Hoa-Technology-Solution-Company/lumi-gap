// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivateAccountPage } from "@/pages/activate-account";
import { useAuthStore } from "@/stores/auth-store";

const mocks = vi.hoisted(() => ({
  inspectAccountInvitation: vi.fn(),
  activateAccount: vi.fn(),
  language: "vi" as "vi" | "en",
}));

vi.mock("@/features/auth", async () => {
  const actual = await vi.importActual<typeof import("@/features/auth")>("@/features/auth");
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      inspectAccountInvitation: mocks.inspectAccountInvitation,
      activateAccount: mocks.activateAccount,
    },
  };
});

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: mocks.language,
    t: (key: string) => key,
    setLanguage: vi.fn(),
  }),
}));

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

async function mount(initialPath: string) {
  await act(async () => {
    root.render(
      <MemoryRouter
        initialEntries={[initialPath]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <LocationProbe />
        <Routes>
          <Route path="/activate-account" element={<ActivateAccountPage />} />
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>,
    );
  });
  await tick();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.language = "vi";
  latestSearch = "";
  useAuthStore.getState().clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.querySelector('meta[name="referrer"]')?.remove();
  vi.unstubAllGlobals();
});

describe("ActivateAccountPage", () => {
  it("strips ?token= from the URL, sets no-referrer, and activates a standard user invitation", async () => {
    mocks.inspectAccountInvitation.mockResolvedValueOnce({
      valid: true,
      fullName: "Nguyễn Văn A",
      maskedEmail: "n***@fpt.edu.vn",
      intendedRole: "USER",
      expiresAt: "2026-12-07T10:00:00.000Z",
      status: "PENDING",
    });
    mocks.activateAccount.mockResolvedValueOnce({
      activated: true,
      email: "nguyenvana@fpt.edu.vn",
      awaitingAdminConfirmation: false,
    });

    await mount("/activate-account?token=raw-secret-token-123");

    expect(latestSearch).toBe("");
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe("no-referrer");
    expect(mocks.inspectAccountInvitation).toHaveBeenCalledWith("raw-secret-token-123");
    expect(host.textContent).toContain("Nguyễn Văn A");
    expect(host.textContent).toContain("n***@fpt.edu.vn");

    const inputs = host.querySelectorAll<HTMLInputElement>("input[type='password']");
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      setInputValue(inputs[0]!, "StrongPassword123!");
      setInputValue(inputs[1]!, "StrongPassword123!");
    });
    await tick();

    const form = host.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await tick();

    expect(mocks.activateAccount).toHaveBeenCalledWith("raw-secret-token-123", "StrongPassword123!");
    expect(host.textContent).toContain("Kích hoạt tài khoản thành công");
  });

  it("displays the two-step administrator confirmation notice for ADMIN invitations", async () => {
    mocks.language = "en";
    mocks.inspectAccountInvitation.mockResolvedValueOnce({
      valid: true,
      fullName: "Candidate Admin",
      maskedEmail: "a***@lumigap.io.vn",
      intendedRole: "ADMIN",
      expiresAt: "2026-12-07T10:00:00.000Z",
      status: "PENDING",
    });
    mocks.activateAccount.mockResolvedValueOnce({
      activated: true,
      email: "admin-candidate@lumigap.io.vn",
      awaitingAdminConfirmation: true,
    });

    await mount("/activate-account?token=admin-token-456");

    expect(host.textContent).toContain("Activate administrator invitation");

    const inputs = host.querySelectorAll<HTMLInputElement>("input[type='password']");
    await act(async () => {
      setInputValue(inputs[0]!, "AdminSecurePass123!");
      setInputValue(inputs[1]!, "AdminSecurePass123!");
    });
    await tick();

    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await tick();

    expect(host.textContent).toContain("Awaiting administrator role confirmation");
  });

  it.each([
    ["INVITATION_EXPIRED", "Liên kết kích hoạt đã hết hạn"],
    ["INVITATION_USED", "Tài khoản đã được kích hoạt"],
    ["INVITATION_REVOKED", "Lời mời đã bị thu hồi"],
  ])("renders dedicated error state for %s", async (code, expectedText) => {
    mocks.inspectAccountInvitation.mockRejectedValueOnce({
      response: { status: 400, data: { error: { code } } },
    });

    await mount("/activate-account?token=bad-token");
    expect(host.textContent).toContain(expectedText);
  });
});
