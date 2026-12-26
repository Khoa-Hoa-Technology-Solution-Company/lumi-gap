import { z } from "zod";
import type { ManuscriptAiAdoptedEvidence, ManuscriptAiInput, ManuscriptAiResult, ManuscriptAiRun, ManuscriptReference, ManuscriptCompilation } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { logger } from "../../infrastructure/logger.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { aiJobsQueue } from "../../infrastructure/queue.js";
import { cachedGenerateJSON } from "../llm/llm.run.js";
import { withProjectAi } from "../user-ai/user-ai.runtime.js";
import { withWorkspace, type WorkspaceContext } from "../projects/workspace-access.js";
import { evidenceEligibility } from "../projects/evidence-eligibility.js";
import { evidenceScope } from "../projects/evidence-presentation.js";
import { discoveryEvidenceIsCurrent } from "../projects/project-evidence.service.js";
import { markAiRunStarted, completeAiRun, failAiRun } from "../ai-jobs/ai-run.service.js";
import { manuscriptService } from "./manuscript.service.js";
import { sourceText } from "./manuscript-source.js";
import { manuscriptAiSchema } from "./dto/manuscript-ai.schema.js";
import { continuationQuestion, continuationText, expansionQuestion, manuscriptAiOperations, manuscriptAiSystem, validateManuscriptProposal } from "./manuscript-ai-policy.js";

export const MANUSCRIPT_AI_JOB = "manuscript_writing";
const outputSchema = z.object({
  text: z.string().max(16000), explanation: z.string().trim().min(1).max(3000),
  needsContext: z.boolean().optional(),
  citations: z.array(z.object({
    paperId: z.string().uuid(), reason: z.string().max(700),
    supportQuote: z.preprocess(value => value === null || (typeof value === "string" && !value.trim()) ? undefined : value, z.string().trim().min(20).max(1000).optional()),
  }).strict()).max(8),
}).strict();

// Native structured output helps prevent malformed LaTeX JSON. All responses still pass the full local policy.
const responseJsonSchema = {
  type: "object",
  required: ["text", "explanation", "citations", "needsContext"],
  properties: {
    text: { type: "string" }, explanation: { type: "string" }, needsContext: { type: "boolean" },
    citations: {
      type: "array",
      items: {
        type: "object", required: ["paperId", "reason"],
        properties: { paperId: { type: "string" }, reason: { type: "string" }, supportQuote: { type: "string" } },
      },
    },
  },
};

function writingFailure(error: unknown) {
  if (error instanceof AppError && error.statusCode === 409 && error.message.startsWith("Source changed")) {
    return { code: "SOURCE_CHANGED", message: "Source changed during AI processing." };
  }
  if (error instanceof AppError && error.statusCode === 409) {
    return { code: "CONTEXT_CHANGED", message: "The research context changed. Check your selected sources and try again." };
  }
  if (error instanceof AppError && error.statusCode === 400) {
    return { code: "UNSAFE_PROPOSAL", message: "The suggestion could not preserve the LaTeX or evidence. Your source is unchanged. Select the paragraph itself or add more context." };
  }
  if (error instanceof z.ZodError || (error instanceof Error && ["LlmContentError", "LlmTruncationError"].includes(error.name))) {
    return { code: "INVALID_OUTPUT", message: "The AI response was incomplete or unreadable. Your source is unchanged. Try again." };
  }
  const status = error instanceof AppError ? error.statusCode : (error as { status?: number } | null)?.status;
  if (status === 429) return { code: "RATE_LIMIT", message: "Too many AI requests. Please wait a moment and try again." };
  if (status === 503 || status === 502 || status === 504) {
    return { code: "UNAVAILABLE", message: "AI is temporarily unavailable. Please try again later." };
  }
  if (error instanceof AppError && [401, 403, 404].includes(error.statusCode)) {
    return { code: "ACCESS_CHANGED", message: "Check your manuscript access and the project's AI policy." };
  }
  return { code: "FAILED", message: "Writing assistance failed or access changed. Your source is unchanged; please try again." };
}

type Source = Omit<ManuscriptReference, "evidenceStatus"> & { abstract: string; excerpts?: Array<{ quotation: string; locator: string }>; evidenceStatus: "PROJECT_SOURCE" | "REVIEWED_EVIDENCE" };

