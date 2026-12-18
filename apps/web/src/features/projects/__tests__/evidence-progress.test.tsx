// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EvidenceProgressSummary } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { EvidenceProgressView } from "../components/evidence-progress";

let host: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const base: EvidenceProgressSummary = { eligiblePapers: 7, papersWithExtraction: 0, extractions: 0, verifiedExtractions: 0, needsVerification: 0, papersWithVerified: 0, verifiedWithLimitations: 0 };
async function render(summary: EvidenceProgressSummary, onGo = vi.fn(), language: "vi" | "en" = "vi") {
  localStorage.setItem("lumigap.uiLanguage", language);
  await loadDictionary(language);
  await act(async () => root.render(<I18nProvider><EvidenceProgressView summary={summary} onGo={onGo} /></I18nProvider>));
  return onGo;
}
const button = (text: string) => [...host.querySelectorAll("button")].find(item => item.textContent?.startsWith(text));

it("explains why the optional views are locked on an empty project", async () => {
  await render(base);
  expect(host.textContent).toContain("0/7 bài có trích xuất");
  expect(host.textContent).toContain("Hạn chế: cần trích xuất đã kiểm chứng có ghi hạn chế");
  expect(host.textContent).toContain("Tổng hợp: cần ≥3 bài có trích xuất đã kiểm chứng (hiện 0)");
  expect(button("Xem cần kiểm chứng")).toBeUndefined();
});

it("sends each milestone's action to the right view and filter", async () => {
  const onGo = await render({ ...base, papersWithExtraction: 4, extractions: 6, verifiedExtractions: 4, needsVerification: 2, papersWithVerified: 3, verifiedWithLimitations: 2 });
  await act(async () => button("Bài chưa trích xuất")!.click());
  await act(async () => button("Xem cần kiểm chứng")!.click());
  await act(async () => button("Gom hạn chế")!.click());
  await act(async () => button("Viết tổng hợp")!.click());
  expect(onGo.mock.calls.map(([target]) => target)).toEqual([
    { research: "evidence", evidenceFilter: "NO_EVIDENCE" },
    { research: "evidence", evidenceStatus: "NEEDS_VERIFICATION" },
    { research: "limitations" },
    { research: "synthesis" },
  ]);
});

it("marks extraction and verification done once every eligible paper is covered and checked", async () => {
  await render({ ...base, eligiblePapers: 2, papersWithExtraction: 2, extractions: 3, verifiedExtractions: 3, papersWithVerified: 2 });
  expect(host.querySelectorAll(".evidence-progress li[data-done]")).toHaveLength(2);
});

it("renders evidence labels and counts in English inside the localized workspace", async () => {
  await render(base, vi.fn(), "en");
  expect(host.querySelector("section")?.getAttribute("aria-label")).toBe("Evidence progress");
  expect(host.textContent).toContain("Papers with extractions: 0/7");
  expect(button("Papers without extraction")).toBeDefined();
});
