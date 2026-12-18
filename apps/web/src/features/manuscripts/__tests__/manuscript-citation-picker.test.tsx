// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManuscriptReference } from "@trend/shared-types";
import { ManuscriptCitationPicker, type BibliographySetupInfo } from "../manuscript-citation-picker";

vi.mock("@/i18n", () => ({
  useI18n: () => ({ language: "vi", t: (key: string) => key }),
}));

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const bibSetup: BibliographySetupInfo = {
  mode: "natbib",
  supportedCommands: ["\\cite", "\\citep", "\\citet"],
  bibFiles: ["references.bib"],
  warning: null,
};

const references: ManuscriptReference[] = [
  {
    id: "paper-approved",
    title: "Approved Systematic Study",
    authors: ["Nguyen Van A"],
    year: 2025,
    doi: "10.1000/approved",
    citationKey: "nguyen2025",
    bibtex: "",
    screeningStatus: "INCLUDED",
    eligible: true,
    citationPolicy: "APPROVED",
    evidenceStatus: "COMPLETED",
    extractionCount: 2,
    verifiedCount: 2,
    inBib: false,
    citedInTex: false,
  },
  {
    id: "paper-awaiting-ft",
    title: "Pending Full-Text Paper",
    authors: ["Tran Thi B"],
    year: 2025,
    doi: "10.1000/ft",
    citationKey: "tran2025",
    bibtex: "",
    screeningStatus: "INCLUDED",
    eligible: false,
    citationPolicy: "NEEDS_SCREENING",
    awaitingFullText: true,
    eligibilityReason: "Tài liệu đã qua Tiêu đề/Tóm tắt nhưng cần hoàn tất sàng lọc toàn văn trước khi trích dẫn.",
    inBib: false,
    citedInTex: false,
  },
  {
    id: "paper-conflict",
    title: "Conflicted Screening Paper",
    authors: ["Le Van C"],
    year: 2024,
    doi: "10.1000/conflict",
    citationKey: "le2024",
    bibtex: "",
    screeningStatus: "CONSENSUS_REQUIRED",
    eligible: false,
    citationPolicy: "NEEDS_SCREENING",
    eligibilityReason: "Tài liệu đang có bất đồng giữa các reviewer — cần thống nhất hoặc phân xử.",
    inBib: false,
    citedInTex: false,
  },
  {
    id: "paper-excluded",
    title: "Excluded Out-of-Scope Paper",
    authors: ["Pham Minh D"],
    year: 2023,
    doi: "10.1000/excluded",
    citationKey: "pham2023",
    bibtex: "",
    screeningStatus: "EXCLUDED",
    eligible: false,
    citationPolicy: "EXCLUDED_EXCEPTION_REQUIRED",
    inBib: true,
    citedInTex: true,
  },
  {
    id: "paper-background",
    title: "Background Contextual Survey",
    authors: ["Hoang E"],
    year: 2022,
    doi: "10.1000/bg",
    citationKey: "hoang2022",
    bibtex: "",
    screeningStatus: "BACKGROUND",
    eligible: false,
    citationPolicy: "BACKGROUND_REFERENCE",
    inBib: false,
    citedInTex: false,
  },
];

async function renderPicker(overrides?: Partial<Parameters<typeof ManuscriptCitationPicker>[0]>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onOpenChange = vi.fn();
  const onInsert = vi.fn().mockResolvedValue(true);

  cleanup = async () => {
    await act(async () => root.unmount());
    host.remove();
  };

  await act(async () => {
    root.render(
      <MemoryRouter>
        <ManuscriptCitationPicker
          open
          onOpenChange={onOpenChange}
          projectId="proj-1"
          references={references}
          isLoading={false}
          citedKeys={new Set(["pham2023"])}
          bibKeys={new Set(["pham2023"])}
          compiledSuccess={false}
          bibSetup={bibSetup}
          canInsert
          busy={false}
          onInsert={onInsert}
          {...overrides}
        />
      </MemoryRouter>,
    );
  });

  return { host, onOpenChange, onInsert };
}

describe("ManuscriptCitationPicker screening-aware behavior", () => {
  it("defaults to Đã duyệt tab, hides unapproved papers (no Tất cả tab), and inserts team-approved papers", async () => {
    const { onInsert } = await renderPicker();

    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map(el => el.textContent)).toEqual(["Đã duyệt1", "Đã trích dẫn1"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    const cards = [...document.querySelectorAll<HTMLElement>("[data-paper-id]")];
    expect(cards.map(c => c.getAttribute("data-paper-id"))).toEqual(["paper-approved"]);

    // Change LaTeX command to \citep and insert approved paper
    const select = document.querySelector<HTMLSelectElement>("select[aria-label='Lệnh trích dẫn LaTeX']")!;
    await act(async () => {
      select.value = "\\citep";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const insertBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Chèn trích dẫn"))!;
    await act(async () => insertBtn.click());
    expect(onInsert).toHaveBeenCalledWith("paper-approved", "\\citep", { citationPurpose: "APPROVED" });
  });

  it("surfaces review notice on Đã trích dẫn tab for previously cited excluded papers and links to screening without allowing re-insertion", async () => {
    await renderPicker();

    const citedTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(t => t.textContent?.startsWith("Đã trích dẫn"))!;
    await act(async () => citedTab.click());

    const excludedCard = document.querySelector<HTMLElement>('[data-paper-id="paper-excluded"]')!;
    expect(excludedCard.textContent).toContain("Bản thảo và mục .bib vẫn được giữ nguyên");
    expect([...excludedCard.querySelectorAll("button")].some(b => b.textContent?.includes("Chèn trích dẫn"))).toBe(false);
    const screeningLink = excludedCard.querySelector<HTMLAnchorElement>("a[href*='tab=papers&view=library&source=paper-excluded']");
    expect(screeningLink).not.toBeNull();
    expect(screeningLink?.textContent).toContain("Đi tới đánh giá tài liệu");
  });

  it("keeps dialog open and shows backend policy error if onInsert returns an error message", async () => {
    const onInsert = vi.fn().mockResolvedValue("Tài liệu chưa hoàn tất sàng lọc toàn văn.");
    const { onOpenChange } = await renderPicker({ onInsert });

    const insertBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Chèn trích dẫn"))!;
    await act(async () => insertBtn.click());

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Tài liệu chưa hoàn tất sàng lọc toàn văn.");
  });
});
