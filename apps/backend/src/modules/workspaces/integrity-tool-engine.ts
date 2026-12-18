import type {
  IntegrityCheckerId,
  IntegrityCheckerRunResult,
  IntegrityCitationAudit,
  IntegrityEthicsDeclarationInput,
  IntegrityExecutionStatus,
  IntegrityReadiness,
  IntegritySimilarityReportInput,
  IntegrityToolCheckRun,
  IntegrityToolFinding,
  ManuscriptManifest,
  ScientificIntegrityCheckKey,
} from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  analyzeSnapshotCitations,
  integrityDigest,
  type CitationMetadata,
  type ProjectCitationScreeningContext,
} from "./integrity-citations.js";
import { isValidDoiSyntax, lookupExternalDois } from "./integrity-doi-lookup.js";
import { normalizeProjectDoi } from "../projects/project-paper-identity.js";

type Db = Prisma.TransactionClient;

export interface ToolCheckEngineInput {
  tx: Db;
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  snapshotVersion: number;
  snapshotChecksum: string;
  snapshotCreatedAt: Date;
  manifest: ManuscriptManifest;
  view: IntegrityReadiness;
  localMetadata: CitationMetadata[];
  screeningContext: ProjectCitationScreeningContext[];
  externalLookupPolicy?: string | null;
  includeExternalLookups?: boolean;
  fetchImpl?: typeof fetch;
}

const RULE_VERSION = "LUMIGAP_TOOL_INTEGRITY_V1";

function makeFinding(
  input: Omit<IntegrityToolFinding, "id" | "checkedAt"> & { checkedAt: string },
): IntegrityToolFinding {
  const id = integrityDigest({
    checker: input.checker,
    criterionKey: input.criterionKey,
    code: input.code,
    locator: input.locator ?? "",
    evidenceRef: input.evidenceRef ?? "",
    title: input.title,
  }).slice(0, 16);
  return { id, ...input };
}

