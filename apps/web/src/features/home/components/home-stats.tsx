import { BookMarked, BookOpen, FileText, FolderKanban, Search, Users } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { useHomeOverview } from "../hooks/use-home-overview";

/** Colour-blocked counts from the home overview: workspace counts when signed in, library counts otherwise. */
export function HomeStats() {
  const { t } = useI18n();
  const query = useHomeOverview();
  const data = query.data;
  if (query.isLoading) return <div role="status" aria-label={t("Loading library trends")} className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-[76px] rounded-xl" />)}</div>;
  if (!data) return null;

  const workspace = data.workspace;
  return <StatGrid>
    <StatTile tone="primary" icon={<BookOpen aria-hidden="true" />} label={t("Papers in library")} value={formatNumber(data.summary.totalPapers)} />
    {workspace
      ? <>
        <StatTile tone="teal" icon={<BookMarked aria-hidden="true" />} label={t("Saved papers")} value={formatNumber(workspace.bookmarkCount)} />
        <StatTile tone="sage" icon={<FileText aria-hidden="true" />} label={t("Reports")} value={formatNumber(workspace.reportCount)} />
        <StatTile tone="apricot" icon={<FolderKanban aria-hidden="true" />} label={t("Projects")} value={formatNumber(workspace.projectCount)} />
      </>
      : <>
        <StatTile tone="teal" icon={<Search aria-hidden="true" />} label={t("Searches run")} value={formatNumber(data.summary.totalSearches)} />
        <StatTile tone="sage" icon={<Users aria-hidden="true" />} label={t("Researchers")} value={formatNumber(data.summary.uniqueUsers)} />
        <StatTile tone="apricot" icon={<FileText aria-hidden="true" />} label={t("Papers in {{from}}–{{to}}", { from: data.trends.yearFrom, to: data.trends.yearTo })} value={formatNumber(data.trends.totalPapersInWindow)} />
      </>}
  </StatGrid>;
}
