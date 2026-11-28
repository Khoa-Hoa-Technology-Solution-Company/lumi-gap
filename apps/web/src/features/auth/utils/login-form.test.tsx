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