// The compiler runs multiple passes. Earlier undefined citations can be resolved by the final pass.
export function compiledManuscriptRepair(compilation: Pick<ManuscriptCompilation, "id" | "status" | "sourceVersion" | "diagnostics"> | null, version: number, instruction = ""): ManuscriptAiResult | null {
  // A successful PDF build cannot answer a specific request about the source.
  if (instruction.trim()) return null;
  if (!compilation || compilation.status !== "SUCCESS" || compilation.sourceVersion !== version) return null;
  const passes = [...compilation.diagnostics.matchAll(/^This is (?:pdfTeX|XeTeX|Lua(?:HB)?TeX)\b/gm)];
  const finalLog = compilation.diagnostics.slice(passes.at(-1)?.index ?? 0);
  const warnings = [...new Set(finalLog.split(/\r?\n/).filter(line => /\bWarning:|(?:pdfTeX|XeTeX) warning|(?:Over|Under)full \\[hv]box/.test(line)).map(line => line.trim().slice(0, 500)))].slice(0, 12);
  return { text: "", explanation: warnings.length
    ? "Compiler đã tạo PDF thành công cho phiên bản mã nguồn này. Nhật ký cuối còn cảnh báo, không phải lỗi chặn biên dịch. Chưa có bản sửa mã nguồn được đề xuất."
    : "Compiler đã tạo PDF thành công cho phiên bản mã nguồn này; không ghi nhận cảnh báo trong lượt biên dịch cuối. Không cần áp dụng bản sửa.",
    citations: [], warnings, repair: { outcome: warnings.length ? "WARNINGS" : "COMPILED", sourceVersion: version, compilationId: compilation.id } };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mainFileIncludesSubfile(mainSource: string, subfilePath: string): boolean {
  const withoutExt = subfilePath.replace(/\.tex$/i, "");
  const escaped = [subfilePath, withoutExt].filter(Boolean).map(escapeRegExp).join("|");
  const beginDocIdx = mainSource.indexOf("\\begin{document}");
  const body = beginDocIdx >= 0 ? mainSource.slice(beginDocIdx) : mainSource;
  const pattern = new RegExp(`\\\\(?:include|input)\\s*\\{\\s*(?:\\.\\/)?(?:${escaped})\\s*\\}`, "i");
  return pattern.test(body);
}

/**
 * Deterministic safeguard for a common PDF-import / multi-file LaTeX trap:
 * `main.tex` calls `\include{original-layout.tex}` (or another standalone wrapper using `\includepdf`
 * when `main.tex` does not load `pdfpages`), causing `Can be used only in preamble` in the sub-file.
 * Editing the sub-file cannot fix this because `\include` belongs in `main.tex` (and repair policy forbids
 * adding `\usepackage{pdfpages}`). Return an actionable NO_CHANGE explanation immediately instead of letting
 * the LLM loop and strip the sub-file piecemeal.
 */
export function includedStandaloneSubfileRepair(params: {
  targetPath: string;
  targetSource: string;
  originalSelection: string;
  mainPath?: string;
  mainSource?: string;
  compilation: Pick<ManuscriptCompilation, "id" | "status" | "sourceVersion" | "diagnostics"> | null;
  version: number;
  instruction?: string;
}): ManuscriptAiResult | null {
  const { targetPath, targetSource, originalSelection, mainPath, mainSource, compilation, version, instruction = "" } = params;
  if (instruction.trim() || !mainPath || !mainSource || targetPath === mainPath) return null;
  if (!compilation || compilation.sourceVersion !== version || compilation.status === "SUCCESS") return null;
  if (!/Can be used only in preamble/i.test(compilation.diagnostics)) return null;
  if (!mainFileIncludesSubfile(mainSource, targetPath)) return null;

  const isOriginalLayout = /(?:^|\/)original-layout\.tex$/i.test(targetPath);
  const usesIncludePdfWithoutPkg =
    /\\includepdf\b/.test(targetSource) && !/\\usepackage(?:\[[^\]]*\])?\{[^}]*\bpdfpages\b[^}]*\}/.test(mainSource);
  if (!isOriginalLayout && !usesIncludePdfWithoutPkg) return null;

  return {
    text: originalSelection,
    explanation: `Tệp "${targetPath}" là một tài liệu LaTeX độc lập (nhúng trực tiếp PDF gốc bằng gói pdfpages), không phải tệp con để chèn vào giữa "${mainPath}". Khi "${mainPath}" gọi \\include{${targetPath}} hoặc \\input{${targetPath}} bên trong \\begin{document}, LaTeX sẽ báo lỗi "Can be used only in preamble" (và nếu xóa phần mở đầu thì lệnh \\includepdf cũng sẽ lỗi vì "${mainPath}" không nạp \\usepackage{pdfpages}). Cách sửa đúng: mở tệp "${mainPath}", xóa dòng \\include{${targetPath}} (hoặc \\input{${targetPath}}) rồi biên dịch lại.`,
    citations: [],
    warnings: [],
    repair: { outcome: "NO_CHANGE", sourceVersion: version, compilationId: compilation.id },
  };
}

