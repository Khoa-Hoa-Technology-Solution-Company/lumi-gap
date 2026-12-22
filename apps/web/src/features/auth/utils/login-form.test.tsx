// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LoginForm } from "../components/login-form";

const mocks = vi.hoisted(() => ({ login: vi.fn(), setAuth: vi.fn(), toastError: vi.fn() }));
vi.mock("../api/auth.api", () => ({
  authApi: { login: mocks.login, googleAuthorizationUrl: () => "/auth/google" },
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: Object.assign(
    (select: (state: unknown) => unknown) => select({ setAuth: mocks.setAuth, user: null, tokens: null }),
    { getState: () => ({ user: null, tokens: null }) },
  ),
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;

async function tick() {
  await act(async () => {
    await new Promise(r => setTimeout(r, 15));
  });
}

async function mount() {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/login"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route path="/login" element={<LoginForm />} />
            <Route path="/forgot-password" element={<div>forgot</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await tick();
}

async function fill(email = "user@example.test", password = "WrongPassword@1") {
  for (const [name, value] of [["email", email], ["password", password]]) {
    const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
}

async function submit() {
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await tick();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
});

it("shows a single clear invalid-credentials error on 401 without the Google/Reset-password notice box or duplicate toast", async () => {
  mocks.login.mockRejectedValue({ response: { status: 401, data: { error: { message: "Invalid credentials" } } } });
  await mount();
  await fill();
  await submit();

  const alert = host.querySelector('[role="alert"]');
  expect(alert?.textContent).toBe("Invalid email or password. Please try again.");
  expect(host.textContent).not.toContain("If you used Google before");
  expect(host.textContent).not.toContain("Reset password");
  expect(mocks.toastError).not.toHaveBeenCalled();
});

it("shows rate-limit error inline without firing a duplicate toast", async () => {
  mocks.login.mockRejectedValue({ response: { status: 429, data: { error: { message: "Too many login attempts" } } } });
  await mount();
  await fill();
  await submit();

  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Too many login attempts");
  expect(mocks.toastError).not.toHaveBeenCalled();
});

it("trims whitespace on email before logging in and validates invalid email format client-side", async () => {
  mocks.login.mockResolvedValue({ user: { id: "u1", role: "user" }, tokens: { accessToken: "a", refreshToken: "r" } });
  await mount();
  const demoPassword = "sample login fixture";
  await fill("not-an-email", demoPassword);
  await submit();
  expect(mocks.login).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Please enter a valid email address.");

  await fill("  mentor.data@lumigap.test  ", demoPassword);
  await submit();
  expect(mocks.login).toHaveBeenCalledWith({ email: "mentor.data@lumigap.test", password: demoPassword });
});

it("maps 400 VALIDATION_ERROR ('Invalid request payload') to a friendly message instead of exposing raw payload errors", async () => {
  mocks.login.mockRejectedValue({
    response: {
      status: 400,
      data: { error: { code: "VALIDATION_ERROR", message: "Invalid request payload", details: { fieldErrors: { email: ["Invalid email"] } } } },
    },
  });
  await mount();
  await fill("user@example.test", "Password@123");
  await submit();

  expect(host.textContent).not.toContain("Invalid request payload");
  expect(host.textContent).toContain("Please enter a valid email address.");

  mocks.login.mockRejectedValue({
    response: {
      status: 400,
      data: { error: { code: "VALIDATION_ERROR", message: "Invalid request payload" } },
    },
  });
  await submit();
  expect(host.textContent).not.toContain("Invalid request payload");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    "Please check your email and password format and try again.",
  );
});

it("shows friendly messages for network and 5xx errors", async () => {
  mocks.login.mockRejectedValue(new Error("Network Error"));
  await mount();
  await fill("user@example.test", "Password@123");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    "Unable to connect to the server. Please check your connection and try again.",
  );

  mocks.login.mockRejectedValue({ response: { status: 503, data: { error: { message: "Unavailable" } } } });
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    "Sign-in is temporarily unavailable. Please try again in a moment.",
  );
});
