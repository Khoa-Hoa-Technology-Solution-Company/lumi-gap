// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorReviewScopeView } from "@trend/shared-types";
const locale = vi.hoisted(() => ({ language: "en" }));
vi.mock("@/i18n", () => ({ useI18n: () => locale }));
import { MentorReviewScopeNote } from "../components/mentor-review-scope";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); locale.language = "en";
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(scope?: MentorReviewScopeView) { await act(async () => root.render(<MentorReviewScopeNote scope={scope} />)); }
it("keeps legacy reviews quiet and identifies full manuscript source versions", async () => {
  await render(); expect(host.textContent).toBe("");
  await render({ mode: "FULL", sourceVersion: 3 }); expect(host.textContent).toContain("Full manuscript"); expect(host.textContent).toContain("Source version 3");
});
it("shows full visibility separately from immutable section focus and manual locators", async () => {
  await render({ mode: "FOCUSED", sections: [{ title: "Methods", filePath: "main.tex", fromLine: 5, toLine: 12 }], locator: "Original pages 2–3" });
  expect(host.textContent).toContain("The full PDF is shared."); expect(host.textContent).toContain("Methods (main.tex:5–12)"); expect(host.textContent).toContain("Original pages 2–3");
});
it("makes original excerpt page mapping and partial-only conclusions visible without source identifiers", async () => {
  await render({ mode: "EXCERPT", pages: [2, 5], sourceVersion: 4, snapshotId: "private-snapshot", compilationId: "private-compilation" } as MentorReviewScopeView);
  expect(host.textContent).toContain("Original pages in this PDF's order: 2, 5"); expect(host.textContent).toContain("do not certify the full manuscript");
  expect(host.innerHTML).not.toContain("private-snapshot"); expect(host.innerHTML).not.toContain("private-compilation"); expect(host.querySelector('a')).toBeNull();
});
it("localizes the excerpt visibility warning and original pages in Vietnamese", async () => {
  locale.language = "vi"; await render({ mode: "EXCERPT", pages: [3] });
  expect(host.textContent).toContain("Trang gốc theo thứ tự trong PDF này: 3"); expect(host.textContent).toContain("không xác nhận toàn bộ bản thảo");
});
