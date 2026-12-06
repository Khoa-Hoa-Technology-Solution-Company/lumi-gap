import type { MentorReviewScopeView } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

/** Compact shared-scope strip for excerpt or focused reviews only. Never renders internal source/snapshot identifiers. */
export function MentorReviewScopeNote({
  scope,
  className,
}: {
  scope?: MentorReviewScopeView;
  className?: string;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  if (!scope || scope.mode === "FULL") return null;

  const isExcerpt = scope.mode === "EXCERPT";
  const sectionTitles = scope.sections?.map(section => section.title).filter(Boolean) ?? [];
  const detail = isExcerpt
    ? (sectionTitles.length > 0
      ? sectionTitles.join(" · ")
      : scope.pages?.length
        ? `${vi ? "Trang gốc" : "Original pages"}: ${scope.pages.join(", ")}`
        : "")
    : [sectionTitles.join(" · "), scope.locator?.trim() ?? ""].filter(Boolean).join(" · ");

  if (!detail) return null;

  const badgeLabel = isExcerpt
    ? (vi ? "Bản trích" : "Excerpt")
    : (vi ? "Trọng tâm góp ý" : "Feedback focus");

  return (
    <aside
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/70 bg-muted/25 px-3.5 py-2 text-xs text-muted-foreground",
        className,
      )}
      aria-label={vi ? "Phạm vi tài liệu được chia sẻ" : "Shared document scope"}
      data-review-scope={scope.mode}
    >
      <span className="inline-flex shrink-0 items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
        {badgeLabel}
      </span>
      <span className="min-w-0 truncate text-foreground/85" title={detail}>
        {detail}
      </span>
    </aside>
  );
}