async function runIsolatedChecker(
  checkerId: IntegrityCheckerId,
  criteria: ScientificIntegrityCheckKey[],
  sourceProvider: string,
  inputChecksum: string,
  checkedAt: string,
  fn: () => Promise<{
    executionStatus: IntegrityExecutionStatus;
    summary: string;
    findings: IntegrityToolFinding[];
    limitations: string[];
    metrics?: Record<string, number | string | boolean | null>;
  }>,
): Promise<IntegrityCheckerRunResult> {
  try {
    const res = await fn();
    return {
      checkerId,
      criteria,
      executionStatus: res.executionStatus,
      sourceProvider,
      checkedAt,
      ruleVersion: RULE_VERSION,
      inputChecksum,
      summary: res.summary,
      limitations: res.limitations,
      findings: res.findings,
      ...(res.metrics ? { metrics: res.metrics } : {}),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected checker failure";
    return {
      checkerId,
      criteria,
      executionStatus: "FAILED",
      sourceProvider,
      checkedAt,
      ruleVersion: RULE_VERSION,
      inputChecksum,
      summary: `Check could not complete: ${msg}`,
      limitations: [
        "Tool failure does not indicate an integrity violation. Retry this check or verify manually.",
      ],
      findings: [],
    };
  }
}

export async function runToolAssistedIntegrityChecks(
  input: ToolCheckEngineInput,
): Promise<{ run: IntegrityToolCheckRun; citationAudit: IntegrityCitationAudit }> {
  const checkedAt = new Date().toISOString();
  const baseAudit = analyzeSnapshotCitations(input.manifest, input.localMetadata, input.screeningContext);

  // Determine uncached DOIs for Reference Validator / Retraction Checker
  const cachedDois = new Set(input.localMetadata.map(item => normalizeProjectDoi(item.doi)));
  const missingDois = [
    ...new Set(
      baseAudit.entries
        .map(entry => entry.doi)
        .filter((doi): doi is string => Boolean(doi && isValidDoiSyntax(doi) && !cachedDois.has(normalizeProjectDoi(doi)))),
    ),
  ];

  let externalOutcomes: Awaited<ReturnType<typeof lookupExternalDois>> = {
    outcomes: [],
    providerAvailable: true,
  };
  let enrichedAudit = baseAudit;

  if (input.includeExternalLookups !== false && missingDois.length > 0) {
    externalOutcomes = await lookupExternalDois(missingDois, {
      externalLookupPolicy: input.externalLookupPolicy,
      fetchImpl: input.fetchImpl,
    });
    const externalMeta = externalOutcomes.outcomes
      .map(o => o.metadata)
      .filter((m): m is CitationMetadata => Boolean(m));
    if (externalMeta.length > 0) {
      enrichedAudit = analyzeSnapshotCitations(
        input.manifest,
        [...input.localMetadata, ...externalMeta],
        input.screeningContext,
      );
    }
  }

  const checkers: IntegrityCheckerRunResult[] = [];

  // 1. CITATION_CHECKER
  checkers.push(
    await runIsolatedChecker(
      "CITATION_CHECKER",
      ["sources", "borrowing"],
      "LumiGap LaTeX Citation Parser (LATEX_CITATIONS_V1)",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const technicalCodes = new Set([
          "UNDEFINED_CITATION",
          "DUPLICATE_IDENTIFIER",
          "MALFORMED_BIBTEX",
          "MAIN_FILE_UNAVAILABLE",
          "ANALYSIS_LIMIT",
          "MISSING_BIBLIOGRAPHY",
        ]);
        for (const f of enrichedAudit.findings) {
          if (!technicalCodes.has(f.code) && !f.code.startsWith("SCREENING_")) continue;
          if (f.code.startsWith("SCREENING_")) continue; // handled in SCREENING_INTEGRITY
          findings.push(
            makeFinding({
              checker: "CITATION_CHECKER",
              criterionKey: "sources",
              code: f.code,
              severity: ["MAIN_FILE_UNAVAILABLE", "UNDEFINED_CITATION"].includes(f.code) ? "WARNING" : "INFO",
              title:
                f.code === "UNDEFINED_CITATION"
                  ? `Citation key "${f.key ?? "unknown"}" not found in bibliography`
                  : f.code === "DUPLICATE_IDENTIFIER"
                    ? `Duplicate bibliography key "${f.key ?? "unknown"}"`
                    : f.code,
              description: f.message,
              sourceProvider: "LATEX_CITATIONS_V1",
              ...(f.file ? { locator: f.key ? `${f.file} (${f.key})` : f.file } : f.key ? { locator: f.key } : {}),
              limitations: "Technical citation key resolution only; does not verify claim support.",
              recommendedAction:
                f.code === "UNDEFINED_CITATION"
                  ? "Add the missing entry to the manuscript bibliography or fix the citation key typo."
                  : "Review the bibliography file and re-run citation verification.",
              checkedAt,
            }),
          );
        }
        const incomplete = enrichedAudit.findings.some(f =>
          ["MAIN_FILE_UNAVAILABLE", "ANALYSIS_LIMIT"].includes(f.code),
        );
        return {
          executionStatus: incomplete ? "PARTIAL" : "COMPLETED",
          summary: `${enrichedAudit.citedKeys.length} cited key(s), ${enrichedAudit.entries.length} bibliography entr(y/ies) across ${enrichedAudit.files.length} file(s).`,
          findings,
          limitations: [
            "Valid citation syntax and resolved bibliography keys do not establish that the cited source supports the manuscript claim.",
          ],
          metrics: {
            citedKeys: enrichedAudit.citedKeys.length,
            bibliographyEntries: enrichedAudit.entries.length,
            filesScanned: enrichedAudit.files.length,
            technicalFindings: findings.length,
          },
        };
      },
    ),
  );

  // 2. REFERENCE_VALIDATOR
  checkers.push(
    await runIsolatedChecker(
      "REFERENCE_VALIDATOR",
      ["sources"],
      "Project Corpus + Crossref / OpenAlex",
      enrichedAudit.metadataDigest,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        let noDoiCount = 0;
        let mismatchCount = 0;
        let notFoundCount = 0;
        let unavailableCount = 0;

        for (const entry of enrichedAudit.entries) {
          if (!entry.doi) {
            noDoiCount++;
            continue;
          }
          if (!isValidDoiSyntax(entry.doi)) {
            findings.push(
              makeFinding({
                checker: "REFERENCE_VALIDATOR",
                criterionKey: "sources",
                code: "INVALID_DOI_SYNTAX",
                severity: "WARNING",
                title: `Invalid DOI format for "${entry.key}"`,
                description: `The DOI "${entry.doi}" does not match standard DOI syntax (10.xxxx/...).`,
                sourceProvider: "DOI_SYNTAX_RULE",
                locator: `${entry.file} (${entry.key})`,
                recommendedAction: "Verify the DOI on the publisher page or remove the malformed DOI.",
                checkedAt,
              }),
            );
            continue;
          }
          if (entry.metadata === "NEEDS_REVIEW") {
            mismatchCount++;
            findings.push(
              makeFinding({
                checker: "REFERENCE_VALIDATOR",
                criterionKey: "sources",
                code: "METADATA_MISMATCH",
                severity: "WARNING",
                title: `Metadata mismatch for "${entry.key}"`,
                description: `Bibliography metadata for "${entry.key}" differs from verified ${entry.evidence?.provider ?? "provider"} metadata (${entry.doi}).`,
                sourceProvider: entry.evidence?.provider ?? "metadata-provider",
                locator: `${entry.file} (${entry.key})`,
                evidenceRef: entry.doi,
                recommendedAction: "Compare title, authors, and publication year against the publisher record.",
                checkedAt,
              }),
            );
          } else if (entry.metadata === "UNAVAILABLE") {
            const ext = externalOutcomes.outcomes.find(
              o => normalizeProjectDoi(o.doi) === normalizeProjectDoi(entry.doi!),
            );
            if (ext?.status === "UNAVAILABLE") {
              unavailableCount++;
            } else if (ext?.status === "NOT_FOUND") {
              notFoundCount++;
              findings.push(
                makeFinding({
                  checker: "REFERENCE_VALIDATOR",
                  criterionKey: "sources",
                  code: "DOI_NOT_FOUND",
                  severity: "INFO",
                  title: `DOI not found in Crossref/OpenAlex for "${entry.key}"`,
                  description: `DOI "${entry.doi}" was not returned by Crossref or OpenAlex. Manual verification is required; not found does not prove the source is invalid.`,
                  sourceProvider: "crossref/openalex",
                  locator: `${entry.file} (${entry.key})`,
                  evidenceRef: entry.doi,
                  limitations: "Some publishers, regional journals, preprints, and institutional reports are not indexed in Crossref or OpenAlex.",
                  recommendedAction: "Verify the source manually via publisher website, ISBN, or institutional repository.",
                  checkedAt,
                }),
              );
            }
          }
        }

        if (noDoiCount > 0) {
          findings.push(
            makeFinding({
              checker: "REFERENCE_VALIDATOR",
              criterionKey: "sources",
              code: "NO_DOI_MANUAL_VERIFICATION",
              severity: "INFO",
              title: `${noDoiCount} reference(s) without DOI require manual verification if needed`,
              description: `${noDoiCount} bibliography entr(y/ies) do not include a DOI (e.g., books, theses, standards, technical reports). Absence of a DOI is valid for many scholarly sources and is not flagged as fabricated.`,
              sourceProvider: "REFERENCE_VALIDATOR",
              recommendedAction: "Review non-DOI sources manually using publisher, ISBN, or repository links.",
              checkedAt,
            }),
          );
        }

        const providerUnavailable = !externalOutcomes.providerAvailable || unavailableCount > 0;
        if (providerUnavailable) {
          findings.push(
            makeFinding({
              checker: "REFERENCE_VALIDATOR",
              criterionKey: "sources",
              code: "PROVIDER_UNAVAILABLE",
              severity: "INFO",
              title: "External metadata provider unavailable for some references",
              description:
                externalOutcomes.unavailableReason ??
                `${unavailableCount} DOI lookup(s) could not be completed because external metadata providers did not respond.`,
              sourceProvider: "crossref/openalex",
              limitations: "Provider unavailability means metadata could not be verified automatically; it does not mean the citation is valid or invalid.",
              recommendedAction: "Retry metadata verification later or verify manually.",
              checkedAt,
            }),
          );
        }

        const executionStatus: IntegrityExecutionStatus = providerUnavailable
          ? enrichedAudit.entries.some(e => e.metadata === "VERIFIED")
            ? "PARTIAL"
            : "UNAVAILABLE"
          : "COMPLETED";

        return {
          executionStatus,
          summary: `${enrichedAudit.entries.filter(e => e.metadata === "VERIFIED").length}/${enrichedAudit.entries.length} references verified via DOI metadata; ${noDoiCount} without DOI.`,
          findings,
          limitations: [
            "Sources without DOIs (books, theses, technical reports) are valid scholarly artifacts and require manual verification.",
            "Provider unavailability or 'not found' never establishes fabrication.",
          ],
          metrics: {
            verified: enrichedAudit.entries.filter(e => e.metadata === "VERIFIED").length,
            mismatches: mismatchCount,
            noDoi: noDoiCount,
            notFound: notFoundCount,
            providerUnavailable: unavailableCount,
          },
        };
      },
    ),
  );

  // 3. RETRACTION_CHECKER
  checkers.push(
    await runIsolatedChecker(
      "RETRACTION_CHECKER",
      ["sources"],
      "Crossref updated-by & OpenAlex is_retracted",
      enrichedAudit.metadataDigest,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        let retractedCount = 0;
        let correctedCount = 0;

        for (const entry of enrichedAudit.entries) {
          const ev = entry.evidence;
          if (!ev) continue;
          if (ev.status === "RETRACTED") {
            retractedCount++;
            findings.push(
              makeFinding({
                checker: "RETRACTION_CHECKER",
                criterionKey: "sources",
                code: "RETRACTED_SOURCE_CITED",
                severity: "WARNING",
                title: `Retracted source cited: "${entry.key}"`,
                description: `Provider "${ev.provider}" reports a retraction status for "${ev.title}" (${ev.doi}). Citing a retracted paper may still be valid if discussing the retraction itself — verify citation context and purpose.`,
                sourceProvider: ev.provider,
                locator: `${entry.file} (${entry.key})`,
                evidenceRef: ev.statusNoticeDoi ?? ev.doi,
                limitations: "Retraction warning requires human context review and never constitutes an automatic misconduct finding.",
                recommendedAction: "Confirm whether the citation analyzes the retraction explicitly or should be replaced.",
                checkedAt,
              }),
            );
          } else if (ev.status === "CORRECTED") {
            correctedCount++;
            findings.push(
              makeFinding({
                checker: "RETRACTION_CHECKER",
                criterionKey: "sources",
                code: "CORRECTED_SOURCE_CITED",
                severity: "INFO",
                title: `Published correction notice for "${entry.key}"`,
                description: `Provider "${ev.provider}" lists a correction/erratum for "${ev.title}" (${ev.doi}).`,
                sourceProvider: ev.provider,
                locator: `${entry.file} (${entry.key})`,
                evidenceRef: ev.statusNoticeDoi ?? ev.doi,
                recommendedAction: "Check the correction notice to confirm cited figures or conclusions were not revised.",
                checkedAt,
              }),
            );
          }
        }

        const providerUnavailable = !externalOutcomes.providerAvailable;
        return {
          executionStatus: providerUnavailable ? "PARTIAL" : "COMPLETED",
          summary:
            retractedCount || correctedCount
              ? `${retractedCount} retraction notice(s) and ${correctedCount} correction notice(s) detected.`
              : "No retraction or correction notices found among checked DOI metadata.",
          findings,
          limitations: [
            "Absence of a retraction notice does not guarantee a source has not been retracted; coverage depends on Crossref/OpenAlex indexing.",
          ],
          metrics: { retractedCount, correctedCount },
        };
      },
    ),
  );

  // 4. SCREENING_INTEGRITY
  checkers.push(
    await runIsolatedChecker(
      "SCREENING_INTEGRITY",
      ["sources", "data"],
      "LumiGap Screening History & Research Ledger",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const screeningEvents =
          typeof input.tx.researchEvidenceEvent?.findMany === "function"
            ? await input.tx.researchEvidenceEvent.findMany({
                where: {
                  projectId: input.projectId,
                  eventType: {
                    in: [
                      "SCREENING_PROTOCOL_UPDATED",
                      "SCREENING_CRITERIA_UPDATED",
                      "SCREENING_DECISION_CHANGED",
                      "SCREENING_PAPER_REOPENED",
                      "MANUSCRIPT_EXCLUDED_CITATION_RECORDED",
                    ],
                  },
                },
                orderBy: { createdAt: "desc" },
                take: 50,
                select: { id: true, eventType: true, actorId: true, createdAt: true, metadata: true },
              })
            : [];

        // Surface screening findings already detected by citation policy
        for (const f of enrichedAudit.findings) {
          if (!f.code.startsWith("SCREENING_")) continue;
          findings.push(
            makeFinding({
              checker: "SCREENING_INTEGRITY",
              criterionKey: "sources",
              code: f.code,
              severity: f.code === "SCREENING_EXCLUDED_REVIEW_NEEDED" ? "WARNING" : "INFO",
              title: `Screening traceability note for "${f.key ?? "citation"}"`,
              description: f.message,
              sourceProvider: "SCREENING_POLICY",
              ...(f.key ? { locator: f.key } : {}),
              limitations: "Protocol or screening changes may have valid methodological reasons; review recorded rationale.",
              recommendedAction: "Inspect screening history and verify documented inclusion/exclusion justification.",
              checkedAt,
            }),
          );
        }

        // Check for protocol relaxation events (e.g., requiredReviewers lowered)
        const protocolChanges = screeningEvents.filter(e =>
          ["SCREENING_PROTOCOL_UPDATED", "SCREENING_CRITERIA_UPDATED"].includes(e.eventType),
        );
        const reopenedEvents = screeningEvents.filter(e => e.eventType === "SCREENING_PAPER_REOPENED");
        if (protocolChanges.length > 0 || reopenedEvents.length > 0) {
          findings.push(
            makeFinding({
              checker: "SCREENING_INTEGRITY",
              criterionKey: "data",
              code: "SCREENING_HISTORY_CHANGES",
              severity: reopenedEvents.length > 0 ? "WARNING" : "INFO",
              title: "Screening protocol updates or reopened decisions recorded",
              description: `${protocolChanges.length} protocol/criteria change(s) and ${reopenedEvents.length} reopened paper decision(s) recorded in the Research Ledger. Review actor, timestamp, and rationale in Screening History.`,
              sourceProvider: "RESEARCH_LEDGER",
              limitations: "Screening protocol revisions do not imply cherry-picking; they are surfaced for methodological transparency.",
              recommendedAction: "Verify that protocol changes and reopened decisions have documented scientific rationale.",
              checkedAt,
            }),
          );
        }

        if (screeningEvents.length === 0 && findings.length === 0) {
          return {
            executionStatus: "NOT_RUN",
            summary: "No systematic screening protocol configured for this project (applicable only when screening is used).",
            findings: [],
            limitations: ["Standard non-systematic studies are not required to run a formal screening protocol."],
          };
        }

        return {
          executionStatus: "COMPLETED",
          summary: `${protocolChanges.length} protocol change(s), ${reopenedEvents.length} reopened decision(s), ${findings.length} traceability note(s).`,
          findings,
          limitations: [
            "Traceability highlights recorded screening events without concluding bias or cherry-picking.",
          ],
          metrics: {
            protocolChanges: protocolChanges.length,
            reopenedDecisions: reopenedEvents.length,
          },
        };
      },
    ),
  );

  // 5. EVIDENCE_SUPPORT
  checkers.push(
    await runIsolatedChecker(
      "EVIDENCE_SUPPORT",
      ["borrowing", "sources", "data"],
      "Adopted Research Evidence + Revision-pinned AI Pre-review",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const adopted = input.view.adoptedEvidence ?? [];

        // Check whether cited project papers only have abstracts (no full text / extracted evidence)
        const citedPaperIds = enrichedAudit.entries
          .map(e => e.evidence?.paperId)
          .filter((id): id is string => Boolean(id && !id.startsWith("external:")));

        let abstractOnlyCount = 0;
        if (citedPaperIds.length > 0 && typeof input.tx.paper?.findMany === "function") {
          const citedPapers = await input.tx.paper.findMany({
            where: { id: { in: citedPaperIds.slice(0, 100) } },
            select: { id: true, pdfPath: true },
          });
          abstractOnlyCount = citedPapers.filter(p => !p.pdfPath).length;
        }

        if (abstractOnlyCount > 0) {
          findings.push(
            makeFinding({
              checker: "EVIDENCE_SUPPORT",
              criterionKey: "sources",
              code: "ABSTRACT_ONLY_SOURCE_LIMITATION",
              severity: "INFO",
              title: `${abstractOnlyCount} cited source(s) have abstract-only coverage in workspace`,
              description: `${abstractOnlyCount} cited project paper(s) do not have full-text PDFs attached. Claim support cannot be rejected solely because a detail is absent from an abstract.`,
              sourceProvider: "PROJECT_PAPERS",
              limitations: "Full-text verification is unavailable for abstract-only sources.",
              recommendedAction: "Upload full-text PDF or attach verified evidence quotes if detailed claim verification is needed.",
              checkedAt,
            }),
          );
        }

        // Check revision-pinned AI pre-review findings if a submission revision exists for this snapshot
        let aiUnsupportedCount = 0;
        let aiCitationIssueCount = 0;
        if (typeof input.tx.submissionRevision?.findFirst === "function" && typeof input.tx.aiPreReview?.findMany === "function") {
          const rev = await input.tx.submissionRevision.findFirst({
            where: { manuscriptSnapshotId: input.snapshotId },
            orderBy: { createdAt: "desc" },
            select: { id: true, submissionId: true },
          });
          if (rev) {
            const preReviews = await input.tx.aiPreReview.findMany({
              where: { submissionId: rev.submissionId, status: "COMPLETED" },
              orderBy: { createdAt: "desc" },
              take: 5,
              select: { id: true, unsupportedClaims: true, citationIssues: true, rawStructuredOutput: true, completedAt: true },
            });
            const pinned = preReviews.find(pr => {
              const raw = pr.rawStructuredOutput as Record<string, unknown> | null;
              return raw?.sourceRevisionId === rev.id;
            });
            if (pinned) {
              const claims = Array.isArray(pinned.unsupportedClaims) ? pinned.unsupportedClaims : [];
              const citIssues = Array.isArray(pinned.citationIssues) ? pinned.citationIssues : [];
              aiUnsupportedCount = claims.length;
              aiCitationIssueCount = citIssues.length;

              for (const claim of claims.slice(0, 5)) {
                const text = typeof claim === "string" ? claim : JSON.stringify(claim);
                findings.push(
                  makeFinding({
                    checker: "EVIDENCE_SUPPORT",
                    criterionKey: "data",
                    code: "AI_ADVISORY_UNSUPPORTED_CLAIM",
                    severity: "WARNING",
                    title: "AI advisory: claim may need supporting evidence",
                    description: text.slice(0, 400),
                    sourceProvider: "AI_PRE_REVIEW (Advisory)",
                    evidenceRef: pinned.id,
                    limitations: "AI-assisted advisory only — does not prove a claim is false or unsupported, especially if full text is unavailable.",
                    recommendedAction: "Verify claim against original source/data or link verified evidence.",
                    checkedAt: pinned.completedAt?.toISOString() ?? checkedAt,
                  }),
                );
              }
              for (const issue of citIssues.slice(0, 5)) {
                const text = typeof issue === "string" ? issue : JSON.stringify(issue);
                findings.push(
                  makeFinding({
                    checker: "EVIDENCE_SUPPORT",
                    criterionKey: "borrowing",
                    code: "AI_ADVISORY_CITATION_ISSUE",
                    severity: "WARNING",
                    title: "AI advisory: citation attribution note",
                    description: text.slice(0, 400),
                    sourceProvider: "AI_PRE_REVIEW (Advisory)",
                    evidenceRef: pinned.id,
                    limitations: "AI-assisted advisory only — never a plagiarism determination.",
                    recommendedAction: "Review citation placement and attribution in the manuscript.",
                    checkedAt: pinned.completedAt?.toISOString() ?? checkedAt,
                  }),
                );
              }
            }
          }
        }

        return {
          executionStatus: "COMPLETED",
          summary: `${adopted.length} adopted evidence record(s); ${aiUnsupportedCount} AI advisory claim note(s); ${abstractOnlyCount} abstract-only source(s).`,
          findings,
          limitations: [
            "Evidence support signals are advisory and never constitute an automated scientific verdict.",
            "Abstract-only sources cannot be used to conclude a claim is unsupported.",
          ],
          metrics: {
            adoptedEvidenceCount: adopted.length,
            abstractOnlySources: abstractOnlyCount,
            aiAdvisoryUnsupportedClaims: aiUnsupportedCount,
            aiAdvisoryCitationIssues: aiCitationIssueCount,
          },
        };
      },
    ),
  );

  // 6. DATA_PROVENANCE
  checkers.push(
    await runIsolatedChecker(
      "DATA_PROVENANCE",
      ["data"],
      "LumiGap Research Outputs (ResearchEvidenceEvent)",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const outputEvents =
          typeof input.tx.researchEvidenceEvent?.findMany === "function"
            ? await input.tx.researchEvidenceEvent.findMany({
                where: { projectId: input.projectId, resourceKind: "RESEARCH_OUTPUT" },
                orderBy: { createdAt: "desc" },
                take: 100,
                select: { id: true, resourceId: true, artifactVersion: true, checksumSha256: true, createdAt: true, metadata: true },
              })
            : [];

        // Deduplicate latest version per resourceId
        const latestOutputs = new Map<string, (typeof outputEvents)[number]>();
        for (const ev of outputEvents) {
          const key = ev.resourceId ?? ev.id;
          if (!latestOutputs.has(key)) latestOutputs.set(key, ev);
        }
        const outputs = [...latestOutputs.values()].filter(ev => {
          const m = (ev.metadata ?? {}) as Record<string, unknown>;
          return m.deleted !== true && m.status !== "ARCHIVED";
        });

        if (outputs.length === 0) {
          return {
            executionStatus: "COMPLETED",
            summary: "No Research Outputs (datasets, code, experiments) registered. Acceptable for non-experimental / theoretical studies.",
            findings: [
              makeFinding({
                checker: "DATA_PROVENANCE",
                criterionKey: "data",
                code: "NO_RESEARCH_OUTPUTS_REGISTERED",
                severity: "INFO",
                title: "No datasets, code, or experimental outputs registered",
                description: "If this is a theoretical or literature-only study, data provenance checks may be marked Not Applicable. If the manuscript reports empirical results, register dataset/code provenance in Research Outcomes.",
                sourceProvider: "RESEARCH_OUTPUTS",
                limitations: "Absence of registered datasets is normal for non-experimental research.",
                recommendedAction: "Confirm whether the study is non-experimental or register dataset/code versions.",
                checkedAt,
              }),
            ],
            limitations: ["Non-experimental research is not required to attach datasets or code repositories."],
            metrics: { outputCount: 0, missingProvenance: 0, postSnapshotModified: 0 },
          };
        }

        let missingProvenance = 0;
        let postSnapshotModified = 0;
        for (const out of outputs) {
          const m = (out.metadata ?? {}) as Record<string, unknown>;
          const kind = typeof m.kind === "string" ? m.kind : "OUTPUT";
          const title = typeof m.title === "string" ? m.title : out.resourceId ?? "Research output";
          const immutableRef = typeof m.immutableRef === "string" ? m.immutableRef.trim() : "";
          const doi = typeof m.doi === "string" ? m.doi.trim() : "";
          const hasChecksum = Boolean(out.checksumSha256);

          if (["DATASET", "CODE", "EXPERIMENT"].includes(kind.toUpperCase()) && !immutableRef && !doi && !hasChecksum) {
            missingProvenance++;
            findings.push(
              makeFinding({
                checker: "DATA_PROVENANCE",
                criterionKey: "data",
                code: "MISSING_OUTPUT_VERSION_PROVENANCE",
                severity: "WARNING",
                title: `Missing version/origin provenance on ${kind.toLowerCase()} "${title}"`,
                description: `Research output "${title}" has no immutable commit SHA, release tag, DOI, or file checksum recorded.`,
                sourceProvider: "RESEARCH_OUTPUTS",
                evidenceRef: out.resourceId ?? out.id,
                recommendedAction: "Record dataset version/origin or source code commit SHA/release tag in Research Outcomes.",
                checkedAt,
              }),
            );
          }

          if (out.createdAt > input.snapshotCreatedAt) {
            postSnapshotModified++;
            findings.push(
              makeFinding({
                checker: "DATA_PROVENANCE",
                criterionKey: "data",
                code: "OUTPUT_MODIFIED_AFTER_SNAPSHOT",
                severity: "WARNING",
                title: `Research output "${title}" updated after manuscript snapshot`,
                description: `Output "${title}" was updated on ${out.createdAt.toISOString()}, after snapshot v${input.snapshotVersion} was created (${input.snapshotCreatedAt.toISOString()}).`,
                sourceProvider: "RESEARCH_OUTPUTS",
                evidenceRef: out.resourceId ?? out.id,
                recommendedAction: "Verify that manuscript numbers match the updated output or create a new manuscript snapshot.",
                checkedAt,
              }),
            );
          }
        }

        return {
          executionStatus: "COMPLETED",
          summary: `${outputs.length} Research Output(s) checked; ${missingProvenance} missing version provenance; ${postSnapshotModified} updated after snapshot.`,
          findings,
          limitations: [
            "Version hashes and commit SHAs establish traceability only; they do not certify data authenticity or execute user code.",
          ],
          metrics: { outputCount: outputs.length, missingProvenance, postSnapshotModified },
        };
      },
    ),
  );

  // 7. AUTHORSHIP_CHECKER
  checkers.push(
    await runIsolatedChecker(
      "AUTHORSHIP_CHECKER",
      ["authorship"],
      "LumiGap Manuscript Attribution & CRediT",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const auth = input.view.authorship;

        if (!auth.readyForInternalSubmission) {
          for (const reason of auth.blockingReasons) {
            findings.push(
              makeFinding({
                checker: "AUTHORSHIP_CHECKER",
                criterionKey: "authorship",
                code: auth.status === "DISPUTED" ? "AUTHORSHIP_DISPUTED" : "AUTHORSHIP_CONFIRMATION_PENDING",
                severity: "BLOCKER",
                title: auth.status === "DISPUTED" ? "Unresolved authorship dispute" : "Author confirmation incomplete",
                description: reason,
                sourceProvider: "MANUSCRIPT_ATTRIBUTION",
                evidenceRef: auth.checkId ?? undefined,
                recommendedAction: "Complete author confirmations or resolve attribution issues in the Attribution dialog.",
                checkedAt,
              }),
            );
          }
        }

        if (auth.omittedContributors.length > 0) {
          findings.push(
            makeFinding({
              checker: "AUTHORSHIP_CHECKER",
              criterionKey: "authorship",
              code: "OMITTED_CONTRIBUTORS_DETECTED",
              severity: "WARNING",
              title: `${auth.omittedContributors.length} contributor(s) not listed as authors or acknowledged`,
              description: "Recorded project contributors (including former members or mentors) are not yet accounted for in authorship or acknowledgements. Review through the attribution workflow; authorship is never assigned automatically.",
              sourceProvider: "MANUSCRIPT_ATTRIBUTION",
              recommendedAction: "Review omitted contributors and confirm whether they should be co-authors, acknowledged, or excluded with rationale.",
              checkedAt,
            }),
          );
        }

        return {
          executionStatus: "COMPLETED",
          summary: `${auth.proposedAuthors.length} proposed author(s); status: ${auth.status}; ${auth.omittedContributors.length} omitted contributor(s).`,
          findings,
          limitations: [
            "Authorship is determined by human contributors according to ICMJE/CRediT criteria, never automatically by task/commit counts.",
          ],
          metrics: {
            proposedAuthors: auth.proposedAuthors.length,
            omittedContributors: auth.omittedContributors.length,
            ready: auth.readyForInternalSubmission,
          },
        };
      },
    ),
  );

  // 8. AI_DISCLOSURE
  checkers.push(
    await runIsolatedChecker(
      "AI_DISCLOSURE",
      ["ai_disclosure"],
      "LumiGap AI Logs & Human Declaration",
      String(input.view.evidenceVersions.aiScope ?? input.snapshotChecksum),
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const hasAiOps = input.view.aiOperations.length > 0 || input.view.legacyExternalAi.length > 0;
        const aiRecord = input.view.records.AI_DECLARATION;
        const isStale = Boolean(aiRecord && aiRecord.evidenceDigest !== String(input.view.evidenceVersions.aiScope));

        if (!aiRecord && hasAiOps) {
          findings.push(
            makeFinding({
              checker: "AI_DISCLOSURE",
              criterionKey: "ai_disclosure",
              code: "AI_DECLARATION_MISSING",
              severity: "WARNING",
              title: "AI usage recorded without snapshot AI disclosure",
              description: `${input.view.aiOperations.length} platform AI operation(s) and ${input.view.legacyExternalAi.length} external AI declaration(s) exist, but no snapshot AI disclosure has been recorded yet.`,
              sourceProvider: "AI_LOGS",
              limitations: "Using AI assistance is not inherently a violation; disclosure ensures transparency per venue/institutional policy.",
              recommendedAction: "Record the snapshot AI disclosure and obtain author acknowledgements.",
              checkedAt,
            }),
          );
        } else if (isStale) {
          findings.push(
            makeFinding({
              checker: "AI_DISCLOSURE",
              criterionKey: "ai_disclosure",
              code: "AI_DECLARATION_STALE",
              severity: "WARNING",
              title: "AI disclosure is stale after new AI activity or authorship change",
              description: "New AI operations or author list changes occurred after the latest AI disclosure.",
              sourceProvider: "AI_LOGS",
              recommendedAction: "Update the AI disclosure for this snapshot.",
              checkedAt,
            }),
          );
        }

        return {
          executionStatus: isStale ? "STALE" : "COMPLETED",
          summary: `${input.view.aiOperations.length} platform AI run(s), ${input.view.legacyExternalAi.length} external declaration(s), disclosure: ${aiRecord ? `v${aiRecord.version}` : "none"}.`,
          findings,
          limitations: [
            "LumiGap AI logs record in-platform assistance only and cannot detect external AI usage. No AI-text percentage score is computed.",
          ],
          metrics: {
            platformAiRuns: input.view.aiOperations.length,
            externalDeclarations: input.view.legacyExternalAi.length,
            hasDeclaration: Boolean(aiRecord),
          },
        };
      },
    ),
  );

  // 9. ETHICS_CONFIDENTIALITY
  checkers.push(
    await runIsolatedChecker(
      "ETHICS_CONFIDENTIALITY",
      ["ethics", "confidentiality", "conflicts"],
      "Ethics & Rights Declarations",
      String(input.view.evidenceVersions.rightsScope ?? input.snapshotChecksum),
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const ethics = input.view.records.ETHICS_DECLARATION?.content as IntegrityEthicsDeclarationInput | undefined;
        const rights = input.view.records.RIGHTS_DECLARATION?.content as
          | { prohibitsInternalSubmission?: boolean; unresolvedQuestions?: string }
          | undefined;

        if (!ethics) {
          findings.push(
            makeFinding({
              checker: "ETHICS_CONFIDENTIALITY",
              criterionKey: "ethics",
              code: "ETHICS_DECLARATION_MISSING",
              severity: "INFO",
              title: "Research ethics applicability not yet recorded for this snapshot",
              description: "Record whether this research involves human subjects, animals, or sensitive data, or mark Ethics as Not Applicable / Exempt.",
              sourceProvider: "ETHICS_DECLARATION",
              recommendedAction: "Complete the Ethics & Sensitive Data declaration in Manuscript Integrity.",
              checkedAt,
            }),
          );
        } else if (
          (ethics.involvesHumanSubjects || ethics.involvesAnimals || ethics.involvesSensitiveData) &&
          ethics.status === "PENDING"
        ) {
          findings.push(
            makeFinding({
              checker: "ETHICS_CONFIDENTIALITY",
              criterionKey: "ethics",
              code: "ETHICS_APPROVAL_PENDING",
              severity: "WARNING",
              title: "Ethics approval marked as pending",
              description: "Human subjects, animals, or sensitive data were declared, and ethics approval is still pending.",
              sourceProvider: "ETHICS_DECLARATION",
              limitations: "User-uploaded or declared ethics references are not automatically verified against institutional boards.",
              recommendedAction: "Attach IRB/ethics committee approval reference once obtained, or explain scope to reviewer.",
              checkedAt,
            }),
          );
        }

        if (rights?.prohibitsInternalSubmission) {
          findings.push(
            makeFinding({
              checker: "ETHICS_CONFIDENTIALITY",
              criterionKey: "confidentiality",
              code: "RIGHTS_PROHIBIT_SUBMISSION",
              severity: "BLOCKER",
              title: "Rights declaration prohibits internal submission",
              description: "The recorded rights/confidentiality declaration explicitly prohibits internal submission.",
              sourceProvider: "RIGHTS_DECLARATION",
              recommendedAction: "Resolve third-party rights or confidentiality restrictions before official submission.",
              checkedAt,
            }),
          );
        }

        return {
          executionStatus: "COMPLETED",
          summary: `Ethics declaration: ${ethics ? ethics.status : "not recorded"}; Rights restriction blocker: ${rights?.prohibitsInternalSubmission ? "yes" : "no"}.`,
          findings,
          limitations: [
            "Ethics and rights records are human declarations, not legal or institutional IRB verifications.",
          ],
        };
      },
    ),
  );

  // 10. EXTERNAL_SIMILARITY
  checkers.push(
    await runIsolatedChecker(
      "EXTERNAL_SIMILARITY",
      ["borrowing"],
      "External Similarity Report (Turnitin / iThenticate)",
      input.snapshotChecksum,
      checkedAt,
      async () => {
        const findings: IntegrityToolFinding[] = [];
        const sim = input.view.records.SIMILARITY_REPORT?.content as IntegritySimilarityReportInput | undefined;
        if (!sim) {
          return {
            executionStatus: "NOT_RUN",
            summary: "No external similarity report (Turnitin/iThenticate) imported for this snapshot.",
            findings: [],
            limitations: [
              "LumiGap does not run full-Internet plagiarism detection. Import an external Turnitin/iThenticate report if required by your institution.",
            ],
          };
        }

        const versionMatches = sim.snapshotVersionChecked === input.snapshotVersion;
        if (!versionMatches) {
          findings.push(
            makeFinding({
              checker: "EXTERNAL_SIMILARITY",
              criterionKey: "borrowing",
              code: "SIMILARITY_REPORT_VERSION_MISMATCH",
              severity: "WARNING",
              title: `Similarity report is from snapshot v${sim.snapshotVersionChecked}, not current v${input.snapshotVersion}`,
              description: `The imported ${sim.toolName} report (${sim.similarityPercent}%) was run on manuscript snapshot v${sim.snapshotVersionChecked} and cannot be treated as current for v${input.snapshotVersion}.`,
              sourceProvider: sim.toolName,
              evidenceRef: sim.reportId ?? sim.attachmentReference,
              recommendedAction: "Upload a similarity report run on the current manuscript snapshot.",
              checkedAt,
            }),
          );
        }

        if (sim.provenance === "USER_DECLARED" || sim.provenance === "DOCUMENT_ATTACHED") {
          findings.push(
            makeFinding({
              checker: "EXTERNAL_SIMILARITY",
              criterionKey: "borrowing",
              code: "SIMILARITY_REPORT_UNVERIFIED_PROVENANCE",
              severity: "INFO",
              title: `${sim.toolName} report (${sim.similarityPercent}%) is ${sim.provenance === "USER_DECLARED" ? "user-declared" : "document-attached"} — pending human verification`,
              description: `Similarity percentage (${sim.similarityPercent}%) is not a plagiarism percentage and has not yet been independently verified by a reviewer or provider API.`,
              sourceProvider: sim.toolName,
              evidenceRef: sim.reportId ?? sim.attachmentReference,
              limitations: "Similarity scores depend on exclusion settings (bibliography, quotes) and require human inspection of matched passages.",
              recommendedAction: "Inspect the attached PDF/report and verify matched sections and exclusions.",
              checkedAt,
            }),
          );
        }

        return {
          executionStatus: versionMatches ? "COMPLETED" : "STALE",
          summary: `${sim.toolName}: ${sim.similarityPercent}% (${sim.provenance}, snapshot v${sim.snapshotVersionChecked}${versionMatches ? "" : ` ≠ v${input.snapshotVersion}`}).`,
          findings,
          limitations: [
            "Similarity percentage is never equivalent to plagiarism percentage and never triggers automatic sanctions.",
          ],
          metrics: {
            similarityPercent: sim.similarityPercent,
            versionMatches,
            provenance: sim.provenance,
          },
        };
      },
    ),
  );

  const allFindings = checkers.flatMap(c => c.findings);
  const completedChecks = checkers.filter(c => c.executionStatus === "COMPLETED").length;
  const partialChecks = checkers.filter(c => c.executionStatus === "PARTIAL").length;
  const unavailableChecks = checkers.filter(c => c.executionStatus === "UNAVAILABLE").length;
  const failedChecks = checkers.filter(c => c.executionStatus === "FAILED").length;
  const overallStatus: IntegrityExecutionStatus =
    failedChecks > 0 || partialChecks > 0 || unavailableChecks > 0
      ? completedChecks > 0
        ? "PARTIAL"
        : failedChecks > 0
          ? "FAILED"
          : "UNAVAILABLE"
      : checkers.some(c => c.executionStatus === "STALE")
        ? "STALE"
        : "COMPLETED";

  const run: IntegrityToolCheckRun = {
    algorithm: RULE_VERSION,
    projectId: input.projectId,
    manuscriptId: input.manuscriptId,
    snapshotId: input.snapshotId,
    snapshotVersion: input.snapshotVersion,
    snapshotChecksum: input.snapshotChecksum,
    checkedAt,
    executionStatus: overallStatus,
    coverage: {
      completedChecks,
      partialChecks,
      unavailableChecks,
      failedChecks,
      totalChecks: checkers.length,
      blockerFindings: allFindings.filter(f => f.severity === "BLOCKER").length,
      warningFindings: allFindings.filter(f => f.severity === "WARNING").length,
      infoFindings: allFindings.filter(f => f.severity === "INFO").length,
    },
    checkers,
    findings: allFindings,
    limitations: [
      "Tool-assisted checks organize verifiable evidence for human review; they do not certify absence of plagiarism, fabrication, or undisclosed AI use.",
      "No numerical integrity score (0–100) or automated misconduct verdict is produced.",
    ],
  };

  return { run, citationAudit: enrichedAudit };
}
