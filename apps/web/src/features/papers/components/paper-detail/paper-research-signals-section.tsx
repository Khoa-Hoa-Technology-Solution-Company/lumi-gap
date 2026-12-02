import { Coins, Gift, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { AiEvaluation } from "@/components/ai-evaluation";
import { useI18n } from "@/i18n";
import { PaperReadingContextCard } from "./paper-reading-context-card";
import type { Paper, PaperAiScore } from "@trend/shared-types";

export interface PaperResearchSignalsSectionProps {
  paper: Paper;
  currentUser?: { id: string; role?: string } | null;
}

export function formatImpactScoreBasis(basis: PaperAiScore["scoreBasis"]): string {
  switch (basis) {
    case "openalex-percentile-fwci":
      return "OpenAlex citation percentile and FWCI";
    case "openalex-fwci":
      return "OpenAlex FWCI normalized by field";
    case "citations-per-year-fallback":
      return "Citations per year fallback";
    default:
      return "Citation impact normalization";
  }
}

/**
 * The upload completeness check (paper-quality.ts on the backend) only runs when a
 * user uploads a paper. Synced OpenAlex/arXiv papers keep the DB defaults
 * (score 0, tier "Invalid"), so showing the card for them would be misleading.
 */
export function isUserUploadedPaper(paper: Pick<Paper, "primaryProvider">): boolean {
  return paper.primaryProvider === "user";
}

/** Component scores and their raw maxima (they sum to 95; the total is normalized to 100). */
export const UPLOAD_COMPLETENESS_COMPONENTS = [
  { key: "metadataScore", label: "Required metadata", max: 15 },
  { key: "sourceScore", label: "Source and DOI", max: 15 },
  { key: "duplicateScore", label: "Duplicate check", max: 20 },
  { key: "relevanceScore", label: "Topic classification", max: 15 },
  { key: "prestigeScore", label: "Publication type", max: 15 },
  { key: "utilityScore", label: "Methods, data or code described", max: 15 },
] as const satisfies ReadonlyArray<{ key: keyof Paper; label: string; max: number }>;

export function formatResearchSignalScore(finalScore: number): string {
  return `${Math.round(finalScore * 100)} / 100`;
}

/** Overview extras: where the paper sits in its topic, upload completeness, and the advisory AI review. */
export function PaperResearchSignalsSection({
  paper,
  currentUser,
}: PaperResearchSignalsSectionProps) {
  return (
    <div className="space-y-5">
      <PaperReadingContextCard paperId={paper.id} />
      {isUserUploadedPaper(paper) && <UploadCompletenessCard paper={paper} />}
      <AiAbstractReviewCard paper={paper} currentUser={currentUser} />
    </div>
  );
}

function UploadCompletenessCard({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const qualityScore = paper.qualityScore;

  return (
    <Panel aria-labelledby="paper-upload-completeness-title">
      <PanelHeader
        title={<span id="paper-upload-completeness-title">{t("Upload data completeness")}</span>}
        description={t("Checks how complete the uploaded metadata is (fields, DOI or source, duplicates, classification). It sets credit cost and reward; it does not judge scientific quality.")}
        actions={
          <>
            {paper.qualityTierName && <Badge variant="secondary">{t("Tier: {{tier}}", { tier: paper.qualityTierName })}</Badge>}
            {qualityScore !== undefined && qualityScore !== null && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2.5 py-1 font-mono text-sm font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-sage" />
                {Math.round(qualityScore)} / 100
              </span>
            )}
          </>
        }
      />
      <PanelBody className="space-y-4">
        <dl className="grid gap-2 sm:grid-cols-2">
          {UPLOAD_COMPLETENESS_COMPONENTS.map(({ key, label, max }) => (
            <div key={key} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <dt className="text-xs font-medium text-foreground-2">{t(label)}</dt>
              <dd className="font-mono text-xs font-medium text-foreground">
                {paper[key] ?? 0} / {max}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-4 text-xs text-foreground-2">
          {paper.downloadCost !== undefined && paper.downloadCost !== null && (
            <span className="flex items-center gap-1">
              <Coins className="h-3.5 w-3.5 text-apricot" />
              {t("Download cost:")} <strong>{t("{{count}} credits", { count: paper.downloadCost })}</strong>
            </span>
          )}
          {paper.uploadCreditReward !== undefined && paper.uploadCreditReward > 0 && (
            <span className="flex items-center gap-1 text-sage">
              <Gift className="h-3.5 w-3.5" />
              {t("Uploader reward:")} <strong>{t("+{{count}} credits", { count: paper.uploadCreditReward })}</strong>
            </span>
          )}
        </div>
      </PanelBody>
    </Panel>
  );
}

function AiAbstractReviewCard({
  paper,
  currentUser,
}: {
  paper: Paper;
  currentUser?: { id: string } | null;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="paper-ai-review-title" className="min-w-0 space-y-4 rounded-xl bg-teal-soft/50 p-5">
      <div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 id="paper-ai-review-title" className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
            {t("AI abstract review")}
          </h2>
          <Badge variant="teal">{t("Advisory LLM")}</Badge>
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {t("Generated from the title and abstract only. It does not change indexing, approval, credits, or quality tier.")}
        </p>
      </div>

      <AiEvaluation
        targetKind="paper"
        targetId={paper.id}
        className="max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 dark:max-sm:bg-transparent"
        enabled={Boolean(currentUser && paper.abstractText?.trim())}
        disabledHint={
          currentUser
            ? t("This paper does not have an abstract for AI evaluation")
            : t("Sign in to request an abstract-only AI evaluation")
        }
      />
    </section>
  );
}