// Only server-resolved project references may become citations. The model never supplies BibTeX or keys.
export function validateManuscriptAiOutput(raw: unknown, sources: Source[], allowedKeys: string[], action: ManuscriptAiInput["action"], original = "", scope?: Parameters<typeof validateManuscriptProposal>[3]): ManuscriptAiResult {
  const output = outputSchema.parse(raw);
  if (output.needsContext) {
    if (output.text.trim() || output.citations.length || ["explain", "citations"].includes(action)) throw AppError.badRequest("A clarification cannot contain source edits or citations");
    return { text: "", explanation: output.explanation, citations: [], needsContext: true, warnings: ["More research context is needed before proposing an edit."] };
  }
  if (action === "citations" && output.text !== "") throw AppError.badRequest("Citation searches cannot return insertable prose");
  if (action === "explain" && !output.text.trim()) throw AppError.badRequest("AI returned an empty explanation");
  if (action === "continue" && scope) output.text = continuationText(scope.fullSource, scope.to, output.text);
  const proposalWarnings = validateManuscriptProposal(action, original, output.text, scope);
  // Validate complete tokens: a cursor or selection can split a command, key or DOI.
  const editScope = !["explain", "citations"].includes(action) ? scope : undefined;
  const editFrom = editScope ? action === "continue" ? editScope.to : editScope.from : 0;
  const originalSource = editScope?.fullSource ?? original;
  const proposedSource = editScope ? originalSource.slice(0, editFrom) + output.text + originalSource.slice(editScope.to) : output.text;
  const overlapsEdit = (from: number, length: number) => !editScope || (from < editFrom + output.text.length && from + length > editFrom);
  const existingKeys = [...originalSource.matchAll(/\\[A-Za-z]*cite[A-Za-z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/gi)].flatMap(match => match[1]!.split(",").map(key => key.trim()));
  const keys = new Set([...allowedKeys, ...existingKeys]);
  const citedKeys = new Set<string>();
  const citationCommands = new Set(["cite", "citep", "citet", "citeauthor", "citeyear", "citeyearpar", "citealp", "citealt", "citetitle", "citeurl", "parencite", "textcite", "autocite", "footcite", "nocite", "supercite"]);
  for (const match of action === "explain" ? [] : proposedSource.matchAll(/\\([A-Za-z]*cite[A-Za-z]*)\*?/gi)) {
    const arguments_ = proposedSource.slice(match.index! + match[0].length).match(/^\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/);
    if (!overlapsEdit(match.index!, match[0].length + (arguments_?.[0].length ?? 0))) continue;
    if (!citationCommands.has(match[1]!.toLowerCase()) || !arguments_) throw AppError.badRequest("AI returned an unsupported citation command");
    for (const key of arguments_[1]!.split(",").map(key => key.trim())) {
      if (!keys.has(key)) throw AppError.badRequest("AI returned an unknown citation key. Try again.");
      citedKeys.add(key);
    }
  }
  if (action !== "explain") {
    const records = (text: string): string[] => text.match(/@[a-z]+\s*\{/gi) ?? [];
    const retainedRecords = records(originalSource);
    for (const record of records(proposedSource)) {
      const index = retainedRecords.indexOf(record);
      if (index < 0) throw AppError.badRequest("AI cannot create bibliography records");
      retainedRecords.splice(index, 1);
    }
    const bibliography = (text: string) => text.match(/\\(?:bibitem|bibliography|bibliographystyle|addbibresource)\b(?:\s*\[[^\]]*\])?\s*\{[^}]*\}|\\begin\s*\{thebibliography\}/g) ?? [];
    const retained = bibliography(originalSource).map(command => command.replace(/\s+/g, ""));
    for (const command of bibliography(proposedSource)) {
      const index = retained.indexOf(command.replace(/\s+/g, ""));
      if (index < 0) throw AppError.badRequest("AI cannot create bibliography records");
      retained.splice(index, 1);
    }
    if (retained.length && !["continue", "citations"].includes(action)) throw AppError.badRequest("AI removed bibliography commands");
  }
  const originalDois = new Set(originalSource.match(/10\.\d{4,9}\/[^\s{}<>]+/gi) ?? []);
  for (const doi of action === "explain" ? [] : proposedSource.match(/10\.\d{4,9}\/[^\s{}<>]+/gi) ?? []) {
    if (!sources.some(source => source.doi === doi) && !originalDois.has(doi)) throw AppError.badRequest("AI returned an unrecognized DOI");
  }
  const citations = [...new Map(output.citations.map(c => {
    const source = sources.find(s => s.id === c.paperId);
    if (!source) throw AppError.badRequest("AI returned a source outside this project");
    const normalize = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim();
    const quote = c.supportQuote;
    const excerpt = quote ? source.excerpts?.find(item => normalize(item.quotation).includes(normalize(quote))) : undefined;
    const inAbstract = quote && normalize(source.abstract).includes(normalize(quote));
    if ((action === "citations" && !quote) || (quote && !excerpt && !inAbstract)) throw AppError.badRequest("Citation suggestions require a traceable source quotation");
    const { abstract: _abstract, excerpts: _excerpts, ...reference } = source;
    const support = quote ? { quote, locator: excerpt?.locator ?? "Abstract", kind: excerpt ? "REVIEWED_EXCERPT" as const : "ABSTRACT" as const } : undefined;
    return [source.id, { ...reference, reason: c.reason, ...(support ? { support } : {}) }] as const;
  })).values()];
  for (const source of sources) {
    if (citedKeys.has(source.citationKey) && !citations.some(c => c.id === source.id)) {
      const { abstract: _abstract, excerpts: _excerpts, ...reference } = source;
      citations.push({ ...reference, reason: "Cited in the proposed passage; verify support before accepting." });
    }
  }
  return { text: action === "citations" ? "" : output.text, explanation: output.explanation, citations,
    warnings: [action === "repair" ? "The proposed fix has not been compiled. Review it and compile again after applying." : "AI suggestions require human review. Project sources do not establish that a claim is supported.", ...proposalWarnings] };
}

async function access(project: string, actor: string, id: string) {
  return withWorkspace(project, actor, { write: true }, async context => {
    const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: context.project.id, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
    if (!draft) throw AppError.notFound("Writable manuscript not found");
    if (context.project.aiDataPolicy === "DISABLED") throw AppError.forbidden("External AI processing is disabled by this project's security policy");
    return { project: context.project.id, actor: context.actorId };
  });
}

