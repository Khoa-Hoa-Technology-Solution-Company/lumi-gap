import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { renderNotification, type NotificationTextFields } from "../../notifications/notification-messages.js";
import {
  extractNormalizedDoisFromPdf,
  hasDangerousPdfActiveContent,
  validatePrivateProjectPdf,
} from "../project-pdf-validation.js";
import { SendProjectChatMessageSchema } from "../dto/project-chat.schema.js";

const mockState = vi.hoisted(() => ({
  tx: null as Record<string, unknown> | null,
  projectStatus: "ACTIVE",
  events: [] as Array<{ type: string; kind: string; id: string }>,
  ledgerCalls: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<NotificationTextFields & { userId: string; type: string }>,
}));

vi.mock("../workspace-access.js", () => ({
  withWorkspace: vi.fn(async (projectId: string, actorId: string, _opts: unknown, fn: (ctx: unknown) => Promise<unknown>) =>
    fn({
      tx: mockState.tx,
      project: { id: projectId, status: mockState.projectStatus, ownerId: "owner-1" },
      actorId,
      canWrite: true,
    }),
  ),
  workspaceEvent: vi.fn(async (_ctx: unknown, type: string, kind: string, id: string) => {
    mockState.events.push({ type, kind, id });
  }),
}));

vi.mock("../project-evidence.service.js", () => ({
  researchPaper: vi.fn(async () => ({ id: "pp-1", paperId: PAPER_ID, screeningStatus: "UNDECIDED" })),
}));

vi.mock("../../audit/research-ledger.service.js", () => ({
  researchLedgerService: {
    record: vi.fn(async (input: Record<string, unknown>) => {
      mockState.ledgerCalls.push(input);
    }),
  },
}));

vi.mock("../../notifications/notification.service.js", () => ({
  notificationService: {
    create: vi.fn(async (input: (typeof mockState.notifications)[number]) => {
      mockState.notifications.push(input);
    }),
  },
}));

import { projectSourcesService } from "../project-sources.service.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_B = "22222222-2222-4222-8222-222222222222";
const REVIEWER_A = "33333333-3333-4333-8333-333333333333";
const PAPER_ID = "44444444-4444-4444-8444-444444444444";

async function makeValidPdf(options?: { subject?: string; pages?: number }): Promise<Buffer> {
  const doc = await PDFDocument.create();
  if (options?.subject) doc.setSubject(options.subject);
  const count = options?.pages ?? 2;
  for (let i = 0; i < count; i++) doc.addPage([600, 800]);
  const bytes = await doc.save({ useObjectStreams: false });
  return Buffer.from(bytes);
}

