import { Check, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import type { ResearchBrief, ResearchBriefNearestPaper } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAddBriefPaper } from "../hooks/use-research-briefs";

/** The API refuses more. */
const MAX_BRIEF_PAPERS = 10;

/** Papers on OpenAlex closest to one question, to read before choosing it. Null: the search could not run. */
export function NearestPapers({ brief, papers }: { brief: ResearchBrief; papers: ResearchBriefNearestPaper[] | null }) {
  const { t } = useI18n();
  const add = useAddBriefPaper(brief.id);
  const seedsPending = brief.seedsStatus === "queued" || brief.seedsStatus === "running";
  const full = brief.seedPapers.length >= MAX_BRIEF_PAPERS;
  const isListed = (paper: ResearchBriefNearestPaper) => brief.seedPapers.some((seed) => seed.openalexId === paper.openalexId || (paper.doi !== null && seed.doi === paper.doi));
  const run = (openalexId: string) =>
    add.mutate({ openalexId }, { onSuccess: () => toast.success(t("Brief nearest added")), onError: () => toast.error(t("Brief nearest add failed")) });

  return (
    <div data-nearest>
      <p className="font-semibold">{t("Brief nearest papers")}</p>
      {papers === null && <p className="mt-1">{t("Brief nearest unavailable")}</p>}
      {papers?.length === 0 && <p className="mt-1">{t("Brief nearest none")}</p>}
      {papers && papers.length > 0 && (
        <>
          <p className="mt-1 text-muted-foreground">{t("Brief nearest note")}</p>
          <ul className="mt-2 space-y-2">
            {papers.map((paper) => {
              const adding = add.isPending && add.variables?.openalexId === paper.openalexId;
              return (
                <li key={paper.openalexId} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1 basis-56">
                    <a href={`https://openalex.org/${paper.openalexId}`} target="_blank" rel="noopener noreferrer" className="break-words font-medium text-primary hover:underline">
                      <span data-no-i18n>{paper.title}</span>
                      <ExternalLink className="ml-1 inline size-3" aria-hidden="true" />
                      <span className="sr-only"> {t("Brief nearest opens OpenAlex")}</span>
                    </a>
                    <p className="text-muted-foreground">{paper.publicationYear ?? "—"} · {t("{{count}} citations", { count: paper.citationCount })}</p>
                  </div>
                  {isListed(paper) ? (
                    <span className="inline-flex items-center gap-1 py-1 text-foreground-2"><Check className="size-3.5" aria-hidden="true" />{t("Brief nearest listed")}</span>
                  ) : brief.status === "DRAFT" && (
                    <Button type="button" size="sm" variant="outline" disabled={add.isPending || seedsPending || full} onClick={() => run(paper.openalexId)}>
                      {adding ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                      {t("Brief nearest add")}<span className="sr-only">: {paper.title}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {full && brief.status === "DRAFT" && papers.some((paper) => !isListed(paper)) && <p className="mt-1">{t("Brief nearest full", { max: MAX_BRIEF_PAPERS })}</p>}
        </>
      )}
    </div>
  );
}
