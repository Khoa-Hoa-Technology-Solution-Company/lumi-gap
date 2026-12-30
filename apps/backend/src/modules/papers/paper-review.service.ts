import { createHash } from "node:crypto";
import type {
  FormatCheckCounts,
  FormatCheckFinding,
  FormatCheckOutcome,
  FormatCheckPageMeasurement,
  FormatCheckPresetRules,
  PaperFormatCheckResult,
  PaperReviewPaperType,
  ProjectManuscriptPdfSource,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { creditService } from "../credits/credit.service.js";
import { AI_CREDIT_COSTS } from "../credits/credit-policy.js";
import { decryptAiKey } from "../user-ai/user-ai.crypto.js";
import { aiReviewerClient } from "./ai-reviewer.client.js";

async function resolveUser(userId: string) {
  const parsed = parseDatabaseId(userId);
  if (!parsed) return null;
  return getPrisma().user.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
    include: {
      aiPreference: { include: { connection: true } },
      aiConnections: { where: { provider: "gemini" }, orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
}

function resolveRowId(id: string) {
  const parsed = parseDatabaseId(id);
  return parsed ? (parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }) : null;
}

type StoredFormatMeta = {
  pdfSha256?: string;
  outcome?: FormatCheckOutcome;
  counts?: FormatCheckCounts;
  findings?: FormatCheckFinding[];
  limitations?: string[];
  sourceUrl?: string;
  presetDescription?: string;
  rules?: FormatCheckPresetRules;
};

function inferLegacyFormatOutcome(passed: boolean, summary: string): { outcome: FormatCheckOutcome; counts: FormatCheckCounts } {
  if (passed) {
    return { outcome: "checks_passed", counts: { pass: 1, fail: 0, warning: 0, not_assessed: 0 } };
  }
  const failMatch = summary.match(/Lỗi:\s*(\d+)/i);
  const warnMatch = summary.match(/Cảnh báo:\s*(\d+)/i);
  const fail = failMatch ? Number(failMatch[1]) : 0;
  const warning = warnMatch ? Number(warnMatch[1]) : 0;
  if (summary.includes("needs_changes") || fail > 0) {
    return { outcome: "needs_changes", counts: { pass: 0, fail: Math.max(fail, 1), warning, not_assessed: 0 } };
  }
  if (summary.includes("needs_manual_review") || fail === 0) {
    return { outcome: "needs_manual_review", counts: { pass: 0, fail: 0, warning, not_assessed: 0 } };
  }
  return { outcome: "needs_changes", counts: { pass: 0, fail: 1, warning, not_assessed: 0 } };
}

export function serializeFormatCheckRecord(record: {
  id: string;
  legacyMongoId?: string | null;
  fileName: string;
  preset: string;
  passed: boolean;
  summary: string;
  measurements: unknown;
  reportMarkdown: string;
  createdAt: Date;
}): PaperFormatCheckResult {
  const rawMeasurements =
    record.measurements && typeof record.measurements === "object"
      ? (record.measurements as Record<string, unknown>)
      : {};
  const meta =
    rawMeasurements._meta && typeof rawMeasurements._meta === "object"
      ? (rawMeasurements._meta as StoredFormatMeta)
      : undefined;

  const fallback = inferLegacyFormatOutcome(record.passed, record.summary);
  const outcome: FormatCheckOutcome =
    meta?.outcome === "checks_passed" || meta?.outcome === "needs_manual_review" || meta?.outcome === "needs_changes"
      ? meta.outcome
      : fallback.outcome;
  const counts: FormatCheckCounts = meta?.counts ?? fallback.counts;
  const findings: FormatCheckFinding[] = Array.isArray(meta?.findings) ? meta.findings : [];
  const limitations: string[] = Array.isArray(meta?.limitations) ? meta.limitations : [];
  const pages = Array.isArray(rawMeasurements.pages)
    ? (rawMeasurements.pages as FormatCheckPageMeasurement[])
    : undefined;
  const pageCount = typeof rawMeasurements.page_count === "number" ? rawMeasurements.page_count : pages?.length;

  return {
    id: publicDatabaseId(record),
    pdfSha256: meta?.pdfSha256 ?? record.reportMarkdown?.match(/^SHA-256 PDF: `([a-f0-9]{64})`$/m)?.[1],
    fileName: record.fileName,
    preset: record.preset,
    presetDescription: meta?.presetDescription,
    sourceUrl: meta?.sourceUrl,
    rules: meta?.rules,
    outcome,
    passed: record.passed,
    counts,
    findings,
    limitations,
    summary: record.summary,
    measurements: pages ? { pages, page_count: pageCount } : undefined,
    reportMarkdown: record.reportMarkdown,
    createdAt: record.createdAt.toISOString(),
  };
}

export const paperReviewService = {
  /**
   * Lấy danh sách preset format khả dụng
   */
  async getFormatPresets() {
    return aiReviewerClient.getFormatPresets();
  },

  /**
   * Liệt kê các bản thảo LaTeX đã biên dịch PDF thành công trong các dự án người dùng có quyền truy cập
   */
  async listProjectManuscriptSources(userId: string): Promise<ProjectManuscriptPdfSource[]> {
    const user = await resolveUser(userId);
    if (!user) return [];
    const rows = await getPrisma().$queryRaw<Array<{
      projectId: string;
      projectTitle: string;
      workspaceId: string;
      manuscriptName: string;
      compilationId: string;
      snapshotLabel: string;
      sourceVersion: number;
      compiledAt: Date;
      pdfSizeBytes: number;
    }>>(Prisma.sql`
      SELECT DISTINCT ON (dw.id)
        p.id AS "projectId",
        p.title AS "projectTitle",
        dw.id AS "workspaceId",
        dw.name AS "manuscriptName",
        mc.id AS "compilationId",
        ms.label AS "snapshotLabel",
        ms.source_version AS "sourceVersion",
        COALESCE(mc.completed_at, mc.created_at) AS "compiledAt",
        OCTET_LENGTH(mc.pdf_data)::int AS "pdfSizeBytes"
      FROM draft_workspaces dw
      INNER JOIN projects p ON p.id = dw.project_id
      INNER JOIN manuscript_snapshots ms ON ms.workspace_id = dw.id
      INNER JOIN manuscript_compilations mc ON mc.snapshot_id = ms.id
      WHERE p.deleted_at IS NULL
        AND dw.deleted_at IS NULL
        AND dw.archived_at IS NULL
        AND mc.status = 'SUCCESS'
        AND mc.pdf_data IS NOT NULL
        AND (
          p.owner_id = ${user.id}::uuid
          OR EXISTS (
            SELECT 1 FROM project_members pm
            WHERE pm.project_id = p.id AND pm.user_id = ${user.id}::uuid AND pm.status = 'ACTIVE'
          )
        )
      ORDER BY dw.id, ms.source_version DESC, COALESCE(mc.completed_at, mc.created_at) DESC, mc.id DESC
    `);

    return rows
      .sort((a, b) => new Date(b.compiledAt).getTime() - new Date(a.compiledAt).getTime())
      .slice(0, 30)
      .map((row) => ({
        projectId: row.projectId,
        projectTitle: row.projectTitle,
        workspaceId: row.workspaceId,
        manuscriptName: row.manuscriptName,
        compilationId: row.compilationId,
        snapshotLabel: row.snapshotLabel,
        sourceVersion: Number(row.sourceVersion),
        compiledAt: new Date(row.compiledAt).toISOString(),
        pdfSizeBytes: Number(row.pdfSizeBytes),
      }));
  },

  /**
   * Thực hiện kiểm tra định dạng PDF theo chuẩn hội nghị
   */
  async checkFormat(params: {
    userId: string;
    fileBuffer: Buffer;
    fileName: string;
    presetName?: string;
  }): Promise<PaperFormatCheckResult> {
    const { userId, fileBuffer, fileName, presetName = "IEEE Conference · A4" } = params;

    // Kiểm tra định dạng qua Python Service
    const checkResult = await aiReviewerClient.checkFormat(fileBuffer, fileName, presetName);

    const user = await resolveUser(userId);
    if (!user) throw AppError.notFound("Không tìm thấy thông tin người dùng");

    const storedMeasurements = {
      ...(checkResult.measurements ?? {}),
      _meta: {
        pdfSha256: createHash("sha256").update(fileBuffer).digest("hex"),
        outcome: checkResult.outcome,
        counts: checkResult.counts,
        findings: checkResult.findings,
        limitations: checkResult.limitations,
        sourceUrl: checkResult.source_url,
        presetDescription: checkResult.preset_description,
        rules: checkResult.rules,
      } satisfies StoredFormatMeta,
    };

    const record = await getPrisma().paperFormatCheck.create({ data: {
      userId: user.id,
      fileName,
      preset: checkResult.preset,
      passed: checkResult.passed,
      summary: checkResult.summary,
      measurements: storedMeasurements as never,
      reportMarkdown: checkResult.report_markdown,
    } });

    return serializeFormatCheckRecord(record);
  },

  /**
   * Thực hiện thẩm định bài báo khoa học bằng Google Gemini (kèm trừ / hoàn credit tự động)
   */
  async reviewPaper(params: {
    userId: string;
    fileBuffer: Buffer;
    fileName: string;
    strictness?: "lenient" | "balanced" | "strict";
    paperType?: PaperReviewPaperType;
    usePersonalKey?: boolean;
  }) {
    const {
      userId,
      fileBuffer,
      fileName,
      strictness = "balanced",
      paperType = "auto",
      usePersonalKey = false,
    } = params;

    const user = await resolveUser(userId);
    if (!user) throw AppError.notFound("Không tìm thấy thông tin người dùng");

    let personalApiKey: string | undefined;
    let personalModel: string | undefined;
    if (usePersonalKey) {
      const preferred =
        user.aiPreference?.connection &&
        user.aiPreference.connection.userId === user.id &&
        user.aiPreference.connection.provider === "gemini" &&
        user.aiPreference.connection.encryptedKey
          ? user.aiPreference.connection
          : user.aiConnections.find((c) => c.provider === "gemini" && Boolean(c.encryptedKey));

      if (preferred?.encryptedKey) {
        personalApiKey = decryptAiKey(preferred.encryptedKey, user.id);
        personalModel = preferred.model || undefined;
      } else if (user.personalGeminiKey) {
        personalApiKey = user.personalGeminiKey;
      } else {
        throw AppError.badRequest("Bạn chưa cấu hình Gemini API Key cá nhân trong Cài đặt tài khoản → Kết nối AI");
      }
    }

    const action = usePersonalKey
      ? "paper_review_personal_key"
      : "paper_review_system_key";
    const creditCost = AI_CREDIT_COSTS[action];

    // Tạo bản ghi review ở trạng thái pending
    const reviewRecord = await getPrisma().paperReview.create({ data: {
      userId: user.id,
      fileName,
      fileSize: fileBuffer.length,
      strictness,
      model: personalModel ?? "",
      status: "pending",
      creditsCharged: creditCost,
    } });

    // Trừ credit tạm thời
    const idempotencyKey = `review:${reviewRecord.id}`;
    let chargeTx;
    try {
      chargeTx = await creditService.chargeCreditsChecked({
        userId,
        action,
        amount: creditCost,
        targetKind: "paper_review",
        targetId: reviewRecord.id,
        idempotencyKey,
      });
    } catch (err: unknown) {
      await getPrisma().paperReview.update({ where: { id: reviewRecord.id }, data: { status: "failed", errorMessage: "Số dư credit không đủ" } });
      throw err;
    }

    try {
      await getPrisma().paperReview.update({ where: { id: reviewRecord.id }, data: { status: "processing" } });
      // Gọi Python AI Reviewer Service
      const result = await aiReviewerClient.reviewPaper(
        fileBuffer,
        fileName,
        strictness,
        personalApiKey,
        paperType,
        personalModel,
      );

      const analysis = {
        ...result.analysis,
        paper_type: result.paper_type ?? paperType,
        pdfSha256: createHash("sha256").update(fileBuffer).digest("hex"),
      };
      const updated = await getPrisma().paperReview.update({
        where: { id: reviewRecord.id },
        data: {
          status: "completed",
          model: result.model,
          recommendation: result.recommendation,
          scores: result.scores as never,
          profile: result.profile as never,
          bilingualReview: result.bilingual_review as never,
          analysis: analysis as never,
          reportMarkdown: result.report_markdown,
          artifactsDir: result.artifacts_dir,
        },
      });

      return {
        id: publicDatabaseId(reviewRecord),
        fileName,
        strictness,
        paperType: result.paper_type ?? paperType,
        model: result.model,
        status: "completed",
        recommendation: result.recommendation,
        scores: result.scores,
        profile: result.profile,
        bilingualReview: result.bilingual_review,
        analysis,
        reportMarkdown: result.report_markdown,
        creditsCharged: creditCost,
        createdAt: updated?.createdAt,
      };
    } catch (err: unknown) {
      logger.error({ err, reviewId: reviewRecord.id }, "Paper review execution failed, refunding credits");

      // Hoàn trả credit cho người dùng
      const txId = chargeTx?.id ?? chargeTx?._id?.toString();
      let creditsCharged = txId ? creditCost : 0;
      if (txId) {
        try {
          await creditService.refundCreditsOnce({
            transactionId: txId,
            reason: "Hoàn phí do hệ thống thẩm định bài báo gặp sự cố",
          });
          creditsCharged = 0;
        } catch (refundErr) {
          logger.error({ refundErr }, "Failed to refund credits after review error");
        }
      }

      await getPrisma().paperReview.update({ where: { id: reviewRecord.id }, data: {
        status: "failed", creditsCharged, errorMessage: err instanceof Error ? err.message : "Thẩm định bài báo thất bại",
      } });
      throw err;
    }
  },

  /**
   * Lấy danh sách lịch sử review của người dùng
   */
  async getReviewHistory(userId: string) {
    const user = await resolveUser(userId);
    if (!user) return [];
    return getPrisma().paperReview.findMany({
      where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50,
      omit: { reportMarkdown: true, analysis: true },
    });
  },

  /**
   * Lấy chi tiết báo cáo phản biện theo ID
   */
  async getReviewById(userId: string, reviewId: string) {
    const [user, where] = await Promise.all([resolveUser(userId), Promise.resolve(resolveRowId(reviewId))]);
    const review = user && where ? await getPrisma().paperReview.findUnique({ where }) : null;
    if (review?.userId !== user?.id) {
      throw AppError.notFound("Không tìm thấy báo cáo phản biện");
    }
    if (!review) {
      throw AppError.notFound("Không tìm thấy báo cáo phản biện");
    }
    return review;
  },

  /**
   * Lấy danh sách lịch sử kiểm tra định dạng của người dùng
   */
  async getFormatHistory(userId: string): Promise<PaperFormatCheckResult[]> {
    const user = await resolveUser(userId);
    if (!user) return [];
    const records = await getPrisma().paperFormatCheck.findMany({
      where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50,
    });
    return records.map(serializeFormatCheckRecord);
  },
};
