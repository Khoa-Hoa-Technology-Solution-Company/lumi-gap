import { Link } from "react-router-dom";
import type { ProjectGapDiscoveryOverview } from "@trend/shared-types";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { researchApi } from "../api/project-research.api";
import { useResearchResource } from "../hooks/use-project-research";

/** Read-only summary of the gap analysis run on the research brief this project was created from. */
export function BriefGapAnalysisCard({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  // Same query key as ProjectGapDiscovery, so the cache is shared and no extra request is made.
  const overview = useResearchResource<ProjectGapDiscoveryOverview>(
    projectId,
    ["discovery"],
    () => researchApi.discovery(projectId),
    true,
    (data) => data?.latestAnalysis?.status === "queued" || data?.latestAnalysis?.status === "analyzing",
  );
  const analysis = overview.data?.briefAnalysis;
  if (overview.isLoading || overview.isError || !analysis) return null;

  return (
    <Panel aria-labelledby="brief-gap-analysis-heading" className="space-y-3 p-4 sm:p-5">
      <h3 id="brief-gap-analysis-heading" className="font-display text-base font-semibold text-foreground">{t("Gap analysis from the research brief")}</h3>
      <p className="text-xs text-muted-foreground">{t("This analysis was run before the project existed. It is shown here read only and was not re-run or charged again.")}</p>
      <dl className="space-y-1 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <dt className="text-muted-foreground">{t("Topic")}</dt>
          <dd className="font-medium text-foreground">{analysis.topic}</dd>
        </div>
        {analysis.researchQuestion && (
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-muted-foreground">{t("Research question")}</dt>
            <dd className="font-medium text-foreground">{analysis.researchQuestion}</dd>
          </div>
        )}
      </dl>
      <p className="text-sm text-foreground-2">
        {t("{{included}} of {{total}} evidence papers are included in this project", { included: analysis.includedPaperCount, total: analysis.evidencePaperCount })}
      </p>
      {analysis.status !== "ready" ? (
        <p className="text-sm text-foreground-2">{t("The brief's gap analysis is not ready yet.")}</p>
      ) : analysis.gaps.length === 0 ? (
        <p className="text-sm text-foreground-2">{t("The analysis found no gaps.")}</p>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {analysis.gaps.map((gap) => (
            <li key={gap.id}>
              <Link className="text-primary hover:underline" to={`/research-gaps?gap=${encodeURIComponent(gap.id)}`}>{gap.title}</Link>
            </li>
          ))}
        </ul>
      )}
      <Link className="inline-block text-sm font-medium text-primary hover:underline" to={`/research-briefs/${encodeURIComponent(analysis.briefId)}`}>{t("Open the research brief")}</Link>
    </Panel>
  );
}
