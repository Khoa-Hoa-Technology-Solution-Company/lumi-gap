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
it("stays hidden for legacy and full-manuscript reviews", async () => {
  await render(); expect(host.textContent).toBe("");
  await render({ mode: "FULL", sourceVersion: 3 }); expect(host.textContent).toBe("");
});
it("renders a compact feedback-focus strip without exposing raw source line coordinates", async () => {
  await render({ mode: "FOCUSED", sections: [{ title: "Methods", filePath: "main.tex", fromLine: 5, toLine: 12 }], locator: "Original pages 2–3" });
  expect(host.textContent).toContain("Feedback focus");
  expect(host.textContent).toContain("Methods");
  expect(host.textContent).toContain("Original pages 2–3");
  expect(host.textContent).not.toContain("main.tex");
});
it("shows compact excerpt sections or original pages without disclaimer clutter or internal source identifiers", async () => {
  await render({ mode: "EXCERPT", pages: [2, 5], sourceVersion: 4, snapshotId: "private-snapshot", compilationId: "private-compilation" } as MentorReviewScopeView);
  expect(host.textContent).toContain("Excerpt");
  expect(host.textContent).toContain("Original pages: 2, 5");
  expect(host.textContent).not.toContain("do not certify the full manuscript");
  expect(host.textContent).not.toContain("Source version");
  expect(host.innerHTML).not.toContain("private-snapshot"); expect(host.innerHTML).not.toContain("private-compilation"); expect(host.querySelector('a')).toBeNull();
});
it("localizes compact excerpt sections and original pages in Vietnamese without disclaimer text", async () => {
  locale.language = "vi";
  await render({ mode: "EXCERPT", sections: [{ title: "Research Methodology", filePath: "main.tex", fromLine: 1, toLine: 10 }, { title: "Research Gap Identification", filePath: "main.tex", fromLine: 11, toLine: 20 }], sourceVersion: 18 });
  expect(host.textContent).toContain("Bản trích");
  expect(host.textContent).toContain("Research Methodology · Research Gap Identification");
  expect(host.textContent).not.toContain("Bản nguồn");
  expect(host.textContent).not.toContain("không xác nhận toàn bộ bản thảo");

  await render({ mode: "EXCERPT", pages: [3] });
  expect(host.textContent).toContain("Trang gốc: 3");
});
