import type {
  FormatCheckCounts,
  FormatCheckFinding,
  FormatCheckOutcome,
  FormatCheckPreset,
  FormatCheckPresetRules,
  PaperReviewAnalysis,
  PaperReviewPaperType,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";

export interface FormatCheckResponse {
  preset: string;
  preset_description?: string;
  source_url?: string;
  rules?: FormatCheckPresetRules;
  outcome: FormatCheckOutcome;
  passed: boolean;
  counts: FormatCheckCounts;
  findings: FormatCheckFinding[];
  limitations: string[];
  summary: string;
  measurements: Record<string, unknown>;
  report_markdown: string;
}

export interface ReviewPaperResponse {
  success: boolean;
  strictness: string;
  paper_type?: PaperReviewPaperType;
  model: string;
  profile: {
    title?: string;
    authors?: string;
    paper_type?: string;
  };
  /** Criterion scores (null = not assessable) plus `journal_publication` and `overall_recommendation` strings. */
  scores: Record<string, number | null | string>;
  bilingual_review: {
    summary?: { en: string; vi: string };
    strengths_en?: string[];
    strengths_vi?: string[];
    changes_en?: string[];
    changes_vi?: string[];
    tpc?: { en: string; vi: string };
  };
  analysis?: PaperReviewAnalysis;
  recommendation: "Strong Reject" | "Reject" | "Borderline" | "Accept" | "Strong Accept";
  report_markdown: string;
  artifacts_dir: string;
}

export interface AiPreReviewResponse {
  status: "completed";
  provider: string;
  model: string;
  analysis: {
    summary: string;
    goal_alignment: { assessment: string; evidence_ids: string[] };
    rq_coverage: Array<{ research_question: string; assessment: string; evidence_ids: string[] }>;
    unsupported_claims: Array<{ claim: string; quote?: string; reason: string; evidence_ids: string[] }>;
    citation_issues: string[];
    contribution_comparison: string;
    review_focus_areas: string[];
    limitations: string[];
  };
}

export const aiReviewerClient = {
  async preReview(input: {
    title: string;
    abstract?: string;
    submission_type?: string;
    research_goal?: string;
    research_questions: string[];
    claimed_gap?: string;
    claimed_contribution?: string;
    methodology?: string;
    manuscript_text?: string;
    document_scope?: "FULL" | "FOCUSED" | "EXCERPT";
    shared_original_pages?: number[];
    feedback_focus?: string[];
    related_evidence: Array<{ id: string; title: string; excerpt?: string }>;
  }): Promise<AiPreReviewResponse> {
    try {
      const response = await fetch(`${env.AI_REVIEWER_URL}/internal/pre-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Key": env.INTERNAL_SERVICE_KEY },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(180000),
      });
      if (!response.ok) {
        const message = await response.text();
        logger.warn({ status: response.status, message }, "AI pre-review request failed");
        if (response.status === 503) throw AppError.serviceUnavailable("AI pre-review is not configured");
        throw AppError.serviceUnavailable("AI pre-review could not produce validated analysis");
      }
      return await response.json() as AiPreReviewResponse;
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error({ err: error }, "AI pre-review service unavailable");
      throw AppError.serviceUnavailable("AI pre-review service is unavailable");
    }
  },
  /**
   * Kiểm tra tình trạng kết nối đến Python AI Reviewer Service
   */
  async checkHealth(): Promise<{ status: string; service: string }> {
    try {
      const res = await fetch(`${env.AI_REVIEWER_URL}/internal/health`, {
        headers: {
          "X-Internal-Key": env.INTERNAL_SERVICE_KEY,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        throw new Error(`Health check returned status ${res.status}`);
      }

      return (await res.json()) as { status: string; service: string };
    } catch (err: unknown) {
      logger.warn({ err }, "AI Reviewer service is currently unavailable");
      throw AppError.serviceUnavailable("Dịch vụ AI Reviewer hiện không khả dụng. Vui lòng thử lại sau.");
    }
  },

  /**
   * Lấy danh sách các preset kiểm tra chuẩn định dạng (IEEE, Springer,...)
   */
  async getFormatPresets(): Promise<FormatCheckPreset[]> {
    try {
      const res = await fetch(`${env.AI_REVIEWER_URL}/internal/format-presets`, {
        headers: {
          "X-Internal-Key": env.INTERNAL_SERVICE_KEY,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        throw new Error(`Presets request returned status ${res.status}`);
      }

      return (await res.json()) as FormatCheckPreset[];
    } catch (err: unknown) {
      logger.error({ err }, "Failed to fetch format presets from AI Reviewer");
      throw AppError.serviceUnavailable("Không thể lấy danh sách mẫu định dạng từ AI Reviewer");
    }
  },

  /**
   * Gọi kiểm tra định dạng PDF theo preset
   */
  async checkFormat(
    fileBuffer: Buffer,
    fileName: string,
    presetName: string = "IEEE Conference · A4",
  ): Promise<FormatCheckResponse> {
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: "application/pdf" });
    formData.append("file", blob, fileName);
    formData.append("preset_name", presetName);

    try {
      const res = await fetch(`${env.AI_REVIEWER_URL}/internal/format-check`, {
        method: "POST",
        headers: {
          "X-Internal-Key": env.INTERNAL_SERVICE_KEY,
        },
        body: formData,
        signal: AbortSignal.timeout(60000), // Đo lường PDF tối đa 60s
      });

      if (res.status === 400 || res.status === 422) {
        const detail = ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail;
        if (typeof detail === "string" && detail) throw AppError.badRequest(detail);
      }

      if (!res.ok) {
        const errorBody = await res.text();
        logger.error({ status: res.status, errorBody }, "AI Reviewer format-check failed");
        throw new Error(errorBody || `Format check returned status ${res.status}`);
      }

      return (await res.json()) as FormatCheckResponse;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      logger.error({ err }, "Failed to execute format-check");
      throw AppError.serviceUnavailable("Lỗi khi kiểm tra định dạng bài báo với AI Reviewer");
    }
  },

  /**
   * Gọi thẩm định bài báo khoa học bằng Google Gemini qua AI Reviewer Service
   */
  async reviewPaper(
    fileBuffer: Buffer,
    fileName: string,
    strictness: string = "balanced",
    personalApiKey?: string,
    paperType: PaperReviewPaperType = "auto",
    model?: string,
  ): Promise<ReviewPaperResponse> {
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: "application/pdf" });
    formData.append("file", blob, fileName);
    formData.append("strictness", strictness);
    formData.append("paper_type", paperType);
    if (personalApiKey) {
      formData.append("api_key", personalApiKey);
    }
    if (model) {
      formData.append("model", model);
    }

    try {
      const res = await fetch(`${env.AI_REVIEWER_URL}/internal/review`, {
        method: "POST",
        headers: {
          "X-Internal-Key": env.INTERNAL_SERVICE_KEY,
        },
        body: formData,
        signal: AbortSignal.timeout(180000), // Thẩm định Gemini sâu tối đa 3 phút
      });

      if (res.status === 422) {
        const detail = ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail;
        if (typeof detail === "string" && detail) throw AppError.badRequest(detail);
      }

      if (!res.ok) {
        const errorBody = await res.text();
        logger.error({ status: res.status, errorBody }, "AI Reviewer review call failed");
        throw new Error(errorBody || `Review call returned status ${res.status}`);
      }

      return (await res.json()) as ReviewPaperResponse;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      logger.error({ err }, "Failed to execute reviewPaper");
      throw AppError.serviceUnavailable("Quá trình thẩm định bài báo bằng AI gặp sự cố. Vui lòng thử lại sau.");
    }
  },
};
