// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResearchClassificationInput } from "@trend/shared-types";
import { ResearchClassificationFields, SupervisionTopicFields } from "../components/research-classification-fields";

const mocks = vi.hoisted(() => ({ get: vi.fn(), language: "en", fail: false, empty: false, loading: false, value: { nodeIds: [], keywordIds: [], skillIds: [] } as ResearchClassificationInput }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: mocks.language, t: (key: string) => key }) }));
vi.mock("@/services/api-client", () => ({ api: { get: mocks.get } }));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rows = [
  { id: id(1), name: "Computer Science", labelVi: "Khoa học máy tính", level: "field", context: "Physical Sciences", contextVi: "Khoa học tự nhiên", source: "OPENALEX" },
  { id: id(2), name: "Artificial Intelligence", level: "subfield", context: "Computer Science", source: "OPENALEX" },
  ...[3, 4, 5, 6].map(n => ({ id: id(n), name: `Software topic ${n}`, level: "topic", context: "Computer Science › Software", source: "OPENALEX" })),
  { id: id(7), name: "Systematic review", level: "keyword", context: "Keyword", source: "LOCAL" },
  { id: "systematic-review", name: "Systematic Review", level: "skill", context: "METHOD", source: "LUMIGAP" },
];
let root: Root, container: HTMLDivElement, client: QueryClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); mocks.language = "en"; mocks.fail = false; mocks.empty = false; mocks.loading = false;
  mocks.value = { nodeIds: [], keywordIds: [], skillIds: [] };
  mocks.get.mockReset().mockImplementation(async (_url, config) => {
    if (mocks.loading) return new Promise(() => {});
    if (mocks.fail) throw new Error("offline");
    const { level, q = "", ids } = config.params;
    return { data: { data: mocks.empty ? [] : rows.filter(row => ids ? ids.split(",").includes(row.id) : row.level === level && row.name.toLowerCase().includes(q.toLowerCase())) } };
  });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.unstubAllGlobals(); });
function Harness({ mode = "project" }: { mode?: "project" | "full" }) { const [value, setValue] = useState(mocks.value); mocks.value = value; return <ResearchClassificationFields mode={mode} value={value} onChange={setValue} />; }
async function settle(ms = 20) { await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); }); }
async function render(mode: "project" | "full" = "project") { await act(async () => root.render(<QueryClientProvider client={client}><Harness mode={mode} /></QueryClientProvider>)); await settle(); }
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(text))!;
async function change(element: HTMLInputElement | HTMLSelectElement, value: string) { await act(async () => { const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value); element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); }); }

it("shows field results immediately in project mode and keeps normalized keywords separate", async () => {
  await render(); expect(button("Computer Science")).toBeDefined();
  expect(mocks.get).toHaveBeenCalledWith("/research-catalog", { params: { level: "field", q: "" } });
  expect(container.textContent).toContain("Standardized keywords");
  expect(mocks.get.mock.calls.some(([, config]) => config.params.level === "keyword")).toBe(false);
});
it("searches the selected level, clears stale search on level change and shows hierarchy", async () => {
  await render(); const search = container.querySelector<HTMLInputElement>("input")!;
  await change(search, "unmatched"); await settle(280); await settle();
  expect(container.textContent).toContain("No matching entries");
  await change(container.querySelector("select")!, "subfield"); await settle();
  expect(search.value).toBe(""); expect(button("Artificial Intelligence").textContent).toContain("Computer Science");
});
it("selects and removes canonical IDs without mixing research keywords or parent selections", async () => {
  await render(); await act(async () => button("Computer Science").click()); await settle();
  expect(mocks.value).toEqual({ nodeIds: [id(1)], keywordIds: [], skillIds: [] });
  expect(container.textContent).toContain("All results shown are already selected");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Remove Computer Science"]')!.click()); await settle();
  expect(mocks.value.nodeIds).toEqual([]);
});
it("permits more than three taxonomy nodes and restores mixed-level saved labels", async () => {
  mocks.value.nodeIds = [id(2), id(3), id(4), id(5)]; await render();
  expect(container.querySelectorAll('[aria-label="Selected classifications"] button')).toHaveLength(4);
  expect(container.textContent).toContain("Artificial Intelligence"); expect(mocks.value.nodeIds).toHaveLength(4);
});
it("renders supplied Vietnamese names and hierarchy for both results and selections", async () => {
  mocks.language = "vi"; mocks.value.nodeIds = [id(1)]; await render();
  expect(container.querySelector('[aria-label="Remove Khoa học máy tính"]')).not.toBeNull();
  mocks.value.nodeIds = []; await act(async () => root.unmount()); root = createRoot(container); await render();
  expect(container.textContent).toContain("Khoa học tự nhiên");
});
it("explains an unsynced empty catalogue without displaying an unexplained blank area", async () => {
  mocks.empty = true; await render(); expect(container.textContent).toContain("No active catalogue entries yet");
});
it("retries a failed catalogue request without changing user selections", async () => {
  mocks.fail = true; await render(); expect(container.textContent).toContain("Catalogue unavailable");
  mocks.fail = false; await act(async () => button("Retry").click()); await settle();
  expect(button("Computer Science")).toBeDefined(); expect(mocks.value.nodeIds).toEqual([]);
});
it("shows loading and error/retry states while retaining saved references", async () => {
  mocks.fail = true; mocks.value.nodeIds = [id(3)]; await render();
  expect(container.textContent).toContain("Saved selections could not be loaded"); expect(mocks.value.nodeIds).toEqual([id(3)]);
  mocks.fail = false; await act(async () => button("Retry").click()); await settle();
  expect(container.textContent).toContain("Software topic 3");
});
it("shows a loading indicator until catalogue data arrives", async () => { mocks.loading = true; await render(); expect(container.textContent).toContain("Loading catalogue…"); });
it("retains full lecturer controls, curated methods and topic-only supervision preferences", async () => {
  await render("full"); expect(mocks.get).not.toHaveBeenCalled();
  const labels = [...container.querySelectorAll("label")];
  const input = document.getElementById(labels.find(l => l.textContent === "Technical skills and methods")!.htmlFor)!;
  await act(async () => input.focus()); await settle();
  expect(button("Systematic Review").textContent).toContain("METHOD");
  await act(async () => root.render(<QueryClientProvider client={client}><SupervisionTopicFields ids={[id(3)]} onChange={() => {}} /></QueryClientProvider>)); await settle();
  expect(container.querySelector("select")).toBeNull(); expect(container.textContent).toContain("Software topic 3");
});
