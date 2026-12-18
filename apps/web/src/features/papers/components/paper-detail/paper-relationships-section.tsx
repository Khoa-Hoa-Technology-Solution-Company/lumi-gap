import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { AddToProjectDropdown } from "@/features/projects/components/add-to-project-dropdown";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import type { Paper, PaperRef } from "@trend/shared-types";
import { stripDoiPrefix, stripOpenAlexPrefix } from "./paper-detail-utils";

type RelatedItem = PaperRef | Paper | (Paper & { score?: number });

export function formatIndexedCitationCoverage(
  inCorpus: number,
  totalReferenced?: number,
): string {
  if (totalReferenced === undefined || totalReferenced === null || totalReferenced <= 0) {
    return "OpenAlex did not provide a reference count for this work.";
  }

  const pct = Math.round((inCorpus / totalReferenced) * 100);
  return `${inCorpus} of ${totalReferenced} citations indexed (${pct}%)`;
}

interface LoadState {
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}

/** Loading / error / empty / list states shared by every relationship block. */
function BlockBody({
  isLoading,
  isError,
  onRetry,
  loadingLabel,
  errorLabel,
  emptyLabel,
  items,
  showSemanticSimilarity,
}: LoadState & {
  loadingLabel: string;
  errorLabel: string;
  emptyLabel: string;
  items: RelatedItem[];
  showSemanticSimilarity?: boolean;
}) {
  const { t } = useI18n();

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-4 text-xs font-medium text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        {loadingLabel}
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/10 p-3.5 text-xs text-destructive">
        <span>{errorLabel}</span>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw /> {t("Try again")}
          </Button>
        )}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  return (
    <ol className="divide-y divide-border">
      {items.map((item) => (
        <PaperReferenceRow key={item.id} paper={item} showSemanticSimilarity={showSemanticSimilarity} />
      ))}
    </ol>
  );
}

function BlockPanel({ title, description, actions, children }: { title: string; description: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Panel>
      <PanelHeader title={title} description={description} actions={actions} />
      <PanelBody>{children}</PanelBody>
    </Panel>
  );
}

