// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaperCard, type PaperCardProps } from "../paper-card";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@/features/bookmarks", () => ({ useCreateBookmark: () => ({ mutate: vi.fn(), isPending: false }), useDeleteBookmark: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/features/projects/components/add-to-project-dropdown", () => ({ AddToProjectDropdown: () => <button type="button">Add to project</button> }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "u1" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string, values?: Record<string, unknown>) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? "")) }) }));

const base: PaperCardProps = { id: "p1", title: "Retrieval quality across languages", authors: "Linh Nguyen, An Tran", journal: "Journal of IR", abstract: "An abstract about retrieval.", score: "0.82", publicationYear: 2025, citationCount: 1200, keywords: ["Retrieval", "Multilingual"], aiScore: 0.74 };
let root: Root, container: HTMLDivElement;
async function render(props: Partial<PaperCardProps> = {}) {
  await act(async () => root.render(<MemoryRouter><PaperCard {...base} {...props} /></MemoryRouter>));
}
beforeEach(() => { container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("PaperCard", () => {
  it("renders the title link, authors, venue line, tags and the LumiGap score", async () => {
    await render({ detailSearch: "?q=ir", openAccessUrl: "https://example.org/pdf" });
    expect(container.querySelector('[data-testid="paper-detail-link"]')?.getAttribute("href")).toBe("/papers/p1?q=ir");
    expect(container.textContent).toContain("Linh Nguyen, An Tran");
    expect(container.textContent).toContain("Journal of IR·2025·1,200 citations");
    expect(container.textContent).toContain("Open Access");
    expect(container.textContent).toContain("Multilingual");
    expect(container.querySelector('[data-testid="paper-score"]')?.textContent).toBe("0.74LumiGap score");
  });
  it("shows the abstract by default and a teal TLDR strip when an AI summary exists", async () => {
    await render();
    expect(container.textContent).toContain("An abstract about retrieval.");
    expect(container.textContent).not.toContain("TLDR");
    // The clamp is on the text, not on the padded box: no clipped third line in the padding.
    const clamped = [...container.querySelectorAll(".line-clamp-2")].find((el) => el.textContent === "An abstract about retrieval.");
    expect(clamped?.tagName).toBe("SPAN");
    expect(clamped?.parentElement?.className).not.toContain("line-clamp");
    await render({ tldr: "Short AI summary." });
    expect(container.textContent).toContain("TLDRShort AI summary.");
    expect(container.textContent).not.toContain("An abstract about retrieval.");
  });
  it("offers the bookmark toggle only when asked", async () => {
    await render();
    expect(container.querySelector('button[aria-label="Save paper to library"]')).toBeNull();
    await render({ showBookmark: true });
    expect(container.querySelector('button[aria-label="Save paper to library"]')).not.toBeNull();
  });
});
