import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Eye,
  ListChecks,
} from "lucide-react";
import type { ReviewClaim, ReviewIssue, ReviewQuote } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";

type Translate = (text: string) => string;

const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const CLASSIFICATION_ORDER: Record<string, number> = {
  "Confirmed issue": 0,
  "Potential issue": 1,
  "Missing information": 2,
  "Reviewer suggestion": 3,
};

const SEVERITY_META: Record<string, { labelVi: string; labelEn: string; dot: string; badge: string }> = {
  critical: {
    labelVi: "Nghiêm trọng",
    labelEn: "Critical",
    dot: "bg-rose-600",
    badge: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900",
  },
  high: {
    labelVi: "Cao",
    labelEn: "High",
    dot: "bg-orange-500",
    badge: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900",
  },
  medium: {
    labelVi: "Trung bình",
    labelEn: "Medium",
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900",
  },
  low: {
    labelVi: "Nhẹ",
    labelEn: "Low",
    dot: "bg-slate-400",
    badge: "bg-muted text-muted-foreground border-border",
  },
};

const CLASSIFICATION_STYLE: Record<string, string> = {
  "Confirmed issue": "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  "Potential issue": "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  "Missing information": "bg-muted text-muted-foreground",
  "Reviewer suggestion": "bg-primary/10 text-primary",
};

const ASSESSMENT_STYLE: Record<string, string> = {
  Supported: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  "Partially Supported": "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  Unsupported: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  "Cannot Assess": "bg-muted text-muted-foreground",
};

const CATEGORY_LABEL_VI: Record<string, string> = {
  novelty: "Tính mới",
  methodology: "Phương pháp",
  experiment: "Thực nghiệm",
  reproducibility: "Khả năng tái lập",
  writing: "Trình bày",
  references: "Tài liệu tham khảo",
};

export function sortReviewIssues(issues: ReviewIssue[]): ReviewIssue[] {
  return [...issues].sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) ||
      (CLASSIFICATION_ORDER[a.classification] ?? 9) - (CLASSIFICATION_ORDER[b.classification] ?? 9),
  );
}

