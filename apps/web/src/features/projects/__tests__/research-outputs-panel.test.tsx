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
  deleteOutput: vi.fn(),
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
    deleteOutput: (...args: unknown[]) => mocks.deleteOutput(...args),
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

  async function renderPanel(initialEntry = "/projects/proj-1?tab=outcomes", props: { canEdit?: boolean; isOwner?: boolean } = {}) {
    const { canEdit = true, isOwner = true } = props;
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={[initialEntry]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <ResearchOutputsPanel projectId="proj-1" canEdit={canEdit} isOwner={isOwner} />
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
    mocks.deleteOutput.mockResolvedValue(sampleOutput({ archived: true }));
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

  it("preserves existing contributor IDs and linkedRefs while saving contributor avatar chips from Edit", async () => {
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

    // Zero native <select multiple> boxes and no noisy research-links checklists
    expect(document.querySelectorAll("select[multiple]")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("Liên kết tới tài nguyên nghiên cứu");

    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Người đóng góp khai báo"] button'));
    expect(chips.find(btn => btn.textContent?.includes("Nguyễn Đình Thanh"))?.getAttribute("aria-pressed")).toBe("true");
    const memberChip = chips.find(btn => btn.textContent?.includes("Lê Minh Khôi"));
    expect(memberChip).toBeDefined();
    await act(async () => memberChip!.click());
    expect(memberChip!.getAttribute("aria-pressed")).toBe("true");

    const save = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!;
    await act(async () => save.click());
    expect(mocks.updateOutput).toHaveBeenCalledWith("proj-1", "out-1", expect.objectContaining({
      contributorIds: ["u-1", "u-2"],
      linkedRefs: {},
    }));
  });

  it("confirms and soft-deletes an output via dialog", async () => {
    await renderPanel();

    const deleteBtn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(btn =>
      btn.textContent?.trim() === "Xóa",
    );
    expect(deleteBtn).toBeDefined();
    await act(async () => deleteBtn!.click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Xóa sản phẩm nghiên cứu");
    const confirmBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).find(btn =>
      btn.textContent?.trim() === "Xóa sản phẩm",
    )!;
    await act(async () => confirmBtn.click());

    expect(mocks.deleteOutput).toHaveBeenCalledWith("proj-1", "out-1", "2026-12-08T15:52:00.000Z");
  });

  it("allows a non-owner member to edit/delete only outputs they added", async () => {
    mocks.listOutputs.mockResolvedValue([
      sampleOutput({ id: "own-out", title: "Sản phẩm của mình", canAddVersion: true }),
      sampleOutput({ id: "other-out", title: "Sản phẩm người khác", addedBy: { id: "u-2", name: "Lê Minh Khôi" }, canAddVersion: false }),
    ]);

    await renderPanel("/projects/proj-1?tab=outcomes", { canEdit: true, isOwner: false });

    const rows = Array.from(host.querySelectorAll("li"));
    expect(rows).toHaveLength(2);
    const ownRow = rows.find(li => li.textContent?.includes("Sản phẩm của mình"))!;
    const otherRow = rows.find(li => li.textContent?.includes("Sản phẩm người khác"))!;

    expect(ownRow.textContent).toContain("Sửa");
    expect(ownRow.textContent).toContain("Thêm phiên bản");
    expect(ownRow.textContent).toContain("Xóa");

    expect(otherRow.textContent).not.toContain("Sửa");
    expect(otherRow.textContent).not.toContain("Thêm phiên bản");
    expect(otherRow.textContent).not.toContain("Xóa");
  });
});
