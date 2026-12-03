// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNotifications } from "./use-notifications";
import { notificationLocale } from "../api/notifications.api";

const mocks = vi.hoisted(() => ({ list: vi.fn(async (_locale?: string) => []), language: "en" }));
vi.mock("../api/notifications.api", async (importActual) => ({
  ...(await importActual<object>()),
  notificationsApi: { list: mocks.list },
}));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "recipient" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: mocks.language, t: (key: string) => key }) }));

function Notifications() { useNotifications(); return null; }

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  mocks.list.mockClear();
  mocks.language = "en";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => {
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});

async function mount() {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = async () => {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><Notifications /></QueryClientProvider>);
      await tick();
    });
  };
  await render();
  return { render, unmount: async () => { await act(async () => root.unmount()); client.clear(); } };
}

it("fetches fresh notifications when the recipient returns to a recently viewed window", async () => {
  focusManager.setFocused(false);
  const view = await mount();
  try {
    expect(mocks.list).toHaveBeenCalledTimes(1);
    await act(async () => {
      focusManager.setFocused(true);
      await tick();
    });
    expect(mocks.list).toHaveBeenCalledTimes(2);
  } finally {
    await view.unmount();
  }
});

it("asks for the text in the interface language and refetches when it changes", async () => {
  mocks.language = "vi";
  const view = await mount();
  try {
    expect(mocks.list).toHaveBeenLastCalledWith("vi");
    mocks.language = "en";
    await view.render();
    await act(tick);
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(mocks.list).toHaveBeenLastCalledWith("en");
  } finally {
    await view.unmount();
  }
});

it("does not refetch when the language is unchanged", async () => {
  const view = await mount();
  try {
    await view.render();
    await act(tick);
    expect(mocks.list).toHaveBeenCalledTimes(1);
  } finally {
    await view.unmount();
  }
});

it("reads English for interface languages the server does not write", () => {
  expect(notificationLocale("vi")).toBe("vi");
  expect(notificationLocale("en")).toBe("en");
  expect(notificationLocale("fr")).toBe("en");
  expect(notificationLocale("ja")).toBe("en");
});