async function validateSelectedEvidenceInScope(
  scope: WorkspaceContext,
  selected: NonNullable<ManuscriptAiInput["selectedEvidence"]>,
) {
  if (!selected.length) return [];
  const uniqueIds = [...new Set(selected.map(s => s.evidenceId))];
  const rows = await scope.tx.projectEvidenceItem.findMany({
    where: { projectId: scope.project.id, id: { in: uniqueIds } },
  });
  if (rows.length !== uniqueIds.length) {
    throw AppError.notFound("Selected evidence was not found in this project");
  }
  const byId = new Map(rows.map(r => [r.id, r]));
  const eligMap = await evidenceEligibility(scope.tx, scope.project.id, [...new Set(rows.map(r => r.paperId))]);
  const validated = [];
  for (const req of selected) {
    const row = byId.get(req.evidenceId);
    if (!row) throw AppError.notFound("Selected evidence was not found in this project");
    if (row.version !== req.expectedVersion) {
      throw AppError.conflict("Selected evidence changed; refresh Research Sources and select it again");
    }
    if (row.reviewState !== "ACCEPTED") {
      throw AppError.conflict("Only human-verified evidence can be attached as verified AI context");
    }
    const elig = eligMap.get(row.paperId);
    if (!elig?.eligible) {
      throw AppError.conflict(elig?.eligibilityReason || "Selected evidence belongs to a source that is no longer eligible");
    }
    if (!await discoveryEvidenceIsCurrent(scope, row)) {
      throw AppError.conflict("The source underlying selected evidence has changed and needs re-verification");
    }
    validated.push(row);
  }
  return validated;
}

