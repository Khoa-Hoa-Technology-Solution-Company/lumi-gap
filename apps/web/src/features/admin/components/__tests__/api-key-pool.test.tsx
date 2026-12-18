// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformApiKey, PlatformApiKeySettings } from "@trend/shared-types";
import { ApiKeyPool } from "../api-key-pool";

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), test: vi.fn(), remove: vi.fn(), refresh: vi.fn(), importMany: vi.fn(), removeMany: vi.fn() }));
vi.mock("../../api/api-keys.api", () => ({ apiKeysApi: mocks }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string, values?: Record<string, unknown>) => values ? key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name] ?? "")) : key,
  }),
}));

const key = (overrides: Partial<PlatformApiKey>): PlatformApiKey => ({
  id: "k1", provider: "GEMINI", label: "Primary", keyHint: "AbCd", priority: 10, purpose: "ALL", baseUrl: null, model: null, isEnabled: true, status: "ACTIVE", inUse: true,
  cooldownUntil: null, lastError: null, lastErrorAt: null, lastUsedAt: null, successCount: 12, failureCount: 0,
  createdAt: "2026-11-28T00:00:00.000Z", updatedAt: "2026-11-28T00:00:00.000Z", ...overrides,
});
const settings: PlatformApiKeySettings = {
  providers: [
    { provider: "GEMINI", hasEnvKey: true, usingEnvKey: false, keys: [
      key({}),
      key({ id: "k2", label: "Backup", keyHint: "WxYz", priority: 20, status: "COOLDOWN", inUse: false, cooldownUntil: "2026-11-28T10:00:00.000Z", lastError: "Gemini denied access (403): billing", lastErrorAt: "2026-11-28T09:00:00.000Z", failureCount: 1 }),
    ] },
    { provider: "OPENALEX", hasEnvKey: false, usingEnvKey: false, keys: [] },
    { provider: "OPENAI_COMPATIBLE", hasEnvKey: false, usingEnvKey: false, keys: [] },
  ],
};

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.list.mockResolvedValue(settings);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><ApiKeyPool /></QueryClientProvider>));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const button = (label: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll("button")].find((element) => element.textContent?.trim() === label || element.getAttribute("aria-label") === label) as HTMLButtonElement;
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Lets React and pending promises settle until [done] holds, failing after [timeoutMs] instead of guessing a tick count. */
async function until(done: () => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for the expected UI state");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
}