function Quotes({
  quotes,
  t,
  onJumpToPage,
  contextTitle,
}: {
  quotes?: ReviewQuote[];
  t: Translate;
  onJumpToPage?: (page: number, title: string, note?: string) => void;
  contextTitle?: string;
}) {
  if (!quotes?.length) return null;
  return (
    <ul className="mt-2 space-y-1.5">
      {quotes.map((quote, index) => (
        <li
          key={index}
          className="rounded-md border-l-2 border-primary/50 bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground flex items-start justify-between gap-2"
        >
          <span className="italic leading-relaxed">
            “{quote.text}” <span className="not-italic font-semibold text-foreground">— {t("p.")} {quote.page}</span>
          </span>
          {onJumpToPage && quote.page > 0 ? (
            <button
              type="button"
              onClick={() => onJumpToPage(quote.page, contextTitle ?? `Trang ${quote.page}`, `“${quote.text}”`)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 shrink-0"
            >
              <Eye className="h-3 w-3" />
              Trang {quote.page}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Evidence-checked issues (priority-first) and optional inline claims of an AI review. */
export function ReviewFindings({
  issues,
  claims,
  warnings,
  t,
  lang = "vi",
  showClaims = true,
  onJumpToPage,
}: {
  issues?: ReviewIssue[];
  claims?: ReviewClaim[];
  warnings?: string[];
  t: Translate;
  lang?: "vi" | "en";
  showClaims?: boolean;
  onJumpToPage?: (page: number, title: string, note?: string) => void;
}) {
  const sortedIssues = sortReviewIssues(issues ?? []);
  const claimList = showClaims ? (claims ?? []) : [];
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);

  if (!sortedIssues.length && !claimList.length) return null;

  return (
    <div className="space-y-5">
      {sortedIssues.length > 0 ? (
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <AlertTriangle className="h-4 w-4 text-rose-500" />
              {lang === "vi"
                ? `${sortedIssues.length} vấn đề cần ưu tiên xử lý`
                : `${sortedIssues.length} Priority Issues to Address`}
            </h3>
            <span className="text-[11px] text-muted-foreground">
              {lang === "vi"
                ? "Sắp xếp theo mức độ nghiêm trọng · Nhấn để xem trích dẫn & hướng sửa"
                : "Sorted by severity · Click to inspect quotes & recommendations"}
            </span>
          </div>

          <ul className="space-y-2">
            {sortedIssues.map((issue, index) => {
              const sev = SEVERITY_META[issue.severity] ?? SEVERITY_META.medium!;
              const isOpen = expandedIndex === index;
              const pages = [...new Set((issue.quotes ?? []).map((q) => q.page).filter((p) => p > 0))].sort((a, b) => a - b);
              const firstPage = pages[0];
              const categoryText = lang === "vi" ? (CATEGORY_LABEL_VI[issue.category] ?? issue.category) : issue.category;

              return (
                <li
                  key={index}
                  className="rounded-lg border border-border bg-card overflow-hidden transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedIndex(isOpen ? null : index)}
                    className="w-full text-left px-3.5 py-3 hover:bg-muted/35 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${sev.dot}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold leading-relaxed text-foreground">
                          {issue.finding}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${sev.badge}`}>
                            {lang === "vi" ? sev.labelVi : sev.labelEn}
                          </span>
                          <Badge variant="secondary" className={`text-[10px] font-medium ${CLASSIFICATION_STYLE[issue.classification] ?? ""}`}>
                            {t(issue.classification)}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">· {categoryText}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pt-0.5">
                      {firstPage ? (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                          {lang === "vi" ? `Trang ${pages.join(", ")}` : `p. ${pages.join(", ")}`}
                        </span>
                      ) : null}
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      )}
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="px-4 pb-3.5 pt-2.5 border-t border-border/70 bg-muted/15 space-y-2.5 text-xs">
                      {issue.evidence ? (
                        <div>
                          <span className="font-semibold text-foreground">
                            {lang === "vi" ? "Lý do nhận xét: " : "Evidence & Rationale: "}
                          </span>
                          <span className="text-muted-foreground leading-relaxed">{issue.evidence}</span>
                        </div>
                      ) : null}

                      {issue.recommendation ? (
                        <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
                          <span className="font-semibold text-foreground">
                            {lang === "vi" ? "Đề xuất chỉnh sửa: " : `${t("Recommendation")}: `}
                          </span>
                          <span className="text-foreground/90 leading-relaxed">{issue.recommendation}</span>
                        </div>
                      ) : null}

                      {issue.quotes?.length ? (
                        <div>
                          <span className="text-[11px] font-semibold text-muted-foreground block">
                            {lang === "vi" ? "Đoạn văn bản gốc trong PDF:" : "Original PDF excerpt:"}
                          </span>
                          <Quotes
                            quotes={issue.quotes}
                            t={t}
                            onJumpToPage={onJumpToPage}
                            contextTitle={issue.finding}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {claimList.length > 0 ? (
        <ReviewClaimsSection claims={claimList} t={t} lang={lang} onJumpToPage={onJumpToPage} />
      ) : null}

      {warnings?.length ? (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {t("Some AI quotes could not be verified against the PDF and were removed.")}
        </p>
      ) : null}
    </div>
  );
}

export function ReviewClaimsSection({
  claims,
  t,
  lang = "vi",
  onJumpToPage,
}: {
  claims?: ReviewClaim[];
  t: Translate;
  lang?: "vi" | "en";
  onJumpToPage?: (page: number, title: string, note?: string) => void;
}) {
  if (!claims?.length) return null;
  return (
    <section className="space-y-2.5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ListChecks className="h-4 w-4 text-primary" />
        {lang === "vi" ? `Đánh giá tuyên bố nghiên cứu (${claims.length})` : `${t("Claims")} (${claims.length})`}
      </h3>
      <ul className="space-y-2">
        {claims.map((claim, index) => (
          <li key={index} className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant="secondary" className={`text-[10px] font-medium ${ASSESSMENT_STYLE[claim.assessment] ?? ""}`}>
                {t(claim.assessment)}
              </Badge>
            </div>
            <p className="text-xs font-semibold leading-relaxed text-foreground">{claim.claim}</p>
            {claim.evidence ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{claim.evidence}</p>
            ) : null}
            <Quotes quotes={claim.quotes} t={t} onJumpToPage={onJumpToPage} contextTitle={claim.claim} />
          </li>
        ))}
      </ul>
    </section>
  );
}
