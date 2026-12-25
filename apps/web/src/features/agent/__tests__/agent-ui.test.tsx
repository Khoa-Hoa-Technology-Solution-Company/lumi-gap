// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentConversation, AgentConversationDetail, AgentSettings } from "@trend/shared-types";
import { HomeAgentChat } from "../components/home-agent-chat";
import { AgentLauncher } from "../components/agent-launcher";
import { useAgentMascotStore } from "../hooks/use-agent-mascot";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Session groups use local calendar days. Test just after midnight with real
// async timers so the query and Radix interactions can still settle normally.
const fixtureNow = new Date(2026, 11, 25, 0, 30);
const now = fixtureNow.getTime();
const sampleConversations: AgentConversation[] = [
  { id: "c-today", title: "Vietnamese RAG papers", lastMessageAt: new Date(now - 5 * 60_000).toISOString(), createdAt: new Date(now - 10 * 60_000).toISOString() },
  { id: "c-yesterday", title: "Federated learning gaps", lastMessageAt: new Date(2026, 11, 24, 23, 45).toISOString(), createdAt: new Date(2026, 11, 24, 23, 30).toISOString() },
  { id: "c-old", title: "Transformer scaling laws", lastMessageAt: new Date(now - 15 * 86_400_000).toISOString(), createdAt: new Date(now - 15 * 86_400_000).toISOString() },
  { id: "c-old-2", title: "Graph neural networks review", lastMessageAt: new Date(now - 20 * 86_400_000).toISOString(), createdAt: new Date(now - 20 * 86_400_000).toISOString() },
];

const sampleSettings: AgentSettings = {
  memoryEnabled: true,
  persona: "assistant",
  customInstructions: null,
  habits: { tools: {}, topics: {} },
  rules: [],
  memoryCount: 0,
};

const apiMocks = vi.hoisted(() => ({
  conversations: vi.fn<() => Promise<AgentConversation[]>>(),
  conversation: vi.fn<(id: string) => Promise<AgentConversationDetail>>(),
  deleteConversation: vi.fn<(id: string) => Promise<void>>(),
  clearConversations: vi.fn<() => Promise<void>>(),
  settings: vi.fn<() => Promise<AgentSettings>>(),
  updateSettings: vi.fn<(body: { persona?: AgentSettings["persona"] }) => Promise<AgentSettings>>(),
  send: vi.fn(),
}));

vi.mock("../api/agent.api", () => ({
  agentApi: apiMocks,
  agentKeys: {
    conversations: ["agent", "conversations"] as const,
    conversation: (id: string) => ["agent", "conversation", id] as const,
    settings: ["agent", "settings"] as const,
    memories: ["agent", "memories"] as const,
  },
  agentErrorMessage: () => "Error",
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string, values?: Record<string, unknown>) =>
      key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? "")),
  }),
}));

