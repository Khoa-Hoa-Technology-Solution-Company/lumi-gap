import { currentProjectMembership, requireCurrentProjectMembership } from "../authorization/project-membership.js";
import type { AddCorpusPaperRequest, CreateLiteratureCorpusRequest, EvidenceMapBucket } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { withWorkspace } from "../projects/workspace-access.js";
import { structuredEvidenceItems } from "../gaps/structured-evidence.js";

function whereId(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}
async function resolveUser(value: string) { const row = await getPrisma().user.findUnique({ where: whereId(value), select: { id: true } }); if (!row) throw AppError.notFound("User not found"); return row.id; }
async function resolveProject(value: string) { const row = await getPrisma().project.findUnique({ where: whereId(value) }); if (!row || Boolean(row.deletedAt)) throw AppError.notFound("Project not found"); return row; }
async function resolvePaper(value: string) { const row = await getPrisma().paper.findUnique({ where: whereId(value) }); if (!row) throw AppError.notFound("Paper not found in the LumiGap corpus"); return row; }

async function canAccessProject(projectId: string, userId: string) { return Boolean(await currentProjectMembership(projectId, userId)); }

async function accessibleCorpus(corpusId: string, userIdInput: string) {
  const [userId, corpus] = await Promise.all([resolveUser(userIdInput), getPrisma().literatureCorpus.findUnique({ where: whereId(corpusId) })]);
  if (!corpus) throw AppError.notFound("Literature corpus not found");
  if (corpus.projectId ? await canAccessProject(corpus.projectId, userId) : corpus.ownerId === userId) return { corpus, userId };
  throw AppError.forbidden("Access denied to this literature corpus");
}

