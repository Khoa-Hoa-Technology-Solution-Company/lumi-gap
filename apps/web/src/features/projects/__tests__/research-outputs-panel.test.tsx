/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearchOutputItem } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";

const mocks = vi.hoisted(() => ({
  listOutputs: vi.fn(),
  references: vi.fn(),
  createOutput: vi.fn(),
  updateOutput: vi.fn(),
  addOutputVersion: vi.fn(),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, language: "vi" }),
}));

vi.mock("../api/research-outcomes.api", () => ({
  researchOutcomesApi: {
    listOutputs: (...args: unknown[]) => mocks.listOutputs(...args),
    references: (...args: unknown[]) => mocks.references(...args),
    createOutput: (...args: unknown[]) => mocks.createOutput(...args),
    updateOutput: (...args: unknown[]) => mocks.updateOutput(...args),
    addOutputVersion: (...args: unknown[]) => mocks.addOutputVersion(...args),
    download: vi.fn(),
  },
}));

vi.mock("./output-github-reference", () => ({
  OutputGithubReference: () => null,
}));

import { ResearchOutputsPanel } from "../components/research-outputs-panel";

function sampleOutput(overrides: Partial<ResearchOutputItem> = {}): ResearchOutputItem {
  const version = {
    versionId: "ver-1",
    versionNumber: 1,
    versionLabel: "v1",
    storageKind: "INTERNAL_REF" as const,
    referenceState: "VERSIONED_UNVERIFIED" as const,
    internalRef: { kind: "MANUSCRIPT" as const, id: "ms-1" },
    addedBy: { id: "u-1", name: "Nguyễn Đình Thanh" },
    createdAt: "2026-12-08T15:52:00.000Z",
    changeNote: "Bản đầu tiên",
    linkedRefs: {
      versions: [{ kind: "EVIDENCE" as const, id: "ev-1", title: "Minh chứng A", version: 1 }],
    },
  };
  return {
    id: "out-1",
    projectId: "proj-1",
    title: "Bộ dữ liệu LumiGap",
    kind: "DATASET",
    provenance: "TEAM_CREATED",
    accessLevel: "PROJECT_PRIVATE",
    description: "Mô tả chi tiết bộ dữ liệu thí nghiệm",
    license: "CC-BY-4.0",
    addedBy: { id: "u-1", name: "Nguyễn Đình Thanh" },
    contributorIds: ["u-1"],
    contributors: [{ id: "u-1", name: "Nguyễn Đình Thanh" }],
    linkedRefs: {},
    createdAt: "2026-12-08T15:52:00.000Z",
    updatedAt: "2026-12-08T15:52:00.000Z",
    currentVersion: version,
    versions: [version],
    archived: false,
    canAddVersion: true,
    canDownload: true,
    ...overrides,
  };
}

describe("ResearchOutputsPanel", () => {
  let host: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  async function renderPanel(initialEntry = "/projects/proj-1?tab=outcomes") {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={[initialEntry]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <ResearchOutputsPanel projectId="proj-1" canEdit isOwner />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    useAuthStore.setState({ user: { id: "u-1", fullName: "Nguyễn Đình Thanh" } as never });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    mocks.listOutputs.mockResolvedValue([sampleOutput()]);
    mocks.references.mockResolvedValue({
      members: [
        { id: "u-1", name: "Nguyễn Đình Thanh" },
        { id: "u-2", name: "Lê Minh Khôi" },
      ],
      questions: [],
      tasks: [],
      milestones: [],
      evidence: [{ id: "ev-1", claim: "LLMs are useful as exploration tools" }],
      manuscripts: [{ id: "ms-1", name: "Bản thảo dự án" }],
      snapshots: [{ id: "snap-1", workspaceId: "ms-1", label: "version2" }],
      reports: [],
      contributions: [{ id: "c-1", title: "Góp ý học thuật" }],
      outputVersions: [{ id: "ver-1", outputId: "out-1", title: "Bộ dữ liệu LumiGap", versionLabel: "v1" }],
    });
    mocks.updateOutput.mockResolvedValue(sampleOutput());
    mocks.createOutput.mockResolvedValue(sampleOutput({ id: "out-2" }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  });

  it("renders clean output rows without inline details accordions and opens Detail and Edit popups", async () => {
    await renderPanel();

    // No inline <details> forms cluttering the list
    expect(host.querySelectorAll("details")).toHaveLength(0);
    expect(host.textContent).toContain("Bộ dữ liệu LumiGap");

    // Open Detail popup
    const detailBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(btn =>
      btn.textContent?.includes("Chi tiết (1)"),
    );
    expect(detailBtn).toBeDefined();
    await act(async () => detailBtn!.click());

    expect(document.body.textContent).toContain("Phiên bản & liên kết");
    expect(document.body.textContent).toContain("Bản đầu tiên");
    expect(document.body.textContent).toContain("Minh chứng A · v1");

    // Transition from Detail popup to Edit Details popup
    const editFromDetail = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      btn => btn.textContent?.trim() === "Sửa thông tin",
    );
    expect(editFromDetail).toBeDefined();
    await act(async () => editFromDetail!.click());

    expect(document.body.textContent).toContain("Sửa thông tin sản phẩm");
    expect(document.body.textContent).toContain("Lưu thông tin");
  });

  it("opens the Add output popup without native multi-selects", async () => {
    await renderPanel();

    const addBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(btn =>
      btn.textContent?.includes("Thêm sản phẩm"),
    );
    expect(addBtn).toBeDefined();
    await act(async () => addBtn!.click());

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Thêm sản phẩm nghiên cứu");
    expect(document.querySelectorAll("select[multiple]")).toHaveLength(0);
  });

  it("preserves existing contributor IDs and saves contributor chips and research links from Edit", async () => {
    mocks.listOutputs.mockResolvedValue([sampleOutput({ contributors: undefined })]);
    await renderPanel();
    const editBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(btn =>
      btn.textContent?.trim() === "Sửa",
    );
    expect(editBtn).toBeDefined();
    await act(async () => editBtn!.click());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    // Zero native <select multiple> boxes
    expect(document.querySelectorAll("select[multiple]")).toHaveLength(0);

    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Người đóng góp khai báo"] button'));
    expect(chips.find(btn => btn.textContent?.trim() === "Nguyễn Đình Thanh")?.getAttribute("aria-pressed")).toBe("true");
    const memberChip = chips.find(btn => btn.textContent?.trim() === "Lê Minh Khôi");
    expect(memberChip).toBeDefined();
    await act(async () => memberChip!.click());
    expect(memberChip!.getAttribute("aria-pressed")).toBe("true");

    // Expand "Minh chứng nghiên cứu" collapsible checklist and check item
    const evidenceGroup = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      btn => btn.textContent?.includes("Minh chứng nghiên cứu"),
    );
    expect(evidenceGroup).toBeDefined();
    await act(async () => evidenceGroup!.click());

    const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    await act(async () => checkbox!.click());
    expect(document.body.textContent).toContain("Đã chọn 1");
    const save = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!;
    await act(async () => save.click());
    expect(mocks.updateOutput).toHaveBeenCalledWith("proj-1", "out-1", expect.objectContaining({
      contributorIds: ["u-1", "u-2"],
      linkedRefs: expect.objectContaining({ evidenceIds: ["ev-1"] }),
    }));
  });
});
