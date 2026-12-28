import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { manuscriptReviewSections, type ManuscriptManifest, type MentorArtifactPreviewInput, type MentorReviewScope, type MentorReviewScopeView, type MentorReviewSection } from "@trend/shared-types";
import type { Prisma, SubmissionRevision } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { compileSourceFiles, configuredCompilerVersions } from "../workspaces/manuscript-compiler.js";
import { extractMentorPdfPages } from "./mentor-pdf-excerpt.js";

export const artifactDigest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function reviewDocumentView(revision: Pick<SubmissionRevision, "contentType" | "contentSnapshot" | "manuscriptSnapshotId">, mentorGuidance: boolean) {
  const pdfOnly = (mentorGuidance && revision.contentType === "LATEX") ||
    (revision.contentType === "PDF" && revision.contentSnapshot === null);
  return {
    contentType: pdfOnly ? "PDF" : revision.contentType,
    contentSnapshot: pdfOnly ? null : revision.contentSnapshot,
    manuscriptSnapshotId: pdfOnly ? undefined : revision.manuscriptSnapshotId,
  };
}

/** Strip internal snapshot/compilation identifiers from all reviewer-facing representations. */
export function mentorReviewScopeView(value: unknown): MentorReviewScopeView {
  const data = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const mode = data.mode === "EXCERPT" || data.mode === "FOCUSED" ? data.mode : "FULL";
  return { mode, ...(mode === "EXCERPT" && Array.isArray(data.pages) ? { pages: data.pages.filter((page): page is number => Number.isInteger(page) && Number(page) > 0) } : {}),
    ...(mode !== "FULL" && Array.isArray(data.sections) ? { sections: data.sections as MentorReviewScope["sections"] } : {}),
    ...(mode === "FOCUSED" && typeof data.locator === "string" ? { locator: data.locator } : {}),
    ...(typeof data.sourceVersion === "number" ? { sourceVersion: data.sourceVersion } : {}),
    ...(typeof data.originalPageCount === "number" ? { originalPageCount: data.originalPageCount } : {}),
    ...(typeof data.checksum === "string" ? { checksum: data.checksum } : {}) };
}
const proofSignature = (actorId: string, scopeKey: string, checksum: string, expiresAt: number) =>
  createHmac("sha256", env.INTERNAL_SERVICE_KEY).update("lumigap:mentor-section-preview:v1:").update(JSON.stringify([actorId, scopeKey, checksum, expiresAt])).digest();

// TeX output can contain build-specific metadata. Verify the exact preview bytes on
// send so retries and the recipient use the same file the author reviewed.
export function signSectionPreview(actorId: string, scopeKey: string, checksum: string) {
  const expiresAt = Date.now() + 60 * 60 * 1000;
  return `${expiresAt}.${proofSignature(actorId, scopeKey, checksum, expiresAt).toString("hex")}`;
}

export function verifySectionPreview(proof: string | undefined, actorId: string, scopeKey: string, checksum: string) {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(proof ?? "");
  if (!match) throw AppError.conflict("Preview the selected sections before sending.");
  const expiresAt = Number(match[1]);
  if (expiresAt <= Date.now() || !timingSafeEqual(proofSignature(actorId, scopeKey, checksum, expiresAt), Buffer.from(match[2]!, "hex"))) {
    throw AppError.conflict("The excerpt preview expired or changed. Preview the selected sections again.");
  }
}

function excerptSource(manifest: ManuscriptManifest, sections: MentorReviewSection[]) {
  const source = new Map(manifest.files.filter(file => file.kind === "TEXT").map(file => [file.path, file.text?.split("\n") ?? []]));
  const blocks: string[] = [];
  let lastFile = "", lastLine = 0;
  for (const section of sections) {
    const offset = section.filePath === lastFile ? lastLine : 0;
    if (section.toLine <= offset) continue;
    const lines = source.get(section.filePath)!.slice(Math.max(section.fromLine - 1, offset), section.toLine);
    blocks.push(lines.filter(line => !/^\s*\\end\s*\{document\}\s*(?:%.*)?$/.test(line)).join("\n"));
    lastFile = section.filePath;
    lastLine = section.toLine;
  }
  return blocks.join("\n\n");
}