function present(row: { id: string; status: string; prompt: string | null; resultSummary: string | null; errorMessage: string | null }): ManuscriptAiRun {
  return { id: row.id, status: row.status as ManuscriptAiRun["status"], input: manuscriptAiSchema.parse(JSON.parse(row.prompt!)),
    result: row.resultSummary ? JSON.parse(row.resultSummary) as ManuscriptAiResult : null, error: row.errorMessage };
}
async function scoped(project: string, actor: string, id: string, runId: string) {
  const scope = await access(project, actor, id);
  const row = await getPrisma().aiRun.findFirst({ where: { id: runId, ownerId: scope.actor, projectId: scope.project, workspaceId: id, jobType: MANUSCRIPT_AI_JOB } });
  if (!row) throw AppError.notFound("Writing suggestion not found");
  return row;
}
export const manuscriptAiService = {
  async create(project: string, actor: string, id: string, raw: ManuscriptAiInput): Promise<ManuscriptAiRun> {
    let input = manuscriptAiSchema.parse(raw); const scope = await access(project, actor, id);
    if (input.selectedEvidence?.length) {
      const deduped = [...new Map(input.selectedEvidence.map(item => [item.evidenceId, item])).values()];
      input = { ...input, selectedEvidence: deduped };
      await withWorkspace(project, actor, {}, async ws => {
        await validateSelectedEvidenceInScope(ws, deduped);
      });
    }
    const file = await manuscriptService.fileContent(project, actor, id, input.fileId);
    const text = file.state ? sourceText(Buffer.from(file.state, "base64")) : "";
    if (file.kind !== "TEXT" || input.to > text.length || text.slice(input.from, input.to) !== input.original) throw AppError.conflict("Wait for source synchronization and select the text again");
    if (input.sourceSequence !== undefined && input.sourceSequence !== file.sequence) throw AppError.conflict("Source revision changed; select the text again");
    input = { ...input, sourceSequence: file.sequence };
    if (input.regenerateOf) {
      const previous = await scoped(project, actor, id, input.regenerateOf);
      const previousInput = manuscriptAiSchema.parse(JSON.parse(previous.prompt!));
      const sameSelected = JSON.stringify(input.selectedEvidence ?? []) === JSON.stringify(previousInput.selectedEvidence ?? []);
      if (previous.status !== "completed" || !sameSelected || input.sectionIntent !== previousInput.sectionIntent || (["fileId", "action", "from", "to", "original", "instruction", "language", "sourceSequence"] as const).some(key => input[key] !== previousInput[key])) throw AppError.conflict("Regenerate only a completed proposal for the unchanged source and operation");
    }
    if (!/\.tex$/i.test(file.path) && input.action !== "explain") throw AppError.badRequest("Choose a LaTeX file for writing assistance");
    const db = getPrisma();
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${scope.actor}::uuid FOR UPDATE`;
      if (await tx.aiRun.count({ where: { ownerId: scope.actor, jobType: MANUSCRIPT_AI_JOB, status: { in: ["queued", "running"] }, createdAt: { gt: new Date(Date.now() - 10 * 60000) } } }) >= 2) throw AppError.conflict("Wait for your current writing suggestions");
      return tx.aiRun.create({ data: { ownerId: scope.actor, projectId: scope.project, workspaceId: id, jobType: MANUSCRIPT_AI_JOB, prompt: JSON.stringify(input), maxAttempts: 1 } });
    });
    try {
      const jobId = `manuscript-ai-${row.id}`;
      await aiJobsQueue.add(MANUSCRIPT_AI_JOB, { runId: row.id }, { jobId });
      await db.aiRun.update({ where: { id: row.id }, data: { queueJobId: jobId } });
    } catch (error) {
      await db.aiRun.update({ where: { id: row.id }, data: { status: "failed", errorMessage: "AI queue unavailable. Please try again.", completedAt: new Date() } }); throw error;
    }
    return present(row);
  },
  async get(project: string, actor: string, id: string, runId: string) {
    let row = await scoped(project, actor, id, runId);
    if (["queued", "running"].includes(row.status) && Date.now() - row.createdAt.getTime() > 10 * 60000) {
      await getPrisma().aiRun.updateMany({ where: { id: row.id, status: { in: ["queued", "running"] } }, data: { status: "failed", errorMessage: "AI request timed out. Please try again.", completedAt: new Date() } });
      row = await scoped(project, actor, id, runId);
    }
    return present(row);
  },
  async cancel(project: string, actor: string, id: string, runId: string) {
    const row = await scoped(project, actor, id, runId);
    await getPrisma().aiRun.updateMany({ where: { id: row.id, status: { in: ["queued", "running"] } }, data: { status: "cancelled", cancelRequestedAt: new Date(), completedAt: new Date() } });
  },
  async process(runId: string) {
    const db = getPrisma(), row = await db.aiRun.findUnique({ where: { id: runId } });
    if (!row || row.jobType !== MANUSCRIPT_AI_JOB || row.status !== "queued" || !row.projectId || !row.workspaceId) return;
    try { await markAiRunStarted(runId); } catch (error) { if (error instanceof AppError && error.statusCode === 409) return; throw error; }
    try {
      await access(row.projectId, row.ownerId, row.workspaceId);
      const input = manuscriptAiSchema.parse(JSON.parse(row.prompt!));
      const [detail, context, latest] = await Promise.all([manuscriptService.detail(row.projectId, row.ownerId, row.workspaceId), manuscriptService.context(row.projectId, row.ownerId, row.workspaceId), manuscriptService.compilations(row.projectId, row.ownerId, row.workspaceId)]);
      const textFiles = detail.files.filter(f => f.kind === "TEXT").sort((a, b) => Number(b.id === input.fileId) - Number(a.id === input.fileId));
      const contextFileIds = new Set(textFiles.slice(0, 16).map(f => f.id));
      // Validate against complete bibliography files, even when their content is outside the prompt budget.
      const loaded = await Promise.all(textFiles.filter(f => contextFileIds.has(f.id) || f.id === detail.mainFileId || f.path.endsWith(".bib")).map(async f => {
        const content = await manuscriptService.fileContent(row.projectId!, row.ownerId, row.workspaceId!, f.id);
        const text = content.state ? sourceText(Buffer.from(content.state, "base64")) : "";
        if (f.id === input.fileId && (text.slice(input.from, input.to) !== input.original || (input.sourceSequence !== undefined && content.sequence !== input.sourceSequence))) throw AppError.conflict("Source changed before AI processing");
        const isMainContextForRepair = input.action === "repair" && f.id === detail.mainFileId && f.id !== input.fileId;
        const contextExcerpt = f.id === input.fileId
          ? text.slice(Math.max(0, input.from - 4000), input.to + 4000)
          : isMainContextForRepair && text.length > 6000
            ? `${text.slice(0, 3000)}\n% ... omitted ...\n${text.slice(-3000)}`
            : isMainContextForRepair
              ? text
              : text.slice(0, 2000);
        return { id: f.id, path: f.path, sequence: content.sequence, fullSource: f.id === input.fileId || f.id === detail.mainFileId ? text : "", keys: f.path.endsWith(".bib") ? [...text.matchAll(/@[A-Za-z]+\s*\{\s*([^,\s]+)\s*,/g)].map(m => m[1]!) : [], text: contextExcerpt };
      }));
      const target = loaded.find(file => file.id === input.fileId);
      const mainLoaded = loaded.find(file => file.id === detail.mainFileId);
      if (!target) throw AppError.conflict("The source file no longer exists");
      const proposalScope = { fullSource: target.fullSource, from: input.from, to: input.to, paths: detail.files.map(file => file.path), supportedText: input.instruction };
      const ensureSourceCurrent = async () => {
        await access(row.projectId!, row.ownerId, row.workspaceId!);
        const current = await manuscriptService.fileContent(row.projectId!, row.ownerId, row.workspaceId!, input.fileId);
        if (current.sequence !== target.sequence) throw AppError.conflict("Source changed while AI was processing");
      };
      const question = input.action === "continue" ? continuationQuestion(target.fullSource, input.to, input.instruction)
        : input.action === "expand" ? expansionQuestion(input.original) : undefined;
      if (question) {
        await ensureSourceCurrent();
        const clarification: ManuscriptAiResult = {
          text: "", explanation: question, needsContext: true, citations: [], warnings: [],
          scope: { fileId: input.fileId, path: target.path, sourceSequence: target.sequence, sourceVersion: detail.version },
        };
        await completeAiRun(runId, { resultSummary: JSON.stringify(clarification) });
        return;
      }
      if (input.action === "repair") {
        const compiled = compiledManuscriptRepair(latest.latest, detail.version, input.instruction);
        if (compiled) {
          await ensureSourceCurrent();
          compiled.scope = { fileId: input.fileId, path: target.path, sourceSequence: target.sequence, sourceVersion: detail.version };
          await completeAiRun(runId, { resultSummary: JSON.stringify(compiled) });
          return;
        }
        const standaloneSubfile = includedStandaloneSubfileRepair({
          targetPath: target.path,
          targetSource: target.fullSource,
          originalSelection: input.original,
          mainPath: mainLoaded?.path,
          mainSource: mainLoaded?.fullSource,
          compilation: latest.latest,
          version: detail.version,
          instruction: input.instruction,
        });
        if (standaloneSubfile) {
          await ensureSourceCurrent();
          standaloneSubfile.scope = { fileId: input.fileId, path: target.path, sourceSequence: target.sequence, sourceVersion: detail.version };
          await completeAiRun(runId, { resultSummary: JSON.stringify(standaloneSubfile) });
          return;
        }
      }
      const files = loaded.filter(f => contextFileIds.has(f.id)).map(({ path, text }) => ({ path, text }));
      const selectedEvidenceInput = input.selectedEvidence ?? [];
      const selectedEvidenceIds = new Set(selectedEvidenceInput.map(item => item.evidenceId));
      const skipResearchContext = ["grammar", "translate", "repair"].includes(input.action) && selectedEvidenceIds.size === 0;

      const { eligiblePaperMap, rankedVerified } = await withWorkspace(row.projectId, row.ownerId, {}, async scope => {
        if (selectedEvidenceInput.length) {
          await validateSelectedEvidenceInScope(scope, selectedEvidenceInput);
        }
        if (skipResearchContext) {
          return {
            eligiblePaperMap: new Map<string, { id: string; abstractText: string | null }>(),
            rankedVerified: [] as Array<{
              evidenceId: string; version: number; paperId: string; citationKey: string | null;
              sourceScope: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED";
              claim: string; context: string; methodology: string; population: string; results: string;
              limitations: string; quotation: string; locator: string; themes: string[];
              criteria: Array<{ label: string; value: string }>; selectedByUser: boolean; score: number;
            }>,
          };
        }
        const links = await scope.tx.projectPaper.findMany({ where: { projectId: scope.project.id, screeningStatus: "INCLUDED" }, select: { paperId: true }, take: 200 });
        const linkIds = links.map(l => l.paperId);
        const eligMap = linkIds.length ? await evidenceEligibility(scope.tx, scope.project.id, linkIds) : new Map();
        const eligibleIds = linkIds.filter(pid => eligMap.get(pid)?.eligible);
        const projectGapIds = context.gaps.map(g => g.id);
        const [activePapers, records, criteriaRows, gapLinks] = await Promise.all([
          eligibleIds.length
            ? scope.tx.paper.findMany({ where: { id: { in: eligibleIds }, dataStatus: "active" }, select: { id: true, abstractText: true } })
            : Promise.resolve([]),
          eligibleIds.length
            ? scope.tx.projectEvidenceItem.findMany({
                where: { projectId: scope.project.id, paperId: { in: eligibleIds }, reviewState: "ACCEPTED" },
                orderBy: { updatedAt: "desc" },
                take: 200,
              })
            : Promise.resolve([]),
          typeof scope.tx.projectMatrixCriterion?.findMany === "function"
            ? scope.tx.projectMatrixCriterion.findMany({ where: { projectId: scope.project.id, archivedAt: null }, select: { id: true, label: true } })
            : Promise.resolve([]),
          projectGapIds.length && typeof scope.tx.gapEvidenceRecord?.findMany === "function"
            ? scope.tx.gapEvidenceRecord.findMany({ where: { gapId: { in: projectGapIds }, evidenceItemId: { not: null } }, select: { evidenceItemId: true, gapId: true }, take: 300 })
            : Promise.resolve([]),
        ]);
        const activePaperSet = new Set(activePapers.map(p => p.id));
        const criterionLabelById = new Map(criteriaRows.map(c => [c.id, c.label]));
        const refByPaper = new Map(context.references.map(r => [r.id, r]));
        const gapLinkedEvidence = new Set(gapLinks.map(g => g.evidenceItemId).filter((v): v is string => Boolean(v)));
        const queryTokens = new Set((`${input.original} ${input.instruction}`.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 120));
        const citedInDraftKeys = new Set(
          [...target.fullSource.matchAll(/\\[A-Za-z]*cite[A-Za-z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/gi)]
            .flatMap(m => m[1]!.split(",").map(k => k.trim())),
        );

        const current = [];
        for (const evidence of records) {
          if (!activePaperSet.has(evidence.paperId)) continue;
          if (!await discoveryEvidenceIsCurrent(scope, evidence)) continue;
          const ref = refByPaper.get(evidence.paperId);
          const selectedByUser = selectedEvidenceIds.has(evidence.id);
          const snapshot = (evidence.sourceSnapshot ?? {}) as Record<string, unknown>;
          const rawCriteria = (evidence.criteriaValues && typeof evidence.criteriaValues === "object" && !Array.isArray(evidence.criteriaValues))
            ? evidence.criteriaValues as Record<string, unknown>
            : {};
          const criteria: Array<{ label: string; value: string }> = [];
          for (const [cid, val] of Object.entries(rawCriteria)) {
            const label = criterionLabelById.get(cid);
            if (label && typeof val === "string" && val.trim()) {
              criteria.push({ label, value: val.trim().slice(0, 400) });
            }
          }
          const searchable = `${ref?.title ?? ""} ${evidence.claim} ${evidence.methodology} ${evidence.population} ${evidence.results} ${evidence.limitations} ${evidence.context} ${evidence.themes.join(" ")}`.toLowerCase();
          const itemTokens = new Set(searchable.match(/[\p{L}\p{N}]{3,}/gu) ?? []);
          const overlap = [...queryTokens].filter(word => itemTokens.has(word)).length;
          const hasQuestionLink = Array.isArray(snapshot.questionIds) && snapshot.questionIds.length > 0;
          const isGapLinked = gapLinkedEvidence.has(evidence.id);
          const citedInManuscript = Boolean(ref?.citationKey && (citedInDraftKeys.has(ref.citationKey) || input.original.includes(ref.citationKey)));
          const score =
            (selectedByUser ? 1000 : 0) +
            overlap * 4 +
            (citedInManuscript ? 20 : 0) +
            (isGapLinked ? 12 : 0) +
            (hasQuestionLink ? 8 : 0);

          current.push({
            evidenceId: evidence.id,
            version: evidence.version,
            paperId: evidence.paperId,
            citationKey: ref?.citationKey ?? null,
            sourceScope: evidenceScope(snapshot),
            claim: evidence.claim.slice(0, 2000),
            context: evidence.context.slice(0, 1500),
            methodology: evidence.methodology.slice(0, 1200),
            population: evidence.population.slice(0, 800),
            results: evidence.results.slice(0, 1200),
            limitations: evidence.limitations.slice(0, 1000),
            quotation: evidence.quotation.slice(0, 2000),
            locator: evidence.locator.slice(0, 300),
            themes: evidence.themes.slice(0, 12),
            criteria: criteria.slice(0, 8),
            selectedByUser,
            score,
          });
        }

        current.sort((a, b) => b.score - a.score || a.evidenceId.localeCompare(b.evidenceId));
        return {
          eligiblePaperMap: new Map(activePapers.map(p => [p.id, p])),
          rankedVerified: current.slice(0, 24),
        };
      });

      const selectedPaperIds = new Set(rankedVerified.filter(e => e.selectedByUser).map(e => e.paperId));
      const queryWords = new Set((`${input.original} ${input.instruction}`.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 120));
      const rankedSources = context.references.filter(ref => eligiblePaperMap.has(ref.id)).map(ref => {
        const abstract = eligiblePaperMap.get(ref.id)?.abstractText?.slice(0, 2500) ?? "";
        const paperEvText = rankedVerified.filter(e => e.paperId === ref.id).map(e => `${e.claim} ${e.methodology} ${e.results}`).join(" ");
        const words = new Set(`${ref.title} ${abstract} ${paperEvText}`.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
        return {
          ref,
          abstract,
          score: (selectedPaperIds.has(ref.id) ? 1000 : 0) + [...queryWords].filter(word => words.has(word)).length + (input.original.includes(ref.citationKey) ? 20 : 0),
        };
      }).sort((a, b) => b.score - a.score || a.ref.id.localeCompare(b.ref.id));
      const sources: Source[] = rankedSources.slice(0, 30).map(({ ref, abstract }) => ({
        ...ref,
        abstract,
        excerpts: rankedVerified.filter(e => e.paperId === ref.id).map(e => ({ quotation: e.quotation, locator: e.locator })),
        evidenceStatus: rankedVerified.some(e => e.paperId === ref.id) ? "REVIEWED_EVIDENCE" : "PROJECT_SOURCE",
      }));
      proposalScope.supportedText += "\n" + sources.map(source => `${source.abstract}\n${source.excerpts?.map(excerpt => excerpt.quotation).join("\n") ?? ""}`).join("\n")
        + "\n" + rankedVerified.map(e => [e.claim, e.methodology, e.population, e.results, e.limitations, ...e.criteria.map(c => c.value)].filter(Boolean).join("\n")).join("\n");
      const preservedKeys = [...input.original.matchAll(/\\[A-Za-z]*cite[A-Za-z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/gi)].flatMap(match => match[1]!.split(",").map(key => key.trim()));
      const allowedKeys = [...new Set([...(input.action === "repair" ? [] : sources.map(r => r.citationKey)), ...loaded.flatMap(f => f.keys), ...preservedKeys])];
      const compilation = latest.latest ? { id: latest.latest.id, status: latest.latest.status, engine: latest.latest.engine, sourceVersion: latest.latest.sourceVersion, stale: latest.latest.sourceVersion !== detail.version, diagnostics: latest.latest.sourceVersion === detail.version ? latest.latest.diagnostics.slice(-12000) : "" } : null;
      const verifiedPayload = rankedVerified.map(({ score: _score, ...rest }) => rest);
      const payload = { action: input.action, sectionIntent: input.sectionIntent, operation: manuscriptAiOperations[input.action], instruction: input.instruction, targetLanguage: input.language, selection: input.original, before: target.fullSource.slice(Math.max(0, input.from - 4000), input.from), after: target.fullSource.slice(input.to, input.to + 4000), sourceSequence: target.sequence, sourceVersion: detail.version, targetFile: target.path, selectionFrom: input.from, selectionTo: input.to, mainFile: detail.files.find(f => f.id === detail.mainFileId)?.path, compilation, files, research: context.plan, sources, verifiedEvidence: verifiedPayload, allowedCitationKeys: allowedKeys };
      const system = manuscriptAiSystem(input.action, input.sectionIntent);
      const generate = (correction?: string) => withProjectAi(row.projectId, row.ownerId, () => cachedGenerateJSON<unknown>({
        task: "chat", promptVersion: "manuscript-writing-v9", keyParts: { owner: row.ownerId, manuscript: row.workspaceId, ...(input.regenerateOf ? { regeneration: row.id } : {}) }, ttlSeconds: 3600,
        prompt: JSON.stringify(payload), options: { temperature: correction ? 0 : 0.2, maxOutputTokens: 6000, responseJsonSchema, system: correction ? system + "\n" + correction : system },
        validate: raw => {
          try { validateManuscriptAiOutput(raw, sources, allowedKeys, input.action, input.original, proposalScope); }
          catch (error) {
            if (error instanceof AppError && error.statusCode === 400) {
              throw new AppError(400, "MANUSCRIPT_AI_PROPOSAL_REJECTED", error.message);
            }
            throw error;
          }
          return raw;
        },
      }));
      let result: unknown;
      try {
        result = await generate();
      } catch (error) {
        const correction = error instanceof AppError && error.code === "MANUSCRIPT_AI_PROPOSAL_REJECTED"
          ? "The previous proposal failed validation. Preserve all existing LaTeX commands, numbers, and evidence. Use only authorized citation keys and exact supporting quotes. If a safe edit is not possible, ask for context as specified above."
          : error instanceof z.ZodError || (error instanceof Error && error.name === "LlmContentError")
            ? "The previous response did not match the JSON format. Return one complete JSON object with all four required fields, a nonempty explanation, and no extra fields."
            : undefined;
        if (!correction) throw error;
        // A single corrected attempt, without forwarding rejected output or reusing its cache key.
        await ensureSourceCurrent();
        const active = await db.aiRun.findUnique({ where: { id: runId }, select: { status: true, cancelRequestedAt: true } });
        if (active?.status !== "running" || active.cancelRequestedAt) return;
        if (selectedEvidenceInput.length) {
          await withWorkspace(row.projectId, row.ownerId, {}, scope => validateSelectedEvidenceInScope(scope, selectedEvidenceInput));
        }
        result = await generate(correction);
      }
      await ensureSourceCurrent();
      const validated = validateManuscriptAiOutput(result, sources, allowedKeys, input.action, input.original, proposalScope);
      if (validated.citations.length || selectedEvidenceInput.length) {
        await withWorkspace(row.projectId, row.ownerId, {}, async scope => {
          if (selectedEvidenceInput.length) {
            await validateSelectedEvidenceInScope(scope, selectedEvidenceInput);
          }
          if (validated.citations.length) {
            const ids = validated.citations.map(citation => citation.id);
            const [eligMap, active] = await Promise.all([
              evidenceEligibility(scope.tx, scope.project.id, ids),
              scope.tx.paper.count({ where: { id: { in: ids }, dataStatus: "active" } }),
            ]);
            const allEligible = ids.every(cid => eligMap.get(cid)?.eligible);
            if (!allEligible || active !== ids.length) throw AppError.conflict("Project sources changed during AI generation");
          }
        });
      }
      // Record ONLY evidence items actually grounded in this proposal (user-selected or matched to cited papers).
      const citedPaperIds = new Set(validated.citations.map(c => c.id));
      const usedEvidence: ManuscriptAiAdoptedEvidence[] = rankedVerified
        .filter(e => e.selectedByUser || citedPaperIds.has(e.paperId))
        .map(e => ({
          evidenceId: e.evidenceId,
          version: e.version,
          paperId: e.paperId,
          citationKey: e.citationKey,
          sourceScope: e.sourceScope,
          locator: e.locator || null,
          claim: e.claim.slice(0, 400),
        }));
      if (usedEvidence.length) {
        validated.usedEvidence = usedEvidence;
        if (typeof db.aiRunEvidence?.createMany === "function") {
          await db.aiRunEvidence.createMany({
            data: usedEvidence.map((item, position) => ({ runId, evidenceId: item.evidenceId, position })),
            skipDuplicates: true,
          });
        }
      }
      validated.scope = { fileId: input.fileId, path: target.path, sourceSequence: target.sequence, sourceVersion: detail.version };
      if (input.action === "repair" && !validated.needsContext) {
        const changed = validated.text.replace(/\r\n/g, "\n").trim() !== input.original.replace(/\r\n/g, "\n").trim();
        validated.repair = { outcome: changed ? "PROPOSED_FIX" : "NO_CHANGE", sourceVersion: detail.version, compilationId: latest.latest?.id ?? null };
        if (!changed) validated.warnings = [];
      }
      await completeAiRun(runId, { resultSummary: JSON.stringify(validated) });
    } catch (error) {
      const failure = writingFailure(error);
      const code = "MANUSCRIPT_AI_" + failure.code;
      // Do not log manuscript text, provider responses, prompts, or credentials.
      logger.warn({ runId, code, errorType: error instanceof Error ? error.name : "unknown" }, "Manuscript AI request failed");
      await failAiRun(runId, { code, message: failure.message });
    }
  },
};
