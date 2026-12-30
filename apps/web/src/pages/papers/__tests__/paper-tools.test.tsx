// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormatCheckerPage } from "../format-checker";
import { PaperReviewPage } from "../paper-review";

const mocks = vi.hoisted(() => ({
  getFormatPresets: vi.fn(),
  listFormatChecks: vi.fn(),
  checkFormat: vi.fn(),
  listReviews: vi.fn(),
  getReviewById: vi.fn(),
  submitReview: vi.fn(),
  listProjectManuscripts: vi.fn(),
  downloadProjectManuscriptPdf: vi.fn(),
  creditBalance: vi.fn(),
}));

vi.mock("@/features/papers/api/papers.api", () => ({ papersApi: mocks }));
vi.mock("@/features/credits", () => ({
  useCreditBalance: () => ({ data: { credits: mocks.creditBalance() }, refetch: vi.fn() }),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (k: string) => k }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.creditBalance.mockReturnValue(25);
  mocks.getFormatPresets.mockResolvedValue([
    {
      name: "IEEE Conference · A4",
      description: "Cấu hình khởi đầu cho bản conference A4.",
      source_url: "https://conferences.ieeeauthorcenter.ieee.org/",
      rules: {
        page_sizes: [{ width_mm: 210, height_mm: 297 }],
        body_font_pt: 10,
        columns: 2,
        required_sections: ["Abstract", "References"],
      },
    },
  ]);
  mocks.listFormatChecks.mockResolvedValue([]);
  mocks.listReviews.mockResolvedValue([]);
  mocks.listProjectManuscripts.mockResolvedValue([]);

  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("marks only the selected compilation for identical manuscript names and versions", async () => {
  const sources = ["A", "B"].map((id) => ({
    projectId: id, projectTitle: `Project ${id}`, manuscriptName: "Study",
    compilationId: id, sourceVersion: 1, pdfSizeBytes: 15, compiledAt: "2026-12-29T10:00:00Z",
  }));
  mocks.listProjectManuscripts.mockResolvedValue(sources);
  const bytes = new TextEncoder().encode("%PDF-1.4").buffer;
  mocks.downloadProjectManuscriptPdf.mockResolvedValue({
    name: "Study.pdf", type: "application/pdf", size: bytes.byteLength,
    slice: () => ({ arrayBuffer: async () => bytes.slice(0, 5) }), arrayBuffer: async () => bytes,
  });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><FormatCheckerPage /></QueryClientProvider>);
  });
  expect(container.textContent).toContain("Từ 1 đến 200 trang");
  const projectTab = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Bản thảo Dự án"));
  await act(async () => projectTab!.click());
  await settle();
  const options = container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]");
  expect(options).toHaveLength(2);
  await act(async () => options.item(1).click());
  await settle();
  expect(options.item(0).getAttribute("aria-pressed")).toBe("false");
  expect(options.item(1).getAttribute("aria-pressed")).toBe("true");
});

describe("FormatCheckerPage 3-state display and scope disclosure", () => {
  it("shows honest preset scope and renders needs_manual_review cleanly without red false-failure banner", async () => {
    mocks.listFormatChecks.mockResolvedValue([
      {
        id: "fc-1",
        fileName: "manuscript-v3.pdf",
        preset: "IEEE Conference · A4",
        sourceUrl: "https://conferences.ieeeauthorcenter.ieee.org/",
        outcome: "needs_manual_review",
        passed: false,
        counts: { pass: 12, fail: 0, warning: 3, not_assessed: 2 },
        findings: [
          { rule: "Khổ giấy", status: "pass", page: 1, evidence: "210 × 297 mm", expected: "210 × 297 mm", correction: "OK" },
          { rule: "Số cột (ước lượng)", status: "warning", page: 3, evidence: "Ước lượng 1 cột.", expected: "2 cột", correction: "Kiểm tra bố cục bằng mắt." },
        ],
        limitations: ["Không chứng nhận tuân thủ toàn bộ IEEE."],
        summary: "0 lỗi bắt buộc",
        measurements: { page_count: 5, pages: [] },
        reportMarkdown: "# Report",
        createdAt: "2026-12-29T10:00:00Z",
      },
    ]);

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <FormatCheckerPage />
        </QueryClientProvider>,
      );
    });
    await settle();

    expect(container.textContent).toContain("Mẫu này đo tự động:");
    expect(container.textContent).toContain("Xem hướng dẫn chính thức của nhà xuất bản");

    const historyBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("manuscript-v3.pdf"),
    )!;
    await act(async () => historyBtn.click());
    await settle();

    expect(container.textContent).toContain("Cần đối chiếu thêm");
    expect(container.textContent).not.toContain("NEEDS REVISION");
    expect(container.textContent).toContain("Các mục cần xem xét");
    expect(container.textContent).toContain("Trang 3");
    expect(container.textContent).toContain("Lề trang");
  });
});

