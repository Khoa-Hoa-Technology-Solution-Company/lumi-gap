// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManuscriptIntegrityPage } from "../manuscript-integrity";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  command: vi.fn(),
  packet: vi.fn(),
  snapshots: vi.fn(),
  snapshot: vi.fn(),
  attributionCheck: vi.fn(),
  attributionProps: [] as Array<Record<string, unknown>>,
}));

vi.mock("../manuscript-integrity.api", () => ({
  manuscriptIntegrityApi: {
    overview: mocks.overview,
    command: mocks.command,
    packet: mocks.packet,
  },
}));
vi.mock("../manuscripts.api", () => ({
  manuscriptsApi: {
    snapshots: mocks.snapshots,
    snapshot: mocks.snapshot,
    attributionCheck: mocks.attributionCheck,
  },
}));
vi.mock("../components/manuscript-attribution-dialog", () => ({
  ManuscriptAttributionDialog: (props: Record<string, unknown>) => {
    mocks.attributionProps.push(props);
    return (
      <section
        data-testid="inline-attribution"
        data-inline={String(Boolean(props.inline))}
        data-snapshot={String(props.snapshotId ?? "")}
        data-check={String(props.checkId ?? "")}
        data-can-write={String(Boolean(props.canWrite))}
        data-readonly={String(Boolean(props.readOnlySnapshot))}
      >
        Authorship Attribution Sheet · v{String(props.sourceVersion ?? "")}
      </section>
    );
  },
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }),
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string, values?: Record<string, string | number>) =>
      values ? key.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k] ?? "")) : key,
  }),
}));

const record = (kind: string, content: unknown = {}) => ({
  id: kind,
  kind,
  version: 1,
  actorId: "actor",
  evidenceDigest: "digest",
  checksum: "checksum",
  content,
  acknowledgedBy: [],
  createdAt: "2026-11-06T00:00:00Z",
});

const sample = () => ({
  schemaVersion: "LUMIGAP_INTEGRITY_V1",
  algorithmVersion: "READINESS_V1",
  projectId: "project",
  viewerId: "actor",
  manuscriptId: "manuscript",
  snapshotId: "snapshot",
  snapshotVersion: 3,
  snapshotChecksum: "sha256-checksum",
  evaluatedAt: "2026-11-06T00:00:00Z",
  evidenceDigest: "digest",
  state: "PENDING",
  maySubmit: false,
  currentSnapshot: true,
  policy: {
    requireAiAcknowledgement: false,
    requireRightsAcknowledgement: false,
    requireCitationAudit: false,
    requireCurrentSnapshot: false,
    reason: "default",
  },
  checks: [],
  evidenceVersions: {},
  supportingEvidenceRefs: [],
  authorship: {
    checkId: "check-1",
    snapshotLabel: "PDF · 2026-12-25T06:56:38.644Z",
    status: "PENDING_CONFIRMATION",
    proposedAuthors: [],
    acknowledgements: [],
    omittedContributors: [],
    detectedContributors: [],
    decisions: [],
    blockingReasons: [],
    readyForInternalSubmission: false,
  },
  citations: null,
  aiOperations: [],
  legacyExternalAi: [],
  mentors: [],
  cases: [],
  records: {},
  history: [],
  permissions: {
    canManagePolicy: true,
    canDeclareRights: true,
    canWrite: true,
    canExport: true,
    canAcknowledge: true,
  },
  notice: "Not a certificate",
});

let host: HTMLDivElement;
let root: Root;
let data: ReturnType<typeof sample>;
const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const button = (label: string) =>
  [...document.querySelectorAll("button")].find(el => el.textContent?.includes(label))!;

