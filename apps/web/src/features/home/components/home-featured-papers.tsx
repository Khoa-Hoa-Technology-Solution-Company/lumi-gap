import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PaperCard } from "@/components/paper-card";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useHomeFeaturedPapers } from "../hooks/use-home-featured-papers";
import { homePaperKeywords, LITERATURE_PATH } from "../utils/home-search";

const VISIBLE_PAPERS = 6;

/** Most cited recent papers from the library, as paper rows. */
export function HomeFeaturedPapers() {
  const { t } = useI18n();
  const year = new Date().getFullYear();
  const query = useHomeFeaturedPapers();
  const papers = (query.data?.papers ?? []).slice(0, VISIBLE_PAPERS);

  return <Panel id="home-workflow" aria-labelledby="home-featured-heading">
    <PanelHeader
      title={<span id="home-featured-heading">{t("Most cited papers")}</span>}
      description={t("LumiGap library · {{from}}–{{to}}", { from: year - 1, to: year })}
      actions={<Link to={`${LITERATURE_PATH}?sort=citations`} className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">{t("Browse literature")}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
    />
    <div className="px-2 pb-2">
      {query.isLoading ? <div className="grid gap-1" role="status" aria-label={t("Loading featured papers")}>{[0, 1, 2].map((item) => <div key={item} className="grid gap-2 px-3 py-3.5"><Skeleton className="h-5 w-4/5" /><Skeleton className="h-4 w-1/2" /></div>)}</div>
        : !papers.length ? <div className="home-featured-empty grid justify-items-start gap-2 px-3 py-6 text-sm text-muted-foreground">
          <p>{t(query.isError ? "Featured papers are temporarily unavailable." : "Your next read will appear as the library grows.")}</p>
          {query.isError
            ? <Button variant="link" className="h-auto p-0" onClick={() => { void query.refetch(); }}>{t("Reload featured papers")}<ArrowRight aria-hidden="true" /></Button>
            : <Link to={LITERATURE_PATH} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{t("Browse literature")}<ArrowRight className="size-3.5" aria-hidden="true" /></Link>}
        </div>
        : <ul className="grid gap-0.5" aria-label={t("Featured papers")}>
          {papers.map((paper) => <li key={paper.id}>
            <PaperCard
              id={encodeURIComponent(paper.id)}
              title={paper.title}
              authors={paper.authors.slice(0, 3).map((author) => author.displayName).join(", ") || t("Authors unavailable")}
              journal={paper.journalName ?? paper.primaryProvider}
              abstract={paper.abstractText ?? ""}
              score="N/A"
              keywords={homePaperKeywords(paper.keywords)}
              publicationYear={paper.publicationYear}
              citationCount={paper.citationCount}
              openAccessUrl={paper.openAccessUrl}
              searchMode="keyword"
            />
          </li>)}
        </ul>}
    </div>
  </Panel>;
}