describe("PaperReviewPage readiness, priority issues, failed history, and paper type", () => {
  it.each(["pending", "processing"])("does not infer a verdict for a %s review", async (status) => {
    const item = { id: "queued", fileName: "queued.pdf", status, recommendation: "Borderline", createdAt: "2026-12-29T10:00:00Z" };
    mocks.listReviews.mockResolvedValue([item]);
    mocks.getReviewById.mockResolvedValue(item);
    await act(async () => {
      root.render(<QueryClientProvider client={client}><PaperReviewPage /></QueryClientProvider>);
    });
    await settle();
    const history = [...container.querySelectorAll("button")].find((btn) => btn.textContent?.includes("queued.pdf"));
    await act(async () => history!.click());
    await settle();
    expect(container.textContent).toContain("Đang xử lý phản biện");
    expect(container.textContent).not.toContain("Cần chỉnh sửa nhỏ");
  });

  it("surfaces manuscript readiness, priority issues, reproducibility, and failed history errors cleanly", async () => {
    mocks.listReviews.mockResolvedValue([
      { id: "rev-ok", fileName: "study.pdf", status: "completed", recommendation: "Borderline", model: "gemini-3.7-flash", createdAt: "2026-12-29T10:00:00Z" },
      { id: "rev-fail", fileName: "broken.pdf", status: "failed", recommendation: "Borderline", createdAt: "2026-12-29T09:00:00Z" },
    ]);
    mocks.getReviewById.mockImplementation(async (id: string) => {
      if (id === "rev-fail") {
        return {
          id: "rev-fail",
          fileName: "broken.pdf",
          status: "failed",
          errorMessage: "PDF không có lớp văn bản để trích xuất",
          createdAt: "2026-12-29T09:00:00Z",
        };
      }
      return {
        id: "rev-ok",
        fileName: "study.pdf",
        status: "completed",
        model: "gemini-3.7-flash",
        recommendation: "Borderline",
        profile: { title: "Clinical RAG Study", authors: "Nguyen A", paper_type: "Empirical" },
        scores: { scientific_quality: 3, originality: 4, journal_publication: "No", overall_recommendation: "Borderline" },
        bilingualReview: { summary: { vi: "Tóm tắt bài báo", en: "Summary" }, strengths_vi: ["Mạnh 1"], changes_vi: ["Sửa 1"] },
        analysis: {
          issues: [
            {
              category: "methodology",
              classification: "Confirmed issue",
              severity: "high",
              finding: "Phương pháp chưa mô tả cách lựa chọn dữ liệu",
              evidence: "Thiếu tiêu chí chọn mẫu trong Mục 3",
              recommendation: "Bổ sung quy trình chọn mẫu và kích thước tập dữ liệu.",
              quotes: [{ text: "We evaluate on a subset of clinical notes.", page: 4 }],
            },
          ],
          claims: [],
          reproducibility: { score: 2, available: ["Hyperparameters"], missing: ["Public code link"] },
          validation_warnings: [],
          criteria: {
            scientific_quality: {
              score: 3,
              assessable: true,
              evidence: { vi: "Thiếu ablation", en: "No ablation" },
              explanation: { vi: "Cần bổ sung thực nghiệm đối chứng.", en: "Need ablation." },
              quotes: [{ text: "Table 2 summarizes accuracy.", page: 6 }],
            },
          },
        },
        reportMarkdown: "# Full report",
        createdAt: "2026-12-29T10:00:00Z",
      };
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <PaperReviewPage />
        </QueryClientProvider>,
      );
    });
    await settle();

    // Paper type selector present
    expect(container.querySelector("#paper-type-select")).not.toBeNull();
    expect(container.textContent).toContain("Tổng quan hệ thống");

    // Click completed history item
    const okBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("study.pdf"),
    )!;
    await act(async () => okBtn.click());
    await settle();

    expect(container.textContent).toContain("Cần chỉnh sửa đáng kể");
    expect(container.textContent).toContain("1 vấn đề cần ưu tiên xử lý");
    expect(container.textContent).toContain("Phương pháp chưa mô tả cách lựa chọn dữ liệu");
    expect(container.textContent).toContain("Trang 4");
    expect(container.textContent).toContain("Khả năng tái lập nghiên cứu");
    expect(container.textContent).toContain("Public code link");
    expect(container.textContent).toContain("gemini-3.7-flash");

    // Click failed history item
    const failBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("broken.pdf"),
    )!;
    await act(async () => failBtn.click());
    await settle();

    expect(container.textContent).toContain("Lượt phản biện không hoàn tất");
    expect(container.textContent).toContain("PDF không có lớp văn bản để trích xuất");
  });
});