function bucket(values: Array<string | number | undefined>): EvidenceMapBucket[] {
  const counts = new Map<string, number>();
  for (const raw of values) { const value = String(raw ?? "").trim(); if (value) counts.set(value, (counts.get(value) ?? 0) + 1); }
  return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

function present<T extends { id: string; legacyMongoId?: string | null }>(row: T) { return { ...row, id: publicDatabaseId(row), _id: publicDatabaseId(row) }; }

async function corpusWrite<T>(corpus: { id: string; projectId: string | null }, userId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  if (corpus.projectId) return withWorkspace(corpus.projectId, userId, { write: true }, context => run(context.tx));
  return getPrisma().$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM literature_corpora WHERE id=${corpus.id}::uuid FOR UPDATE`;
    const live = await tx.literatureCorpus.findUnique({ where: { id: corpus.id } });
    if (!live || live.ownerId !== userId || live.projectId) throw AppError.notFound("Literature corpus not found");
    return run(tx);
  });
}

export const literatureService = {
  async list(userIdInput: string) {
    const userId = await resolveUser(userIdInput);
    const memberships = await getPrisma().projectMember.findMany({ where: { userId, status: "ACTIVE" }, select: { projectId: true } });
    const ownedProjects = await getPrisma().project.findMany({ where: { ownerId: userId, deletedAt: null }, select: { id: true } });
    const projectIds = [...new Set([...memberships.map((row) => row.projectId), ...ownedProjects.map((row) => row.id)])];
    const corpora = await getPrisma().literatureCorpus.findMany({ where: { OR: [{ ownerId: userId, projectId: null }, { projectId: { in: projectIds } }] }, orderBy: { updatedAt: "desc" } });
    const counts = await getPrisma().corpusPaper.groupBy({ by: ["corpusId"], where: { corpusId: { in: corpora.map((row) => row.id) } }, _count: { _all: true } });
    const byCorpus = new Map(counts.map((row) => [row.corpusId, row._count._all]));
    return corpora.map((corpus) => ({ ...present(corpus), paperCount: byCorpus.get(corpus.id) ?? 0 }));
  },

  async create(userIdInput: string, input: CreateLiteratureCorpusRequest) {
    const userId = await resolveUser(userIdInput);
    let projectId: string | undefined;
    if (input.projectId) {
      const project = await resolveProject(input.projectId);
      if (!await canAccessProject(project.id, userId)) throw AppError.forbidden("Project membership is required");
      await requireCurrentProjectMembership(project.id, userId, true);
      projectId = project.id;
    }
    const create = (tx: Prisma.TransactionClient) => tx.literatureCorpus.create({ data: {
      ownerId: userId, projectId, name: input.name, topic: input.topic, researchGoal: input.researchGoal,
      domain: input.domain, keywords: input.keywords ?? [], picoc: (input.picoc ?? {}) as never,
      searchStrategy: input.searchStrategy,
    } });
    const corpus = projectId ? await withWorkspace(projectId, userId, { write: true }, context => create(context.tx)) : await create(getPrisma());
    await auditService.log("literature.corpus.created", { userId: userIdInput, targetTableName: "literature_corpora", targetRecordId: corpus.id, details: { projectId: input.projectId, topic: input.topic } });
    return present(corpus);
  },

  async detail(corpusId: string, userId: string) {
    const { corpus } = await accessibleCorpus(corpusId, userId);
    const rows = await getPrisma().corpusPaper.findMany({ where: { corpusId: corpus.id }, orderBy: { createdAt: "desc" } });
    const papers = await getPrisma().paper.findMany({ where: { id: { in: rows.map((row) => row.paperId) } }, select: { id: true, legacyMongoId: true, title: true, publicationYear: true, journalName: true, doi: true } });
    const byId = new Map(papers.map((paper) => [paper.id, present(paper)]));
    return { corpus: present(corpus), papers: rows.map((row) => ({ ...present(row), paperId: byId.get(row.paperId) })) };
  },

  async addPaper(corpusId: string, userIdInput: string, input: AddCorpusPaperRequest) {
    const [{ corpus, userId }, paper] = await Promise.all([accessibleCorpus(corpusId, userIdInput), resolvePaper(input.paperId)]);
    if (paper.dataStatus !== "active") throw AppError.notFound("Paper not found in the LumiGap corpus");
    try {
      const record = await corpusWrite(corpus, userId, async (tx) => {
        const created = await tx.corpusPaper.create({ data: { corpusId: corpus.id, paperId: paper.id, addedById: userId, included: input.included, exclusionReason: input.exclusionReason, evidence: (input.evidence ?? {}) as never } });
        await tx.literatureCorpus.update({ where: { id: corpus.id }, data: { status: "ACTIVE" } });
        return created;
      });
      await auditService.log("literature.paper.added", { userId: userIdInput, targetTableName: "corpus_papers", targetRecordId: record.id, details: { corpusId, paperId: input.paperId, included: input.included } });
      return present(record);
    } catch (error) { if ((error as { code?: string }).code === "P2002") throw AppError.conflict("This paper is already in the literature corpus"); throw error; }
  },

  async removePaper(corpusId: string, paperIdInput: string, userId: string) {
    const [{ corpus, userId: actorId }, paper] = await Promise.all([accessibleCorpus(corpusId, userId), resolvePaper(paperIdInput)]);
    const result = await corpusWrite(corpus, actorId, async tx => {
      const source = await tx.corpusPaper.findUnique({ where: { corpusId_paperId: { corpusId: corpus.id, paperId: paper.id } } });
      if (source && await tx.gapEvidenceRecord.findFirst({ where: { corpusPaperId: source.id }, select: { id: true } })) throw AppError.conflict("This source is linked to gap evidence. Keep it to preserve the research record");
      return tx.corpusPaper.deleteMany({ where: { corpusId: corpus.id, paperId: paper.id } });
    });
    if (!result.count) throw AppError.notFound("Corpus paper not found");
    await auditService.log("literature.paper.removed", { userId, targetTableName: "corpus_papers", targetRecordId: paperIdInput, details: { corpusId } });
  },

  async evidenceMap(corpusId: string, userId: string) {
    const { corpus } = await accessibleCorpus(corpusId, userId);
    const rows = await getPrisma().corpusPaper.findMany({ where: { corpusId: corpus.id, included: true } });
    const papers = await getPrisma().paper.findMany({ where: { id: { in: rows.map((row) => row.paperId) } }, select: { id: true, publicationYear: true } });
    const years = new Map(papers.map((paper) => [paper.id, paper.publicationYear]));
    const evidence = rows.map((row) => (row.evidence && typeof row.evidence === "object" ? row.evidence as Record<string, string> : {}));
    return { corpusId: publicDatabaseId(corpus), includedPaperCount: rows.length,
      includedWithEvidenceCount: rows.filter(row => structuredEvidenceItems(row.evidence).length > 0).length,
      dimensions: {
      methodology: bucket(evidence.map((item) => item.methodology)), context: bucket(evidence.map((item) => item.context)),
      outcome: bucket(evidence.map((item) => item.outcome)), researchType: bucket(evidence.map((item) => item.researchType)),
      year: bucket(rows.map((row) => years.get(row.paperId))),
    } };
  },
};
