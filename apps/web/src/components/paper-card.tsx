import React from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCreateBookmark, useDeleteBookmark } from "@/features/bookmarks";
import { AddToProjectDropdown } from "@/features/projects/components/add-to-project-dropdown";
import { toast } from "sonner";
import { formatLanguageName } from "@/utils/language";
import { formatNumber } from "@/utils";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { DOCS_SECTIONS, docsPath } from "@/features/docs/docs-section-ids";

export interface PaperCardProps {
  id: string;
  title: string;
  authors: string;
  journal: string;
  abstract: string;
  score: string;
  // Optional props
  date?: string;
  doi?: string;
  keywords?: string[];
  isBookmarked?: boolean;
  bookmarkId?: string;
  showBookmark?: boolean;
  publicationYear?: number;
  citationCount?: number;
  primaryProvider?: string;
  language?: string;
  paperKind?: string;
  openAccessUrl?: string;
  dataQualityScore?: number;
  aiScore?: number;
  rerankScore?: number;
  taxonomyBoostScore?: number;
  searchMode?: "semantic" | "keyword";
  /** One-line AI summary (TLDR). Shown in a teal strip instead of the abstract when present. */
  tldr?: string;
  /** Query string (with leading "?") appended to the detail link so the paper page knows where the reader came from. */
  detailSearch?: string;
}

const MAX_TAGS = 5;

