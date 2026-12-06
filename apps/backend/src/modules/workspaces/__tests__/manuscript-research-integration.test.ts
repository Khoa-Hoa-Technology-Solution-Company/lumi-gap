import { describe, expect, it } from "vitest";
import { analyzePaperCitationInManuscript, stripLatexComments } from "../manuscript-citation-usage.js";
import { manuscriptAiSchema } from "../dto/manuscript-ai.schema.js";
import { manuscriptAiSystem } from "../manuscript-ai-policy.js";
import { loadManuscriptAdoptedEvidence } from "../manuscript-research-sources.service.js";

describe("manuscript-citation-usage", () => {
  it("strips unescaped LaTeX comments while preserving escaped percent signs", () => {
    const tex = "Accuracy reached 95\\% in tests % \\cite{hidden2024}\n% full line comment \\cite{ignored2024}\nSee \\cite{real2024}.";
    const cleaned = stripLatexComments(tex);
    expect(cleaned).toContain("95\\%");
    expect(cleaned).not.toContain("hidden2024");
    expect(cleaned).not.toContain("ignored2024");
    expect(cleaned).toContain("\\cite{real2024}");
  });

  it("distinguishes active body citations from bibliography-only entries, nocite, and comments", () => {
    const paperId = "11111111-1111-4111-8111-111111111111";
    const bib = `% lumigap-paper:${paperId}\n@article{smith2024,\n  title={Study}\n}`;

    // 1. Present in .bib only (not cited in .tex)
    const bibOnly = analyzePaperCitationInManuscript(bib, "No citations here.", paperId, "fallback2024");
    expect(bibOnly).toEqual({ citationKey: "smith2024", inBib: true, citedInTex: false, nociteOnly: false });

    // 2. Present in \nocite only — must NOT count as body citation
    const nocite = analyzePaperCitationInManuscript(bib, "\\nocite{smith2024}", paperId, "fallback2024");
    expect(nocite).toEqual({ citationKey: "smith2024", inBib: true, citedInTex: false, nociteOnly: true });

    // 3. Commented out in .tex — must NOT count as body citation
    const commented = analyzePaperCitationInManuscript(bib, "% \\cite{smith2024}", paperId, "fallback2024");
    expect(commented).toEqual({ citationKey: "smith2024", inBib: true, citedInTex: false, nociteOnly: false });

    // 4. Actual in-text citation (natbib/biblatex multi-key with optional notes)
    const cited = analyzePaperCitationInManuscript(bib, "Prior work \\citep[see][p. 4]{other2023, smith2024} shows.", paperId, "fallback2024");
    expect(cited).toEqual({ citationKey: "smith2024", inBib: true, citedInTex: true, nociteOnly: false });
  });
});

describe("manuscriptAiSchema & section guardrails", () => {
  const base = {
    fileId: "22222222-2222-4222-8222-222222222222",
    action: "continue" as const,
    from: 0,
    to: 0,
    original: "",
    instruction: "Draft related work comparison",
    language: "English",
  };

  it("accepts up to 10 explicit selectedEvidence items with expectedVersion and sectionIntent", () => {
    const parsed = manuscriptAiSchema.parse({
      ...base,
      sectionIntent: "related_work",
      selectedEvidence: [
        { evidenceId: "33333333-3333-4333-8333-333333333333", expectedVersion: 2 },
      ],
    });
    expect(parsed.sectionIntent).toBe("related_work");
    expect(parsed.selectedEvidence).toHaveLength(1);
  });

  it("rejects more than 10 selectedEvidence items or version < 1", () => {
    const tooMany = Array.from({ length: 11 }, (_, i) => ({
      evidenceId: `33333333-3333-4333-8333-3333333333${String(i).padStart(2, "0")}`,
      expectedVersion: 1,
    }));
    expect(() => manuscriptAiSchema.parse({ ...base, selectedEvidence: tooMany })).toThrow();
    expect(() =>
      manuscriptAiSchema.parse({
        ...base,
        selectedEvidence: [{ evidenceId: "33333333-3333-4333-8333-333333333333", expectedVersion: 0 }],
      }),
    ).toThrow();
  });

  it("injects section-specific anti-fabrication guardrails into system prompt", () => {
    const methodPrompt = manuscriptAiSystem("continue", "methodology");
    expect(methodPrompt).toContain("NEVER claim the current team executed a referenced paper's methodology");
    expect(methodPrompt).toContain('NEVER describe sourceScope:"ABSTRACT" evidence as full-text analysis');

    const discussionPrompt = manuscriptAiSystem("continue", "discussion");
    expect(discussionPrompt).toContain("NEVER present prior work's experimental results");
  });
});

describe("loadManuscriptAdoptedEvidence stale detection", () => {
  it("flags adopted evidence as stale when revised to a newer version or reverted from ACCEPTED", async () => {
    const evId = "44444444-4444-4444-8444-444444444444";
    const paperId = "55555555-5555-4555-8555-555555555555";
    const manuscriptId = "66666666-6666-4666-8666-666666666666";
    const projectId = "77777777-7777-4777-8777-777777777777";
    const actorId = "88888888-8888-4888-8888-888888888888";

    const fakeTx = {
      researchEvidenceEvent: {
        findMany: async () => [
          {
            id: "ev-ledger-1",
            actorId,
            eventType: "MANUSCRIPT_AI_ACCEPTED",
            resourceKind: "MANUSCRIPT_AI_ACCEPTANCE",
            resourceId: "acc-1",
            createdAt: new Date("2026-12-06T00:00:00Z"),
            metadata: {
              manuscriptId,
              runId: "run-1",
              fileId: "file-1",
              sequence: 7,
              adoptedEvidence: [{ evidenceId: evId, version: 1, paperId, citationKey: "smith2024", claim: "Original v1 claim" }],
            },
          },
        ],
      },
      manuscriptAiAcceptance: {
        findMany: async () => [{ id: "acc-1", runId: "run-1", fileId: "file-1", sequence: 7 }],
      },
      projectEvidenceItem: {
        findMany: async () => [
          { id: evId, version: 2, reviewState: "PENDING", claim: "Revised v2 claim", sourceSnapshot: {} },
        ],
      },
      paper: {
        findMany: async () => [
          { id: paperId, title: "Smith Study", abstractText: "Abstract", doi: "10.1000/x", pdfPath: null, paperLink: null, openAccessUrl: null, dataStatus: "active" },
        ],
      },
      paperDocument: { findMany: async () => [] },
      projectPaper: { findMany: async () => [{ paperId, screeningStatus: "INCLUDED" }] },
      screeningSettings: { count: async () => 0, findUnique: async () => null },
      screeningRound: { findMany: async () => [] },
      user: { findMany: async () => [{ id: actorId, fullName: "Nguyen Van A" }] },
    };

    const records = await loadManuscriptAdoptedEvidence(fakeTx as never, projectId, manuscriptId);
    expect(records).toHaveLength(1);
    expect(records[0]!.adoptedVersion).toBe(1);
    expect(records[0]!.currentVersion).toBe(2);
    expect(records[0]!.stale).toBe(true);
    expect(records[0]!.staleReasons.join(" ")).toContain("v1 lên v2");
    expect(records[0]!.staleReasons.join(" ")).toContain("chờ kiểm chứng lại");
  });
});
