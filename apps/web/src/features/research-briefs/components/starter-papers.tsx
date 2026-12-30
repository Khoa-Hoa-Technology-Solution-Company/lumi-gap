import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import type { ResearchBrief, ResearchBriefSeedFallbackReason, ResearchBriefSeedRole } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { LENS_KEYS } from "@/features/trends/coverage-format";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { isBriefBusy, useRequestBriefSeeds } from "../hooks/use-research-briefs";

/** "disabled" has no text: it is a system setting, not something the reader can act on. */
const FALLBACK_KEYS: Partial<Record<ResearchBriefSeedFallbackReason, string>> = {
  openalex_unavailable: "Starter papers reason unavailable",
  openalex_budget_exhausted: "Starter papers reason budget",
  no_match: "Starter papers reason no match",
};

const ROLE_KEYS: Record<ResearchBriefSeedRole, string> = {
  ...LENS_KEYS,
  overview: "Starter paper overview",
  topic: "Starter paper represents topic",
  recent: "Starter paper recent",
};
const doesStudyKind = (role: ResearchBriefSeedRole | null) => role !== null && role in LENS_KEYS;

/** Where the listed papers come from, in one or two sentences; empty for briefs older than the selection. */
function useSourceNote(brief: ResearchBrief): string {
  const { t, language } = useI18n();
  const source = brief.seedSource;
  const empty = brief.seedPapers.length === 0;
  if (!source) return "";
  if (source.origin === "corpus") {
    const reason = source.fallbackReason ? FALLBACK_KEYS[source.fallbackReason] : undefined;
    return [reason ? t(reason) : "", empty ? "" : t("Starter papers from corpus")].filter(Boolean).join(" ");
  }
  if (empty) return "";
  if (source.origin === "user") return t("Starter papers from user");
  const chosen = brief.seedPapers.filter((paper) => paper.chosenAs !== null && paper.chosenAs !== "overview");
  const hasOverview = brief.seedPapers.some((paper) => paper.chosenAs === "overview");
  const counted = t("Starter papers from openalex", {
    count: chosen.length,
    total: (source.eligiblePapers ?? chosen.length).toLocaleString(language),
    from: source.yearFrom ?? "",
    to: source.yearTo ?? "",
  });
  const lensMissing = brief.directionKind !== null && !chosen.some((paper) => doesStudyKind(paper.chosenAs));
  return [
    counted,
    hasOverview ? t("Starter papers overview note") : "",
    lensMissing ? t("Starter papers no lens match", { lens: t(LENS_KEYS[brief.directionKind!]) }) : "",
  ].filter(Boolean).join(" ");
}

/** The brief's starting papers, chosen on OpenAlex by a worker after the brief is created. */
export function StarterPapers({ brief }: { brief: ResearchBrief }) {
  const { t } = useI18n();
  const request = useRequestBriefSeeds(brief.id);
  const [requestFailed, setRequestFailed] = useState(false);
  const note = useSourceNote(brief);
  const { seedsStatus: status, seedPapers: papers, seedSource: source } = brief;
  const pending = status === "queued" || status === "running";
  const failed = status === "failed";
  const outage = source?.origin === "corpus" && (source.fallbackReason === "openalex_unavailable" || source.fallbackReason === "openalex_budget_exhausted");
  const empty = papers.length === 0;
  // After "no match" or with OpenAlex turned off, asking again would give the same answer.
  const canRequest = brief.status === "DRAFT" && !pending && (failed || status === "idle" || outage || (empty && source?.origin !== "corpus"));
  const run = () => {
    setRequestFailed(false);
    request.mutate(undefined, { onError: () => setRequestFailed(true) });
  };

  return (
    <section aria-labelledby="brief-starter-papers" className="space-y-2" data-seeds-status={status}>
      <h3 id="brief-starter-papers" className="text-sm font-semibold text-foreground">{t("Starter papers")}</h3>
      {pending && (
        <p role="status" className="flex items-center gap-2 text-sm text-foreground-2">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Starter papers choosing")}
        </p>
      )}
      {failed && brief.status === "DRAFT" && <p role="alert" className="text-sm text-destructive">{empty ? t("Starter papers failed") : t("Starter papers failed kept")}</p>}
      {note && !pending && <p className="text-xs leading-relaxed text-foreground-2">{note}</p>}
      {empty && !pending && (
        <p className="text-sm text-foreground-2">
          {(!failed || brief.status !== "DRAFT") && <>{t("Starter papers none")}{" "}</>}
          <Link className="font-medium text-primary hover:underline" to={`/home?q=${encodeURIComponent(brief.topicName)}`}>{t("Search papers for this topic")}</Link>
        </p>
      )}
      {!empty && (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {papers.map((paper) => (
            <li key={paper.id} className="space-y-1 px-3 py-2" data-chosen-as={paper.chosenAs ?? undefined}>
              <Link to={`/papers/${paper.id}`} className="block break-words font-medium text-primary hover:underline">{paper.title}</Link>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {paper.chosenAs && (
                  <span className={cn("rounded-pill px-2 py-0.5 font-medium", doesStudyKind(paper.chosenAs) ? "bg-primary-soft text-primary" : "bg-surface-3 text-foreground-2")}>
                    {t(ROLE_KEYS[paper.chosenAs])}
                  </span>
                )}
                {paper.addedByUser && <span className="rounded-pill bg-surface-3 px-2 py-0.5 font-medium text-foreground-2">{t("Starter paper added by user")}</span>}
                <span>{paper.publicationYear ?? "—"} · {t("{{count}} citations", { count: paper.citationCount })}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {canRequest && (
        <Button type="button" size="sm" variant="outline" onClick={run} disabled={request.isPending || isBriefBusy(brief)}>
          {request.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
          {failed || outage ? t("Retry") : t("Starter papers get")}
        </Button>
      )}
      {requestFailed && <p role="alert" className="text-sm text-destructive">{t("Starter papers request failed")}</p>}
    </section>
  );
}
