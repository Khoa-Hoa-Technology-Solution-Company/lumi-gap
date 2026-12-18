import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Paper } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { formatLanguageName } from "@/utils/language";
import { getTopPercent, isPaperOpenAccess, stripDoiPrefix } from "./paper-detail-utils";
import { PaperCopyButton } from "./paper-copy-button";

const AUTHORS_COLLAPSED = 8;

export interface PaperHeaderProps {
  paper: Paper;
  title: string;
  /** Review state of a user-submitted paper; "downloaded" is the normal, finished state. */
  paperStatus: NonNullable<Paper["paperStatus"]>;
  totalReferenced?: number;
}

const STATUS_LABEL: Record<NonNullable<Paper["paperStatus"]>, string | null> = {
  pending: "Pending Review",
  "not-downloaded": "Awaiting PDF",
  downloaded: null,
  rejected: "Rejected",
  "pending-requester-acceptance": "Awaiting Acceptance",
};

function formatPublished(paper: Paper, language: string): string {
  if (paper.publicationDate) {
    const date = new Date(paper.publicationDate);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(date);
    }
  }
  return paper.publicationYear ? String(paper.publicationYear) : "";
}

export function PaperHeader({ paper, title, paperStatus, totalReferenced }: PaperHeaderProps) {
  const { t, language } = useI18n();
  const [showAllAuthors, setShowAllAuthors] = useState(false);
  const authors = [...paper.authors].sort((a, b) => a.position - b.position);
  const visibleAuthors = showAllAuthors ? authors : authors.slice(0, AUTHORS_COLLAPSED);
  const doi = paper.externalIds?.doi ? stripDoiPrefix(paper.externalIds.doi) : undefined;
  const statusLabel = STATUS_LABEL[paperStatus];
  const topPercent = getTopPercent(paper.citationNormalizedPercentile?.value);
  const published = formatPublished(paper, language);

  return (
    <header className="grid gap-3.5" data-testid="paper-header">
      <div className="flex flex-wrap items-center gap-1.5">
        {statusLabel && <Badge variant="secondary">{t(statusLabel)}</Badge>}
        {paper.paperKind && <Badge variant="outline" className="capitalize">{paper.paperKind.replace(/-/g, " ")}</Badge>}
        {paper.publicationYear ? <Badge variant="outline" className="font-mono">{paper.publicationYear}</Badge> : null}
        {isPaperOpenAccess(paper) && (
          <Badge variant="apricot">
            {t("Open Access")}
            {paper.openAccessStatus && paper.openAccessStatus !== "unknown" ? ` · ${paper.openAccessStatus}` : ""}
          </Badge>
        )}
        {paper.journalName && <Badge variant="outline">{paper.journalName}</Badge>}
        {paper.licenseName && <Badge variant="outline">{paper.licenseName}</Badge>}
        {paper.language && <Badge variant="outline">{formatLanguageName(paper.language)}</Badge>}
      </div>

      <h1
        className="font-display text-2xl font-semibold leading-[1.15] tracking-[-0.025em] text-foreground sm:text-[2rem]"
        data-testid="paper-detail-title"
      >
        {title}
      </h1>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.9375rem] text-foreground-2" aria-label={t("Authors")}>
        {visibleAuthors.map((author, index) => (
          <span key={`${author.displayName}-${index}`}>
            {author.displayName}
            {author.isCorresponding ? <sup>*</sup> : null}
            {index < visibleAuthors.length - 1 || authors.length > AUTHORS_COLLAPSED ? "," : ""}
          </span>
        ))}
        {authors.length > AUTHORS_COLLAPSED && (
          <button
            type="button"
            onClick={() => setShowAllAuthors((value) => !value)}
            className="min-h-6 rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {showAllAuthors ? t("Show fewer authors") : t("Show all {{count}} authors", { count: authors.length })}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
        {paper.journalName && <span className="italic">{paper.journalName}</span>}
        {published && <span>{published}</span>}
        {doi && (
          <span className="inline-flex items-center gap-1">
            DOI{" "}
            <a
              href={`https://doi.org/${doi}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-foreground-2 hover:text-primary"
            >
              {doi} <ExternalLink className="h-3 w-3" />
            </a>
            <PaperCopyButton value={doi} label={t("Copy DOI")} />
          </span>
        )}
      </div>

      <StatGrid className="mt-1">
        <StatTile label={t("Citations")} value={<span className="text-primary">{formatNumber(paper.citationCount)}</span>} />
        <StatTile
          label="FWCI"
          value={<span className="text-teal">{paper.fwci !== undefined && paper.fwci !== null ? paper.fwci.toFixed(1) : "—"}</span>}
          hint={paper.fwci !== undefined && paper.fwci !== null ? t("× field average") : undefined}
        />
        <StatTile
          label={t("Citation percentile")}
          value={<span className="text-sage">{topPercent !== undefined ? t("Top {{percent}}%", { percent: topPercent }) : "—"}</span>}
          hint={topPercent !== undefined ? t("same year and field") : undefined}
        />
        <StatTile
          label={t("References")}
          value={<span className="text-apricot">{totalReferenced !== undefined ? formatNumber(totalReferenced) : "—"}</span>}
        />
      </StatGrid>
    </header>
  );
}