/** "Cited by": the page does not load citing papers, so show the count and point to OpenAlex. */
export function PaperCitedByPanel({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const openAlexId = paper.externalIds?.openalexId ? stripOpenAlexPrefix(paper.externalIds.openalexId) : undefined;

  return (
    <BlockPanel
      title={t("Cited by")}
      description={t("Works that cite this paper.")}
      actions={<Badge variant="soft" className="font-mono">{formatNumber(paper.citationCount)}</Badge>}
    >
      <div className="space-y-3 rounded-lg bg-surface-2 p-4 text-sm text-foreground-2">
        <p>{t("{{count}} works cite this paper according to OpenAlex. LumiGap does not list the citing papers yet.", { count: formatNumber(paper.citationCount) })}</p>
        {openAlexId && (
          <Button asChild variant="outline" size="sm">
            <a href={`https://openalex.org/works?filter=cites:${encodeURIComponent(openAlexId)}`} target="_blank" rel="noopener noreferrer">
              {t("See citing works on OpenAlex")} <ExternalLink />
            </a>
          </Button>
        )}
      </div>
    </BlockPanel>
  );
}

/** Works cited by this paper that are indexed in LumiGap. */
export function PaperReferencesPanel({
  references,
  totalReferenced,
  inCorpus,
  isLoading,
  isError,
  onRetry,
}: LoadState & {
  references?: RelatedItem[];
  totalReferenced?: number;
  inCorpus?: number;
}) {
  const { t } = useI18n();
  const hasTotal = totalReferenced !== undefined && totalReferenced !== null && totalReferenced > 0;
  const inCorpusCount = inCorpus ?? (references ? references.length : 0);

  return (
    <BlockPanel
      title={t("Cited papers indexed in LumiGap")}
      description={t("These are works cited by this paper. Only papers already indexed in LumiGap can be opened here.")}
      actions={hasTotal ? (
        <Badge variant="secondary">{formatIndexedCitationCoverage(inCorpusCount, totalReferenced)}</Badge>
      ) : (
        <span className="text-xs italic text-muted-foreground">{t("OpenAlex did not provide a reference count for this work.")}</span>
      )}
    >
      <BlockBody
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        loadingLabel={t("Loading cited papers...")}
        errorLabel={t("Failed to load references.")}
        emptyLabel={hasTotal
          ? t("This work cites {{count}} papers, but none are currently indexed in LumiGap.", { count: totalReferenced })
          : t("No cited paper references supplied for this work.")}
        items={references ?? []}
      />
    </BlockPanel>
  );
}

export interface PaperRelatedPanelProps {
  openAlexRelatedResponse?: {
    relatedWorks?: RelatedItem[];
    totalRelated?: number;
    inCorpus?: number;
  };
  isOpenAlexRelatedLoading?: boolean;
  isOpenAlexRelatedError?: boolean;
  onRetryOpenAlexRelated?: () => void;
  relatedPapers?: RelatedItem[];
  isRelatedLoading?: boolean;
  isRelatedError?: boolean;
  onRetryRelated?: () => void;
}

/** OpenAlex related works and LumiGap's semantically similar papers. */
export function PaperRelatedPanel({
  openAlexRelatedResponse,
  isOpenAlexRelatedLoading,
  isOpenAlexRelatedError,
  onRetryOpenAlexRelated,
  relatedPapers,
  isRelatedLoading,
  isRelatedError,
  onRetryRelated,
}: PaperRelatedPanelProps) {
  const { t } = useI18n();
  const works = openAlexRelatedResponse?.relatedWorks ?? [];
  const totalRelated = openAlexRelatedResponse?.totalRelated;

  return (
    <div className="space-y-5">
      <BlockPanel
        title={t("OpenAlex related works")}
        description={t("OpenAlex identifies these works as related through its scholarly graph. They are not necessarily cited by this paper.")}
        actions={totalRelated !== undefined ? (
          <Badge variant="secondary">
            {t("{{indexed}} of {{total}} in LumiGap", { indexed: openAlexRelatedResponse?.inCorpus ?? works.length, total: totalRelated })}
          </Badge>
        ) : undefined}
      >
        <BlockBody
          isLoading={isOpenAlexRelatedLoading}
          isError={isOpenAlexRelatedError}
          onRetry={onRetryOpenAlexRelated}
          loadingLabel={t("Loading OpenAlex related works...")}
          errorLabel={t("Failed to load OpenAlex related works.")}
          emptyLabel={t("OpenAlex has not supplied related-work links for this paper.")}
          items={works}
        />
      </BlockPanel>

      <BlockPanel
        title={t("Semantically similar papers")}
        description={t("LumiGap matches title and abstract meaning. This is independent of citations and OpenAlex relations.")}
      >
        <BlockBody
          isLoading={isRelatedLoading}
          isError={isRelatedError}
          onRetry={onRetryRelated}
          loadingLabel={t("Finding semantically similar papers...")}
          errorLabel={t("Failed to search for semantically similar papers.")}
          emptyLabel={t("No semantically similar papers found in the corpus.")}
          items={relatedPapers ?? []}
          showSemanticSimilarity
        />
      </BlockPanel>
    </div>
  );
}

function PaperReferenceRow({
  paper,
  showSemanticSimilarity,
}: {
  paper: RelatedItem;
  showSemanticSimilarity?: boolean;
}) {
  const { t } = useI18n();
  const authorSummary =
    paper.authors && paper.authors.length > 0
      ? paper.authors.slice(0, 3).map((a) => a.displayName).join(", ") +
        (paper.authors.length > 3 ? " et al." : "")
      : t("Unknown authors");

  // DOI is on `doi` for a PaperRef and on `externalIds.doi` for a Paper.
  const doi = "doi" in paper && paper.doi ? paper.doi : "externalIds" in paper ? paper.externalIds?.doi : undefined;
  const journalName = "journalName" in paper ? paper.journalName : undefined;

  return (
    <li className="space-y-1 py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <Link
          to={`/papers/${paper.id}`}
          className="line-clamp-2 flex-1 text-sm font-medium leading-snug text-foreground hover:text-primary"
        >
          {paper.title}
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {showSemanticSimilarity && <Badge variant="teal" className="text-[10px]">{t("Semantic similarity")}</Badge>}
          {paper.id && <AddToProjectDropdown paperId={paper.id} paper={paper} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{authorSummary}</span>
        {paper.publicationYear && <span>• {paper.publicationYear}</span>}
        {journalName && <span>• {journalName}</span>}
      </div>

      {doi && (
        <a
          href={doi.startsWith("http") ? doi : `https://doi.org/${doi}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-primary"
        >
          DOI: {stripDoiPrefix(doi)}
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </li>
  );
}
