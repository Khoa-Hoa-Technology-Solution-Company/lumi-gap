import { useI18n } from "@/i18n";
import { HomeFeaturedPapers } from "./home-featured-papers";
import { HomeFollowedTopics } from "./home-followed-topics";
import { HomeLibraryInsights } from "./home-library-insights";
import { HomeStats } from "./home-stats";
import { HomeTools } from "./home-tools";

/** Workspace body under the search composer: counts and papers on the left, context rail on the right. */
export function HomeDiscovery({ authenticated = false }: { authenticated?: boolean }) {
  const { t } = useI18n();
  return <div className="home-discovery mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]" data-no-i18n>
    <div className="grid min-w-0 content-start gap-5">
      <HomeStats />
      <HomeFeaturedPapers />
    </div>
    <aside className="grid min-w-0 content-start gap-5" aria-label={t("Library context")}>
      {authenticated ? <HomeFollowedTopics /> : null}
      <HomeLibraryInsights />
      <HomeTools />
    </aside>
  </div>;
}
