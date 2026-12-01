import { createHash } from "node:crypto";
import { manuscriptReviewSections, type ManuscriptManifest, type MentorArtifactPreviewInput, type MentorReviewScope, type MentorReviewScopeView } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { extractMentorPdfPages } from "./mentor-pdf-excerpt.js";

export const artifactDigest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
/** Strip internal snapshot/compilation identifiers from all reviewer-facing representations. */
export function mentorReviewScopeView(value: unknown): MentorReviewScopeView {
  const data = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const mode = data.mode === "EXCERPT" || data.mode === "FOCUSED" ? data.mode : "FULL";
  return { mode, ...(mode === "EXCERPT" && Array.isArray(data.pages) ? { pages: data.pages.filter((page): page is number => Number.isInteger(page) && Number(page) > 0) } : {}),
    ...(mode === "FOCUSED" ? { sections: Array.isArray(data.sections) ? data.sections as MentorReviewScope["sections"] : [], locator: typeof data.locator === "string" ? data.locator : undefined } : {}),
    ...(typeof data.sourceVersion === "number" ? { sourceVersion: data.sourceVersion } : {}),
    ...(typeof data.originalPageCount === "number" ? { originalPageCount: data.originalPageCount } : {}),
    ...(typeof data.checksum === "string" ? { checksum: data.checksum } : {}) };
}
export async function prepareMentorArtifact(db: Prisma.TransactionClient, projectId: string, input: MentorArtifactPreviewInput, renderExcerpt = true) {
  const snapshot = await db.manuscriptSnapshot.findFirst({ where: { id: input.manuscriptSnapshotId, projectId } });
  if (!snapshot) throw AppError.notFound("Manuscript snapshot not found");
  const manuscript = await db.draftWorkspace.findFirst({ where: { id: snapshot.workspaceId, projectId, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
  if (!manuscript) throw AppError.notFound("Manuscript not found");
  const compilation = await db.manuscriptCompilation.findFirst({ where: { id: input.compilationId, snapshotId: snapshot.id, status: "SUCCESS" } });
  if (!compilation?.pdfData || !compilation.checksum || artifactDigest(compilation.pdfData) !== compilation.checksum) throw AppError.conflict("Compile and preview the PDF for this exact snapshot before sending.");
  const manifest = snapshot.manifest as unknown as ManuscriptManifest;
  const raw = input.reviewScope ?? { mode: "FULL" }, scope: MentorReviewScope = { mode: raw.mode };
  if (raw.mode === "FOCUSED") {
    const available = manuscriptReviewSections(manifest);
    scope.sections = (raw.sections ?? []).map(section => {
      const original = available.find(item => item.filePath === section.filePath && item.fromLine === section.fromLine && item.toLine === section.toLine && item.title === section.title);
      if (!original) throw AppError.conflict("The selected section does not belong to this immutable snapshot.");
      return original;
    }).sort((a,b) => a.filePath.localeCompare(b.filePath) || a.fromLine-b.fromLine);
    if (new Set(scope.sections.map(section => `${section.filePath}:${section.fromLine}`)).size !== scope.sections.length) throw AppError.badRequest("Choose each section once.");
    if (raw.locator?.trim()) scope.locator = raw.locator.trim();
  }
  let bytes: Buffer = Buffer.from(compilation.pdfData), originalPageCount: number | undefined;
  if (raw.mode === "EXCERPT") {
    scope.pages = [...(raw.pages ?? [])].sort((a,b) => a-b);
    if (renderExcerpt) {
      const result = await extractMentorPdfPages(bytes, scope.pages);
      bytes = result.bytes; originalPageCount = result.originalPageCount;
    }
  }
  const checksum = artifactDigest(bytes);
  const scopeKey = raw.mode === "EXCERPT" ? artifactDigest(JSON.stringify([manuscript.id, snapshot.checksum, compilation.checksum, compilation.toolchain, scope.pages])) : undefined;
  const metadata = { ...scope, sourceVersion: snapshot.sourceVersion, originalPageCount, checksum, snapshotId: snapshot.id, compilationId: compilation.id, compilerConfiguration: compilation.toolchain };
  return { snapshot, manuscript, manifest, bytes, checksum, sourceChecksum: compilation.checksum, scope, scopeKey, metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonObject };
}