async function compileSectionExcerpt(
  db: Prisma.TransactionClient, snapshotId: string, manifest: ManuscriptManifest, sections: MentorReviewSection[],
  compilerEngine: string | null, compilerRelease: string | null,
) {
  const body = excerptSource(manifest, sections);
  const graphicPaths = new Set(Array.from(body.matchAll(/\\includegraphics\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}\r\n]+)\}/g), match => match[1]!.replace(/^\.\//, "")));
  // Only include individually referenced raster figures. The compiler receives no application
  // preamble, other source files, bibliographies, or full-manuscript PDF.
  const figures = manifest.files.filter(file => file.kind === "ASSET" && /\.(png|jpe?g)$/i.test(file.path)
    && (graphicPaths.has(file.path) || graphicPaths.has(file.path.replace(/\.[^.]+$/, ""))));
  const assets = figures.length ? await db.manuscriptSnapshotAsset.findMany({
    where: { snapshotId, fileId: { in: figures.map(file => file.id) } },
  }) : [];
  const files = figures.map(figure => {
    const asset = assets.find(item => item.fileId === figure.id);
    if (!asset) throw AppError.conflict("A selected section's figure is unavailable.");
    return { path: figure.path, data: Buffer.from(asset.data).toString("base64") };
  });
  const versions = configuredCompilerVersions();
  const version = versions.find(item => item === compilerRelease) ?? versions[0] ?? "2022";
  const engine = compilerEngine === "xelatex" || compilerEngine === "lualatex" ? compilerEngine : "pdflatex";
  const source = [
    "\\documentclass[11pt]{article}",
    "\\usepackage{amsmath,amssymb,graphicx,booktabs,tabularx,longtable,multirow,float,xcolor,url,hyperref,enumitem,listings}",
    "\\let\\chapter\\section",
    "\\begin{document}", body, "\\end{document}", "",
  ].join("\n");
  const mainFile = "lumigap-section-excerpt.tex";
  let compiled: Awaited<ReturnType<typeof compileSourceFiles>>;
  try {
    compiled = await compileSourceFiles({ engine, mainFile, files: [{ path: mainFile, data: Buffer.from(source).toString("base64") }, ...files] }, version);
  } catch {
    throw AppError.serviceUnavailable("The section PDF compiler is unavailable. Please try again.");
  }
  if (!compiled.pdf) throw AppError.badRequest("The selected sections could not compile on their own. Check references to custom commands or assets.");
  return compiled.pdf;
}

export async function prepareMentorArtifact(db: Prisma.TransactionClient, projectId: string, input: MentorArtifactPreviewInput, options: { render?: boolean; sectionPdf?: Buffer } = {}) {
  const snapshot = await db.manuscriptSnapshot.findFirst({ where: { id: input.manuscriptSnapshotId, projectId } });
  if (!snapshot) throw AppError.notFound("Manuscript snapshot not found");
  const manuscript = await db.draftWorkspace.findFirst({ where: { id: snapshot.workspaceId, projectId, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
  if (!manuscript) throw AppError.notFound("Manuscript not found");
  const manifest = snapshot.manifest as unknown as ManuscriptManifest;
  const raw = input.reviewScope ?? { mode: "FULL" }, scope: MentorReviewScope = { mode: raw.mode };
  const sectionExcerpt = raw.mode === "EXCERPT" && Boolean(raw.sections?.length);
  if (raw.mode === "FOCUSED" || sectionExcerpt) {
    const available = manuscriptReviewSections(manifest);
    scope.sections = (raw.sections ?? []).map(section => {
      const original = available.find(item => item.filePath === section.filePath && item.fromLine === section.fromLine && item.toLine === section.toLine && item.title === section.title);
      if (!original) throw AppError.conflict("The selected section does not belong to this immutable snapshot.");
      return original;
    }).sort((a,b) => a.filePath.localeCompare(b.filePath) || a.fromLine-b.fromLine);
    if (new Set(scope.sections.map(section => `${section.filePath}:${section.fromLine}`)).size !== scope.sections.length) throw AppError.badRequest("Choose each section once.");
    if (raw.locator?.trim()) scope.locator = raw.locator.trim();
  }
  if (sectionExcerpt && scope.sections?.length) {
    const bytes = options.sectionPdf
      ?? await compileSectionExcerpt(db, snapshot.id, manifest, scope.sections, manuscript.compilerEngine, manuscript.compilerRelease);
    const checksum = artifactDigest(bytes);
    const scopeKey = artifactDigest(JSON.stringify(["sections", projectId, manuscript.id, snapshot.id, snapshot.checksum, scope.sections]));
    const metadata = { ...scope, sourceVersion: snapshot.sourceVersion, checksum };
    return { snapshot, manuscript, manifest, bytes, checksum, sourceChecksum: null, sectionExcerpt, scope, scopeKey, metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonObject };
  }
  if (!input.compilationId) throw AppError.conflict("Compile and preview the PDF for this exact snapshot before sending.");
  const compilation = await db.manuscriptCompilation.findFirst({ where: { id: input.compilationId, snapshotId: snapshot.id, status: "SUCCESS" } });
  if (!compilation?.pdfData || !compilation.checksum || artifactDigest(compilation.pdfData) !== compilation.checksum) throw AppError.conflict("Compile and preview the PDF for this exact snapshot before sending.");
  let bytes: Buffer = Buffer.from(compilation.pdfData), originalPageCount: number | undefined;
  if (raw.mode === "EXCERPT") {
    scope.pages = [...(raw.pages ?? [])].sort((a,b) => a-b);
    if (options.render !== false) {
      const result = await extractMentorPdfPages(bytes, scope.pages);
      bytes = result.bytes; originalPageCount = result.originalPageCount;
    }
  }
  const checksum = artifactDigest(bytes);
  const scopeKey = raw.mode === "EXCERPT" ? artifactDigest(JSON.stringify([manuscript.id, snapshot.checksum, compilation.checksum, compilation.toolchain, scope.pages])) : undefined;
  const metadata = { ...scope, sourceVersion: snapshot.sourceVersion, originalPageCount, checksum, snapshotId: snapshot.id, compilationId: compilation.id, compilerConfiguration: compilation.toolchain };
  return { snapshot, manuscript, manifest, bytes, checksum, sourceChecksum: compilation.checksum, sectionExcerpt, scope, scopeKey, metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonObject };
}
