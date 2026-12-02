import { Link } from "react-router-dom";
import type { PaperAiScore } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { DOCS_SECTIONS, docsPath } from "@/features/docs/docs-section-ids";
import { useI18n } from "@/i18n";
import { formatImpactScoreBasis, formatResearchSignalScore } from "./paper-research-signals-section";

const RING_SIZE = 64;
const RING_STROKE = 7;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Single solid arc (no gradient) showing a 0..1 score. */
export function ScoreRing({ score, label }: { score: number; label: string }) {
  const clamped = Math.min(1, Math.max(0, score));
  return (
    <svg
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      role="img"
      aria-label={label}
      className="shrink-0"
    >
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        strokeWidth={RING_STROKE}
        className="stroke-surface-3"
      />
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={`${clamped * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
        transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        className="stroke-primary"
      />
    </svg>
  );
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-foreground-2">{label}</span>
        <span className="font-mono text-muted-foreground">{percent}</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function PaperScoreCard({ aiScore }: { aiScore: PaperAiScore }) {
  const { t, language } = useI18n();
  const overall = Math.round(aiScore.finalScore * 100);
  const bars: Array<{ label: string; value: number | undefined }> = [
    { label: t("Citation percentile"), value: aiScore.citationPercentileScore },
    { label: t("Citation impact"), value: aiScore.citationImpactScore },
    { label: t("FWCI (normalized)"), value: aiScore.fwciScore },
    { label: t("Recency"), value: aiScore.recencyScore },
    { label: t("Metadata quality"), value: aiScore.metadataQualityScore },
  ];
  const computedAt = new Date(aiScore.computedAt);

  return (
    <Panel aria-labelledby="paper-score-title" data-testid="paper-score-card">
      <PanelHeader
        level={3}
        title={<span id="paper-score-title">{t("LumiGap score")}</span>}
        actions={<Badge variant="secondary">{t("Deterministic")}</Badge>}
      />
      <PanelBody className="space-y-4">
        <div className="flex items-center gap-4">
          <ScoreRing score={aiScore.finalScore} label={formatResearchSignalScore(aiScore.finalScore)} />
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-4xl font-medium leading-none tracking-[-0.04em] text-foreground">{overall}</span>
            <span className="font-mono text-xs text-muted-foreground">/ 100</span>
          </div>
        </div>

        <div className="space-y-2.5">
          {bars.map((bar) => bar.value !== undefined && <ScoreBar key={bar.label} label={bar.label} value={bar.value} />)}
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("Metadata-based indicators of impact, recency, and completeness. This is not an AI review or a judgment of scientific correctness.")}
        </p>

        <details className="group text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground-2 hover:text-foreground">
            {t("How this signal is computed")}
          </summary>
          <div className="mt-2 space-y-1.5 rounded-lg bg-surface-2 p-3">
            <p className="font-mono">{t("Model version: {{version}}", { version: aiScore.modelVersion })}</p>
            <p>{t(formatImpactScoreBasis(aiScore.scoreBasis))}</p>
            <p>
              {t("Overall = 0.75 × citation impact + 0.20 × recency + 0.05 × metadata completeness. Citation impact uses the OpenAlex citation percentile and FWCI when available, otherwise citations per year. It does not invoke a generative LLM.")}
            </p>
            {!Number.isNaN(computedAt.getTime()) && (
              <p>{t("Computed {{date}}", { date: new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(computedAt) })}</p>
            )}
            <Link to={docsPath(DOCS_SECTIONS.paperResearchSignal)} className="inline-block font-medium text-primary hover:underline">
              {t("Full formula and worked example")}
            </Link>
          </div>
        </details>
      </PanelBody>
    </Panel>
  );
}