describe("project-pdf-validation (OWASP + structural + DOI identity matching)", () => {
  it("accepts a valid PDF, returns page count, and detects matching vs missing vs mismatched DOI", async () => {
    const matchedPdf = await makeValidPdf({ subject: "DOI: 10.1000/clinical-2025", pages: 3 });
    expect(extractNormalizedDoisFromPdf(matchedPdf)).toContain("10.1000/clinical-2025");

    const okMatched = await validatePrivateProjectPdf(matchedPdf, "https://doi.org/10.1000/clinical-2025");
    expect(okMatched).toMatchObject({ pageCount: 3, identityStatus: "DOI_MATCHED" });

    // Missing DOI on paper or PDF is allowed cleanly without mentor approval
    const noDoiPdf = await makeValidPdf({ pages: 1 });
    const okUnverified = await validatePrivateProjectPdf(noDoiPdf, "10.1000/clinical-2025");
    expect(okUnverified).toMatchObject({ pageCount: 1, identityStatus: "UNVERIFIED" });

    // Wrong PDF (explicitly different DOI) is rejected with 409 PDF_IDENTITY_MISMATCH
    await expect(validatePrivateProjectPdf(matchedPdf, "10.1000/completely-different")).rejects.toMatchObject({
      statusCode: 409,
      code: "PDF_IDENTITY_MISMATCH",
    });
  });

  it("rejects active dangerous PDF tokens (/JavaScript, /Launch, /RichMedia), non-PDF bytes, and oversized files", async () => {
    const jsPayload = Buffer.from("%PDF-1.7\n1 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj\n%%EOF", "latin1");
    expect(hasDangerousPdfActiveContent(jsPayload)).toBe(true);
    await expect(validatePrivateProjectPdf(jsPayload, null)).rejects.toMatchObject({
      statusCode: 400,
      code: "PDF_UNSAFE_CONTENT",
    });

    await expect(validatePrivateProjectPdf(Buffer.from("not a pdf"), null)).rejects.toMatchObject({ statusCode: 400 });
    await expect(validatePrivateProjectPdf(Buffer.alloc(10 * 1024 * 1024 + 1, 0x25), null)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("projectSourcesService.upload collaborative workflow, deduplication, and blind-safe notification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.projectStatus = "ACTIVE";
    mockState.events = [];
    mockState.ledgerCalls = [];
    mockState.notifications = [];
  });

  it("uploads PDF before/during screening without manual approval, notifies active co-reviewers blindly, and deduplicates repeat uploads", async () => {
    const validPdf = await makeValidPdf({ subject: "DOI: 10.1000/target-paper", pages: 2 });
    const storedFiles = new Map<string, { id: string; sha256: string; byteSize: number }>();

    mockState.tx = {
      paper: {
        findUnique: vi.fn(async () => ({ id: PAPER_ID, title: "Clinical Retrieval Paper", doi: "10.1000/target-paper" })),
      },
      projectPaperFile: {
        findUnique: vi.fn(async ({ where }: { where: { projectId_paperId_sha256: { sha256: string } } }) => {
          return storedFiles.get(where.projectId_paperId_sha256.sha256) ?? null;
        }),
        aggregate: vi.fn(async () => ({ _sum: { byteSize: 0 } })),
        create: vi.fn(async ({ data }: { data: { id: string; sha256: string; byteSize: number } }) => {
          const row = { id: data.id, sha256: data.sha256, byteSize: data.byteSize };
          storedFiles.set(data.sha256, row);
          return row;
        }),
      },
      screeningRound: {
        findFirst: vi.fn(async () => ({
          id: "round-1",
          status: "IN_REVIEW",
        })),
      },
      screeningAssignment: {
        findMany: vi.fn(async () => [
          { reviewerId: REVIEWER_A },
          { reviewerId: ACTOR_B },
        ]),
      },
    };

    // 1. First upload by non-exclusive teammate B while A is actively reviewing
    const first = await projectSourcesService.upload(PROJECT_ID, ACTOR_B, PAPER_ID, validPdf);
    expect(first).toMatchObject({ duplicate: false, identityStatus: "DOI_MATCHED", pageCount: 2 });
    expect(mockState.events).toEqual([{ type: "PRIVATE_SOURCE_UPLOADED", kind: "PAPER", id: PAPER_ID }]);
    expect(mockState.ledgerCalls).toHaveLength(1);

    // Blind-safe notification sent ONLY to active reviewer A (not self), never revealing uploader/reviewer decisions
    expect(mockState.notifications).toHaveLength(1);
    expect(mockState.notifications[0]).toMatchObject({
      userId: REVIEWER_A,
      type: "project_source_pdf_uploaded",
      messageKey: "projects.paper_pdf_added",
      messageParams: { paper: "Clinical Retrieval Paper" },
    });
    const notification = mockState.notifications[0]!;
    expect(renderNotification(notification, "vi")).toEqual({
      title: "Đã có PDF toàn văn",
      message: "Một thành viên đã bổ sung PDF cho bài Clinical Retrieval Paper. Bản đánh giá của bạn vẫn được lưu.",
    });
    expect(renderNotification(notification, "en")).toEqual({
      title: "A paper PDF is available",
      message: "A teammate added a PDF for Clinical Retrieval Paper. Your review is unchanged.",
    });

    // 2. Duplicate upload of same PDF returns prior file without duplicating row, event, or notification
    const second = await projectSourcesService.upload(PROJECT_ID, REVIEWER_A, PAPER_ID, validPdf);
    expect(second).toMatchObject({ id: first.id, duplicate: true });
    expect(mockState.events).toHaveLength(1);
    expect(mockState.notifications).toHaveLength(1);
  });

  it("blocks PDF upload on COMPLETED projects", async () => {
    mockState.projectStatus = "COMPLETED";
    const validPdf = await makeValidPdf({ pages: 1 });
    await expect(projectSourcesService.upload(PROJECT_ID, ACTOR_B, PAPER_ID, validPdf)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe("SendProjectChatMessageSchema single-paper grounding extension", () => {
  it("accepts optional paperId and selectedPassage while keeping backwards compatibility", () => {
    const basic = SendProjectChatMessageSchema.parse({ message: "Summarize project papers" });
    expect(basic.scope).toBe("private");

    const scoped = SendProjectChatMessageSchema.parse({
      message: "Giải thích phương pháp này",
      scope: "private",
      paperId: PAPER_ID,
      selectedPassage: {
        quote: "We evaluate a dual-encoder retriever on 500 clinical queries.",
        locator: "Abstract",
        sourceScope: "ABSTRACT",
      },
    });
    expect(scoped.paperId).toBe(PAPER_ID);
    expect(scoped.selectedPassage?.locator).toBe("Abstract");
  });
});