let root: Root | undefined;
let container: HTMLDivElement;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderWithProviders(ui: React.ReactNode, initialPath = "/trends") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initialPath]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {ui}
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(fixtureNow);
  window.localStorage.clear();
  useAgentMascotStore.setState({ animated: true });
  apiMocks.conversations.mockResolvedValue(sampleConversations);
  apiMocks.conversation.mockImplementation(async (id) => {
    const base = sampleConversations.find((c) => c.id === id) ?? sampleConversations[0]!;
    return {
      ...base,
      messages: [
        { id: `m-${id}`, conversationId: id, role: "assistant", content: `Loaded ${id}`, metadata: null, actions: [], createdAt: new Date().toISOString() },
      ],
    };
  });
  apiMocks.deleteConversation.mockResolvedValue(undefined);
  apiMocks.clearConversations.mockResolvedValue(undefined);
  apiMocks.settings.mockResolvedValue(sampleSettings);
  apiMocks.updateSettings.mockImplementation(async ({ persona }) => ({ ...sampleSettings, persona: persona ?? "assistant" }));
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  container?.remove();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("LumiGap Agent redesigned UI", () => {
  it("exposes mode dropdown and session switcher inside HomeAgentChat composer", async () => {
    await renderWithProviders(<HomeAgentChat />, "/home");

    const modeTrigger = container.querySelector<HTMLButtonElement>('button[aria-label^="Conversation mode:"]');
    expect(modeTrigger).not.toBeNull();
    expect(modeTrigger?.textContent).toContain("Balanced assistant");

    // Open persona menu via keyboard (Radix DropdownMenu) and choose Research expert
    await act(async () => modeTrigger!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    const expertItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find((el) =>
      el.textContent?.includes("Research expert"),
    );
    expect(expertItem).toBeDefined();
    await act(async () => expertItem!.click());
    expect(apiMocks.updateSettings).toHaveBeenCalledWith({ persona: "expert" });

    // Open recent sessions popover and resume a conversation inline
    const sessionTrigger = container.querySelector<HTMLButtonElement>('button[aria-label="Recent sessions"]');
    expect(sessionTrigger).not.toBeNull();
    await act(async () => sessionTrigger!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    await flush();

    const sessionBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
      btn.textContent?.includes("Vietnamese RAG papers"),
    );
    expect(sessionBtn).toBeDefined();
    await act(async () => sessionBtn!.click());
    await flush();

    expect(apiMocks.conversation).toHaveBeenCalledWith("c-today");
    expect(container.textContent).toContain("Loaded c-today");
  });

  it("manages sessions with grouping, search, 2-step delete, and Escape handling in AgentLauncher", async () => {
    await renderWithProviders(<AgentLauncher />, "/trends");

    // Opens from the floating dock pill
    const launcherBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Open LumiGap Agent"]');
    expect(launcherBtn).not.toBeNull();
    await act(async () => launcherBtn!.click());

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    // Mode picker lives inside composer toolbar (dropdown trigger), not a bulky 3-pill strip
    expect(dialog!.querySelector('button[aria-label^="Conversation mode:"]')).not.toBeNull();

    // Open sessions drawer
    const toggleSessions = dialog!.querySelector<HTMLButtonElement>('button[aria-label="Show sessions"]')!;
    await act(async () => toggleSessions.click());
    await flush();

    const drawer = dialog!.querySelector('aside[aria-label="Sessions"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.textContent).toContain("Today");
    expect(drawer!.textContent).toContain("Yesterday");
    expect(drawer!.textContent).toContain("Older");

    // Search filters sessions
    const searchInput = drawer!.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(searchInput, "Federated");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(drawer!.textContent).toContain("Federated learning gaps");
    expect(drawer!.textContent).not.toContain("Vietnamese RAG papers");

    // 2-step delete confirmation prevents accidental deletes
    const deleteBtn = drawer!.querySelector<HTMLButtonElement>('button[aria-label="Delete conversation"]')!;
    await act(async () => deleteBtn.click());
    expect(apiMocks.deleteConversation).not.toHaveBeenCalled();

    const confirmBtn = drawer!.querySelector<HTMLButtonElement>('button[aria-label="Confirm delete"]')!;
    await act(async () => confirmBtn.click());
    expect(apiMocks.deleteConversation).toHaveBeenCalledWith("c-yesterday");

    // Escape closes the drawer first, keeping the dialog open; a second Escape closes the dialog
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector('aside[aria-label="Sessions"]')).toBeNull();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("lets the user toggle owl animations off, and animates thinking -> speaking on send/reply", async () => {
    let resolveSend!: (value: unknown) => void;
    apiMocks.send.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve; }));

    await renderWithProviders(<HomeAgentChat />, "/home");

    // Owl mascot starts animated by default
    const mascot = container.querySelector(".lumi-owl-root");
    expect(mascot?.getAttribute("data-animated")).toBe("true");

    // Toggle "Owl animations" off from the mode dropdown
    const modeTrigger = container.querySelector<HTMLButtonElement>('button[aria-label^="Conversation mode:"]')!;
    await act(async () => modeTrigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    const toggleItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) =>
      el.textContent?.includes("Owl animations"),
    );
    expect(toggleItem).toBeDefined();
    await act(async () => toggleItem!.click());
    expect(container.querySelector(".lumi-owl-root")?.getAttribute("data-animated")).toBe("false");

    // Re-enable animations and submit a message to verify thinking -> speaking states
    await act(async () => toggleItem!.click());
    expect(container.querySelector(".lumi-owl-root")?.getAttribute("data-animated")).toBe("true");
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Hello Professor Owl");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    // Thinking state with lively waiting phrase and thinking owl
    expect(container.querySelector('[data-mood="thinking"]')).not.toBeNull();
    expect(container.textContent).toContain("Professor Owl is flipping through the LumiGap library for you…");

    // Resolve reply -> speaking state activates on the new assistant message
    const nowIso = new Date().toISOString();
    await act(async () => {
      resolveSend({
        conversation: { id: "c-live", title: "Hello Professor Owl", lastMessageAt: nowIso, createdAt: nowIso },
        userMessage: { id: "u-1", conversationId: "c-live", role: "user", content: "Hello Professor Owl", metadata: null, actions: [], createdAt: nowIso },
        assistantMessage: { id: "a-1", conversationId: "c-live", role: "assistant", content: "Welcome to LumiGap!", metadata: null, actions: [], createdAt: nowIso },
      });
    });
    await flush();

    expect(container.textContent).toContain("Welcome to LumiGap!");
    expect(container.textContent).not.toContain("Speaking…");
    expect(container.querySelector('[data-mood="thinking"]')).toBeNull();
    expect(container.querySelector('[data-mood="speaking"]')).not.toBeNull();
  });

  it("renders the Crocodile mascot on admin routes and animates speaking on reply without a Speaking label", async () => {
    let resolveSend!: (value: unknown) => void;
    apiMocks.send.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve; }));

    await renderWithProviders(<AgentLauncher />, "/admin/overview");

    // Floating button on /admin uses the Crocodile mascot
    expect(container.querySelector('[data-mascot="croc"]')).not.toBeNull();
    const launcherBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Open LumiGap Agent"]')!;
    await act(async () => launcherBtn.click());

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Check platform health");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(container.querySelector('[data-mascot="croc"][data-mood="thinking"]')).not.toBeNull();

    const nowIso = new Date().toISOString();
    await act(async () => {
      resolveSend({
        conversation: { id: "c-admin", title: "Check platform health", lastMessageAt: nowIso, createdAt: nowIso },
        userMessage: { id: "u-admin", conversationId: "c-admin", role: "user", content: "Check platform health", metadata: null, actions: [], createdAt: nowIso },
        assistantMessage: { id: "a-admin", conversationId: "c-admin", role: "assistant", content: "All workers and queues look healthy.", metadata: null, actions: [], createdAt: nowIso },
      });
    });
    await flush();

    expect(container.textContent).toContain("All workers and queues look healthy.");
    expect(container.textContent).not.toContain("Speaking…");
    expect(container.querySelector('[data-mascot="croc"][data-mood="speaking"]')).not.toBeNull();
  });
});
