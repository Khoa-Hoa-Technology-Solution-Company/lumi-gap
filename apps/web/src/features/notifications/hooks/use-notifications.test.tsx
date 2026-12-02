// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useNotifications } from "./use-notifications";

const mocks = vi.hoisted(() => ({ list: vi.fn(async () => []) }));
vi.mock("../api/notifications.api", () => ({ notificationsApi: { list: mocks.list } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "recipient" } }) }));

function Notifications() { useNotifications(); return null; }

it("fetches fresh notifications when the recipient returns to a recently viewed window", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  focusManager.setFocused(false);
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><Notifications /></QueryClientProvider>);
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(mocks.list).toHaveBeenCalledTimes(1);
    await act(async () => {
      focusManager.setFocused(true);
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(mocks.list).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    client.clear();
    focusManager.setFocused(undefined);
    vi.unstubAllGlobals();
  }
});