/** Paper list row: title, authors, venue · year · citations, tags, optional TLDR, score on the right. */
export function PaperCard({
  id,
  title,
  authors,
  journal,
  abstract,
  score,
  doi,
  keywords = [],
  isBookmarked = false,
  bookmarkId,
  showBookmark = false,
  publicationYear,
  citationCount,
  primaryProvider,
  language,
  paperKind,
  openAccessUrl,
  dataQualityScore,
  aiScore,
  rerankScore,
  taxonomyBoostScore,
  searchMode = "semantic",
  tldr,
  detailSearch = "",
}: PaperCardProps) {
  const { t } = useI18n();
  const currentUser = useAuthStore((state) => state.user);
  const createBookmark = useCreateBookmark();
  const deleteBookmark = useDeleteBookmark();

  const handleBookmarkToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isBookmarked && bookmarkId) {
      deleteBookmark.mutate(
        { id: bookmarkId, targetKind: "paper", targetId: id },
        {
          onSuccess: () => toast.success(t("Removed from library")),
          onError: () => toast.error(t("Failed to remove from library")),
        }
      );
    } else {
      createBookmark.mutate(
        { targetKind: "paper", targetId: id },
        {
          onSuccess: () => toast.success(t("Saved to library")),
          onError: () => toast.error(t("Failed to save to library")),
        }
      );
    }
  };

  const isSemantic = searchMode === "semantic" && score !== "N/A" && score !== undefined;
  const hasRerank = rerankScore !== undefined;
  const hasTaxonomyBoost = taxonomyBoostScore !== undefined && taxonomyBoostScore > 0;
  const rerankLabel = rerankScore === undefined
    ? undefined
    : rerankScore >= 0.9
      ? t("Direct")
      : rerankScore >= 0.7
        ? t("Strong")
        : rerankScore >= 0.45
          ? t("Partial")
          : rerankScore >= 0.2
            ? t("Weak")
            : t("Low");
  const venueLine = [
    journal ? <span key="venue" className="text-foreground-2">{journal}</span> : null,
    publicationYear ? <span key="year" className="font-mono">{publicationYear}</span> : null,
    citationCount !== undefined ? <span key="cites" className="font-mono">{t("{{count}} citations", { count: formatNumber(citationCount) })}</span> : null,
    paperKind ? <span key="kind" className="capitalize">{paperKind}</span> : null,
    language ? <span key="lang" title={t("Source language: {{language}}", { language: formatLanguageName(language) })}>{formatLanguageName(language)}</span> : null,
  ].filter(Boolean);
  const tags = keywords.slice(0, MAX_TAGS);
  const showAbstract = !tldr && abstract;

  return (
    <article
      data-testid="paper-card"
      data-paper-id={id}
      className="group relative grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-lg px-3 py-3.5 [overflow-wrap:anywhere] transition-colors duration-fast hover:bg-surface-2 sm:gap-x-5"
    >
      <div className="min-w-0">
        <Link
          data-testid="paper-detail-link"
          to={`/papers/${id}${detailSearch}`}
          className="block font-display text-[15.5px] font-semibold leading-[1.3] tracking-[-0.02em] text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {title}
        </Link>
        <p className="mt-0.5 text-[12.5px] text-foreground-2">{authors}</p>
        {venueLine.length > 0 && (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {venueLine.map((item, index) => (
              <React.Fragment key={index}>
                {index > 0 && <span aria-hidden="true">·</span>}
                {item}
              </React.Fragment>
            ))}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-start gap-2 text-right">
        {(aiScore !== undefined || isSemantic) && (
          <div className="min-w-[3.25rem]" data-testid="paper-score">
            <b className="block font-mono text-base font-medium tracking-[-0.02em] text-foreground">
              {aiScore !== undefined ? aiScore.toFixed(2) : parseFloat(score).toFixed(2)}
            </b>
            <span className="text-[11px] text-muted-foreground" title={aiScore !== undefined ? t("Deterministic academic impact score: {{score}}", { score: aiScore }) : t("Semantic Vector Similarity Score")}>
              {aiScore !== undefined ? t("LumiGap score") : t("Match")}
            </span>
          </div>
        )}
        {showBookmark && (
          <Button
            variant="ghost"
            size="icon"
            className={cn("size-8 rounded-full", isBookmarked ? "bg-apricot-soft text-apricot hover:bg-apricot-soft" : "text-muted-foreground")}
            onClick={handleBookmarkToggle}
            disabled={createBookmark.isPending || deleteBookmark.isPending}
            aria-label={isBookmarked ? t("Remove paper from library") : t("Save paper to library")}
            title={isBookmarked ? t("Remove from library") : t("Save to library")}
          >
            <Bookmark className={cn("size-4", isBookmarked && "fill-current")} />
          </Button>
        )}
        {currentUser && <AddToProjectDropdown paperId={id} />}
      </div>

      {(tags.length > 0 || openAccessUrl) && (
        <div className="col-span-full flex flex-wrap items-center gap-1.5 pt-0.5">
          {openAccessUrl && (
            <span className="inline-flex h-[18px] items-center rounded-pill bg-apricot-soft px-2 text-[11px] font-medium text-[hsl(24_70%_38%)] dark:text-apricot">
              {t("Open Access")}
            </span>
          )}
          {tags.map((kw) => (
            <span key={kw} className="inline-flex h-[18px] max-w-full items-center rounded-pill bg-surface-3 px-2 text-[11px] font-medium text-foreground-2">
              <span className="truncate">{kw}</span>
            </span>
          ))}
        </div>
      )}

      {tldr ? (
        <p className="col-span-full mt-1 flex items-baseline gap-2 rounded-md bg-teal-soft px-3 py-2 text-[13px] leading-snug text-foreground-2">
          <b className="shrink-0 rounded-pill bg-teal px-2 text-[11px] font-semibold leading-5 text-white">{t("TLDR")}</b>
          <span className="line-clamp-2">{tldr}</span>
        </p>
      ) : showAbstract ? (
        // The clamp sits on the inner span: on the padded box the third line would show through the bottom padding.
        <p className="col-span-full mt-1 rounded-md bg-surface-3 px-3 py-2 text-[13px] leading-snug text-muted-foreground">
          <span className="line-clamp-2">{abstract}</span>
        </p>
      ) : null}

      {(primaryProvider || dataQualityScore !== undefined || isSemantic || hasTaxonomyBoost || doi) && (
        <div className="col-span-full mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          {primaryProvider && <span className="uppercase tracking-wide">{t("Source:")} {primaryProvider}</span>}

          {dataQualityScore !== undefined && (
            <span title={t("Metadata completeness: {{present}} of 7 fields present (title, abstract, DOI, venue, year, authors, open-access link). Not a judgment of scientific quality.", { present: Math.round(dataQualityScore * 7) })}>
              <Link to={docsPath(DOCS_SECTIONS.paperQuality)} className="underline decoration-dotted underline-offset-2 hover:text-foreground">{t("Quality")}</Link>{": "}
              <span className="font-mono text-foreground-2">{Math.round(dataQualityScore * 100)}%</span>
            </span>
          )}

          {aiScore !== undefined && (
            <Link to={docsPath(DOCS_SECTIONS.paperResearchSignal)} className="underline decoration-dotted underline-offset-2 hover:text-foreground">{t("Academic Impact")}</Link>
          )}

          {isSemantic && (
            hasRerank ? (
              <span title={t("AI ordinal relevance score: {{score}}. This is a ranking signal, not a probability or confidence.", { score: rerankScore!.toFixed(2) })}>
                {t("AI Reranked")}: <span className="font-medium text-teal">{rerankLabel}</span>{" "}
                <span className="font-mono">({t("Vector")}: {parseFloat(score).toFixed(2)})</span>
              </span>
            ) : (
              <span title={t("Semantic Vector Similarity Score")}>
                {t("Semantic Match:")} <span className="font-mono text-foreground-2">{parseFloat(score).toFixed(2)}</span>
              </span>
            )
          )}

          {hasTaxonomyBoost && (
            <span title={t("Small relevance boost because the query matches OpenAlex topic, subfield, field, or domain metadata")}>
              {t("Taxonomy Boost:")} <span className="font-mono text-foreground-2">+{taxonomyBoostScore!.toFixed(2)}</span>
            </span>
          )}

          {doi && (
            <a
              href={`https://doi.org/${doi}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              doi:{doi} <ExternalLink className="size-2.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </article>
  );
}
