import { beforeEach, describe, expect, it, vi } from "vitest";
import { sourceState } from "../../workspaces/manuscript-source.js";

const mockState = vi.hoisted(() => ({
  tx: null as Record<string, unknown> | null,
  ledgerCalls: [] as Array<Record<string, unknown>>,
}));

const PROJECT_UUID = "11111111-1111-4111-8111-111111111111";
const ACTOR_UUID = "22222222-2222-4222-8222-222222222222";
const LEGACY_PROJECT_ID = "6ab33f1537802fe30d38753b";
const LEGACY_ACTOR_ID = "6ab33f1537802fe30d38753c";

vi.mock("../workspace-access.js", () => ({
  withWorkspace: vi.fn(async (_projectId: string, _actorId: string, _opts: unknown, fn: (ctx: unknown) => Promise<unknown>) =>
    fn({
      tx: mockState.tx,
      project: { id: PROJECT_UUID, ownerId: ACTOR_UUID, title: "Test Project" },
      actorId: ACTOR_UUID,
      role: "OWNER",
    }),
  ),
}));

vi.mock("../../audit/research-ledger.service.js", () => ({
  researchLedgerService: {
    record: vi.fn(async (input: Record<string, unknown>) => {
      mockState.ledgerCalls.push(input);
    }),
    getProjectSecurityOverview: vi.fn(async () => ({ recentEvents: [] })),
  },
}));

import { scientificIntegrityService } from "../scientific-integrity.service.js";

describe("scientificIntegrityService.verifyCitation", () => {
  const createActivityMock = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "act-1", ...data }));

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.ledgerCalls = [];
    const longKey = "VeryLongCitationKey_2026_" + "a".repeat(55);
    const texState = Buffer.from(sourceState(`\\section{Intro}\nSee \\cite{demo2026feedback,${longKey}}.\n`));
    const bibState = Buffer.from(sourceState(`@article{demo2026feedback, title={Demo}, year={2026}}\n`));
    mockState.tx = {
      draftWorkspace: {
        findMany: vi.fn(async () => [{ id: "ms-1" }]),
      },
      manuscriptFile: {
        findMany: vi.fn(async () => [
          { id: "f-tex", path: "main.tex", crdtState: texState },
          { id: "f-bib", path: "references.bib", crdtState: bibState },
        ]),
      },
      projectActivity: {
        create: createActivityMock,
      },
    };
  });

  it("uses resolved context.actorId UUID (never raw 24-char legacy Mongo actorId) and caps entityId at 64 chars", async () => {
    const longKey = "VeryLongCitationKey_2026_" + "a".repeat(55);
    expect(longKey.length).toBeGreaterThan(64);

    await scientificIntegrityService.verifyCitation(LEGACY_PROJECT_ID, LEGACY_ACTOR_ID, {
      citationKey: longKey,
      action: "VERIFY",
    });

    expect(createActivityMock).toHaveBeenCalledTimes(1);
    const activityData = createActivityMock.mock.calls[0]![0].data;
    expect(activityData.actorId).toBe(ACTOR_UUID);
    expect(activityData.actorId).not.toBe(LEGACY_ACTOR_ID);
    expect(String(activityData.entityId).length).toBe(64);
    expect((activityData.metadata as Record<string, unknown>).citationKey).toBe(longKey);

    expect(mockState.ledgerCalls).toHaveLength(1);
    expect(mockState.ledgerCalls[0]!.actorId).toBe(ACTOR_UUID);
    expect(mockState.ledgerCalls[0]!.resourceId).toBe(longKey);
  });
});