describe("ApiKeyPool", () => {
  it("shows each key's state without revealing the secret, and the providers without keys", () => {
    const gemini = container.querySelector('[aria-labelledby="api-keys-GEMINI"]')!;
    expect(gemini.textContent).toContain("Primary");
    expect(gemini.textContent).toContain("••••AbCd");
    expect(gemini.textContent).toContain("In use");
    expect(gemini.textContent).toContain("Cooling down");
    expect(gemini.textContent).toContain("Gemini denied access (403): billing");
    expect(gemini.textContent).toContain("Env key set (last fallback)");
    const openAlex = container.querySelector('[aria-labelledby="api-keys-OPENALEX"]')!;
    expect(openAlex.textContent).toContain("No usable key");
    expect(openAlex.textContent).toContain("No keys yet. Add a key to enable this provider.");
  });

  it("adds a key, then reports the provider's test result", async () => {
    mocks.create.mockResolvedValue({ ok: false, message: "OpenAlex rejected the api_key (401)", key: key({ provider: "OPENALEX" }) });
    const openAlex = container.querySelector('[aria-labelledby="api-keys-OPENALEX"]')!;
    await act(async () => button("Add key", openAlex).click());
    const inputs = openAlex.querySelector("form")!.querySelectorAll("input");
    await act(async () => { type(inputs[0] as HTMLInputElement, "Main"); type(inputs[1] as HTMLInputElement, "secret-openalex-key"); });
    await act(async () => { (openAlex.querySelector("form") as HTMLFormElement).requestSubmit(); });
    expect(mocks.create).toHaveBeenCalledWith({ provider: "OPENALEX", label: "Main", apiKey: "secret-openalex-key", priority: 10 });
    expect(openAlex.textContent).toContain("Key saved, but the test failed: OpenAlex rejected the api_key (401)");
  });

  it("adds an extraction endpoint with its base URL and model, without a JSON import", async () => {
    mocks.create.mockResolvedValue({ ok: true, message: "ok", key: key({ provider: "OPENAI_COMPATIBLE" }) });
    const endpoint = container.querySelector('[aria-labelledby="api-keys-OPENAI_COMPATIBLE"]')!;
    expect(button("Import JSON", endpoint)).toBeUndefined();
    expect(endpoint.textContent).toContain("Extraction uses Gemini now");
    await act(async () => button("Add endpoint", endpoint).click());
    const field = (id: string) => endpoint.querySelector(`#${id}`) as HTMLInputElement;
    await act(async () => {
      type(field("api-key-label"), "LM Studio");
      type(field("api-key-base-url"), "http://localhost:1234/v1");
      type(field("api-key-model"), "qwen2.5-7b-instruct");
      type(field("api-key-secret"), "lm-studio-key");
    });
    await act(async () => { (endpoint.querySelector("form") as HTMLFormElement).requestSubmit(); });
    expect(mocks.create).toHaveBeenCalledWith({ provider: "OPENAI_COMPATIBLE", label: "LM Studio", apiKey: "lm-studio-key", priority: 10, baseUrl: "http://localhost:1234/v1", model: "qwen2.5-7b-instruct" });
  });

  it.each(["EMBED", "KNOWLEDGE_EMBED"])("imports %s keys from a JSON file with the chosen priority", async (poolPurpose) => {
    mocks.importMany.mockResolvedValue({ created: 1, skipped: [{ label: "Dup", reason: "ALREADY_IN_POOL" }] });
    const gemini = container.querySelector('[aria-labelledby="api-keys-GEMINI"]')!;
    const file = new File([JSON.stringify([{ projectId: "p1", keyName: "Batch", apiKey: "fake-key-import01" }, { keyName: "Dup", apiKey: "fake-key-import02" }])], "keys.json", { type: "application/json" });
    const picker = gemini.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(picker, "files", { value: [file], configurable: true });
    await act(async () => { picker.dispatchEvent(new Event("change", { bubbles: true })); });
    // Reading the file is asynchronous and can take more than one tick on a busy runner.
    await until(() => Boolean(gemini.textContent?.includes("2 keys read from keys.json")));
    expect(gemini.textContent).toContain("2 keys read from keys.json");
    expect(gemini.textContent).not.toContain("fake-key-import01");
    const form = gemini.querySelector('form[aria-label="Import keys from JSON"]') as HTMLFormElement;
    const purpose = form.querySelector("select") as HTMLSelectElement;
    purpose.value = poolPurpose;
    await act(async () => { purpose.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { form.requestSubmit(); });
    expect(mocks.importMany).toHaveBeenCalledWith({ provider: "GEMINI", priority: 30, purpose: poolPurpose, keys: [
      { label: "Batch · p1", apiKey: "fake-key-import01" },
      { label: "Dup", apiKey: "fake-key-import02" },
    ] });
    await until(() => Boolean(gemini.textContent?.includes("Imported 1 keys, skipped 1")));
    expect(gemini.textContent).toContain("Imported 1 keys, skipped 1");
  });

  it("selects keys in bulk and deletes them only after a confirmation", async () => {
    mocks.removeMany.mockResolvedValue({ deleted: 1 });
    const gemini = container.querySelector('[aria-labelledby="api-keys-GEMINI"]')!;
    await act(async () => button("Cooling down (1)", gemini).click());
    expect(gemini.textContent).toContain("1 selected");
    await act(async () => button("Delete selected", gemini).click());
    expect(mocks.removeMany).not.toHaveBeenCalled();
    await act(async () => button("Confirm: delete 1 keys permanently", gemini).click());
    expect(mocks.removeMany).toHaveBeenCalledWith(["k2"]);
    expect(gemini.textContent).toContain("Deleted 1 keys.");
    // Select all, through the header checkbox.
    const all = gemini.querySelector('[role="toolbar"] input[type="checkbox"]') as HTMLInputElement;
    await act(async () => all.click());
    expect(gemini.textContent).toContain("2 selected");
  });

  it("tests and disables a key", async () => {
    mocks.test.mockResolvedValue({ ok: true, message: "ok", key: key({ id: "k2" }) });
    mocks.update.mockResolvedValue(key({ isEnabled: false, status: "DISABLED" }));
    const rows = container.querySelectorAll('[aria-labelledby="api-keys-GEMINI"] li');
    await act(async () => button("Test", rows[1]!).click());
    expect(mocks.test).toHaveBeenCalledWith("k2");
    expect(container.textContent).toContain("“Backup” works and is in rotation.");
    await act(async () => button("Disable", rows[0]!).click());
    expect(mocks.update).toHaveBeenCalledWith("k1", { isEnabled: false });
  });

  it("asks for confirmation before deleting", async () => {
    mocks.remove.mockResolvedValue(undefined);
    const row = container.querySelectorAll('[aria-labelledby="api-keys-GEMINI"] li')[0]!;
    await act(async () => button("Delete", row).click());
    expect(mocks.remove).not.toHaveBeenCalled();
    await act(async () => button("Confirm delete", row).click());
    expect(mocks.remove).toHaveBeenCalledWith("k1");
  });
});