async function mount(query = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/projects/project/manuscripts/manuscript/integrity${query}`]}>
          <Routes>
            <Route path="/projects/:projectId/manuscripts/:id/integrity" element={<ManuscriptIntegrityPage />} />
            <Route path="/projects/:projectId/manuscripts/:id/attribution/:snapshotId" element={<div data-testid="scoped-attribution-route">Scoped Attribution View</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await tick();
  await tick();
  return client;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  data = sample();
  mocks.attributionProps.length = 0;
  mocks.snapshot.mockReset();
  mocks.snapshots.mockReset().mockResolvedValue([{ id: "snapshot", label: "PDF · 2026-12-25T06:56:38.644Z", sourceVersion: 3 }]);
  mocks.overview.mockReset().mockImplementation(async () => data);
  mocks.attributionCheck.mockReset().mockResolvedValue({
    checkId: "chk-1",
    version: 1,
    status: "PENDING_CONFIRMATION",
    declarationHistory: [
      { checkId: "chk-1", version: 1, status: "PENDING_CONFIRMATION", createdAt: "2026-12-25T07:00:00.000Z", isCurrent: true },
    ],
  });
  mocks.command.mockReset().mockResolvedValue(record("AI_DECLARATION"));
  mocks.packet.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("ManuscriptIntegrityPage (focused inline authorship)", () => {
  it("renders authorship attribution inline and hides dropdown when fewer than 2 declaration versions exist", async () => {
    mocks.snapshots.mockResolvedValue([
      { id: "snapshot", label: "PDF · 2026-12-25T06:56:38.644Z", sourceVersion: 39, checksum: "sha-39" },
      { id: "older", label: "PDF · 2026-12-24T06:56:38.644Z", sourceVersion: 12, checksum: "sha-12" },
    ]);
    await mount();
    const sheet = host.querySelector<HTMLElement>('[data-testid="inline-attribution"]');
    expect(sheet).not.toBeNull();
    expect(sheet?.dataset.inline).toBe("true");
    expect(sheet?.dataset.snapshot).toBe("snapshot");
    expect(sheet?.dataset.canWrite).toBe("true");
    expect(sheet?.dataset.readonly).toBe("false");
    expect(host.querySelector("select")).toBeNull();
    expect(host.textContent).toContain("Latest saved version");
    expect(host.textContent).not.toContain("v39");
  });

  it("shows declaration version dropdown when 2+ declarations exist and switches to read-only historical declaration", async () => {
    const history = [
      { checkId: "chk-2", version: 2, status: "PENDING_CONFIRMATION", createdAt: "2026-12-26T09:20:00.000Z", isCurrent: true },
      { checkId: "chk-1", version: 1, status: "SUPERSEDED", createdAt: "2026-12-26T08:52:00.000Z", isCurrent: false },
    ];
    mocks.attributionCheck.mockImplementation(async (_p: string, _m: string, _s: string, checkId?: string) =>
      checkId === "chk-1"
        ? { checkId: "chk-1", version: 1, status: "SUPERSEDED", isHistoricalDeclaration: true, declarationHistory: history }
        : { checkId: "chk-2", version: 2, status: "PENDING_CONFIRMATION", declarationHistory: history },
    );

    await mount("?check=chk-1");
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Declaration version"]');
    expect(select).not.toBeNull();
    expect(select?.options).toHaveLength(2);
    expect(select?.options[0]?.textContent).toContain("Declaration #2 · Current");
    expect(select?.options[1]?.textContent).toContain("Declaration #1 · Superseded");
    expect(host.textContent).toContain("Viewing superseded declaration #1 (read-only)");

    const oldSheet = host.querySelector<HTMLElement>('[data-testid="inline-attribution"]');
    expect(oldSheet?.dataset.check).toBe("chk-1");
    expect(oldSheet?.dataset.readonly).toBe("true");
    expect(oldSheet?.dataset.canWrite).toBe("false");

    await act(async () => button("Switch to current (#2)").click());
    await tick();
    await tick();

    const currentSheet = host.querySelector<HTMLElement>('[data-testid="inline-attribution"]');
    expect(currentSheet?.dataset.check).toBe("");
    expect(currentSheet?.dataset.readonly).toBe("false");
    expect(currentSheet?.dataset.canWrite).toBe("true");
  });

  it("keeps a closed round accessible without presenting it as a current approval", async () => {
    const history = [{ checkId: "ended", version: 1, status: "SUPERSEDED", createdAt: "2026-12-26T08:52:00.000Z", isCurrent: false }];
    mocks.attributionCheck.mockImplementation(async (_p: string, _m: string, _s: string, checkId?: string) => ({
      checkId: checkId ?? null, isHistoricalDeclaration: Boolean(checkId), declarationHistory: history,
    }));
    await mount("?check=ended");
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Declaration version"]')!;
    expect(select.value).toBe("ended");
    expect(select.options[0]?.value).toBe("");
    expect(host.querySelector<HTMLElement>('[data-testid="inline-attribution"]')?.dataset.readonly).toBe("true");
    await act(async () => { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await tick(); await tick();
    expect(host.querySelector<HTMLElement>('[data-testid="inline-attribution"]')?.dataset.readonly).toBe("false");
  });

  it("shows draft-changed warning when viewing a snapshot behind the current working manuscript", async () => {
    data.currentSnapshot = false;
    await mount();
    expect(host.textContent).toContain("The working manuscript has changed. These results only apply to saved version v3.");
  });

  it("links the owner to the editor without saving or sending from an older version", async () => {
    data.currentSnapshot = false;
    Object.assign(data.evidenceVersions, { sourceVersion: 4 });
    Object.assign(data.authorship, { viewerIsProjectOwner: true });
    await mount("?snapshot=snapshot");
    expect(host.textContent).toContain("Saved version v3 is read-only. The draft is now v4.");
    expect(host.querySelector<HTMLElement>('[data-testid="inline-attribution"]')?.dataset.readonly).toBe("true");
    expect(host.querySelector('a[href$="?authors=1"]')?.getAttribute("href")).toBe("/projects/project/manuscripts/manuscript?authors=1");
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expect(mocks.command).not.toHaveBeenCalled();
  });

  it.each(["member", "archived", "locked"])("does not offer to save a stale snapshot when %s", async reason => {
    data.currentSnapshot = false;
    data.permissions.canWrite = reason !== "archived";
    Object.assign(data.authorship, {
      viewerIsProjectOwner: reason !== "member",
      attributionLockSnapshotId: reason === "locked" ? "locked" : null,
    });
    await mount();
    expect(host.querySelector('a[href$="?authors=1"]')).toBeNull();
    if (reason === "member") expect(host.textContent).toContain("The project owner needs to save");
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });

  it("locks deep-linked older snapshots to read-only and lets users switch back to the latest snapshot in one click", async () => {
    mocks.snapshots.mockResolvedValue([
      { id: "snap-v3", label: "PDF", sourceVersion: 3, checksum: "sha-v3" },
      { id: "snap-v1", label: "PDF", sourceVersion: 1, checksum: "sha-v1" },
    ]);
    mocks.overview.mockImplementation(async (_p: string, _m: string, snapshotId: string) => ({
      ...data,
      snapshotId,
      snapshotVersion: snapshotId === "snap-v3" ? 3 : 1,
      currentSnapshot: snapshotId === "snap-v3",
    }));

    await mount("?snapshot=snap-v1");
    expect(host.textContent).toContain("Viewing older version v1 (read-only)");
    const oldSheet = host.querySelector<HTMLElement>('[data-testid="inline-attribution"]');
    expect(oldSheet?.dataset.readonly).toBe("true");
    expect(oldSheet?.dataset.canWrite).toBe("false");

    await act(async () => button("Switch to latest (v3)").click());
    await tick();

    const latestSheet = host.querySelector<HTMLElement>('[data-testid="inline-attribution"]');
    expect(latestSheet?.dataset.snapshot).toBe("snap-v3");
    expect(latestSheet?.dataset.readonly).toBe("false");
    expect(latestSheet?.dataset.canWrite).toBe("true");
  });

  it("preserves former-author declaration packet review and explains stale recovery", async () => {
    mocks.packet.mockResolvedValue({
      record: record("AI_DECLARATION", { disclosure: "Old declaration" }),
      snapshotChecksum: "checksum",
      viewerId: "actor",
      stale: true,
      latestRecordId: "new-record",
      canAcknowledge: true,
      notice: "Not a certificate",
    });
    await mount("?snapshot=snapshot&declaration=AI_DECLARATION");
    expect(button("Confirm AI disclosure")).toBeUndefined();
    expect(host.textContent).toContain("no longer matches the current evidence");
    expect(host.querySelector('a[href*="new-record"]')).not.toBeNull();
  });

  it("offers retry after loading fails and handles empty snapshot history", async () => {
    mocks.overview.mockRejectedValueOnce(new Error("Offline"));
    await mount();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => button("Try again").click());
    await tick();
    expect(host.querySelector('[data-testid="inline-attribution"]')).not.toBeNull();

    mocks.snapshots.mockResolvedValue([]);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(host.textContent).toContain("No versions have been sent");
    expect(host.querySelector('a[href$="?authors=1"]')).toBeTruthy();
  });

  it("redirects mentors or former members who open /integrity?snapshot=... directly to /attribution/:snapshotId", async () => {
    mocks.snapshots.mockRejectedValueOnce({ response: { status: 404, data: { error: { message: "Mở không gian cố vấn để xem nội dung được chia sẻ" } } } });
    await mount("?snapshot=snap-123");
    expect(host.querySelector('[data-testid="scoped-attribution-route"]')).not.toBeNull();
  });
});
