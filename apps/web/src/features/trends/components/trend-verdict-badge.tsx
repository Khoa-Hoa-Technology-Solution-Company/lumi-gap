import { Link } from "react-router-dom";
import { CircleHelp, CornerRightDown, Equal, Minus, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import type { TrendClassification, TrendConfidence, TrendDataSource, TrendReasonCode, TrendVerdict } from "@trend/shared-types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DOCS_SECTIONS, docsPath } from "@/features/docs";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { formatSigned } from "../../../pages/trends.insights";

type Translate = ReturnType<typeof useI18n>["t"];

/** Icon + text + soft tinted pill per verdict, so the meaning never relies on colour alone. */
const VERDICT_STYLE: Record<TrendVerdict, { icon: LucideIcon; classes: string }> = {
  rising: { icon: TrendingUp, classes: "bg-verdict-rising/10 text-verdict-rising" },
  saturated: { icon: Equal, classes: "bg-verdict-saturated/10 text-verdict-saturated" },
  past_peak: { icon: CornerRightDown, classes: "bg-verdict-past-peak/10 text-verdict-past-peak" },
  declining: { icon: TrendingDown, classes: "bg-verdict-declining/10 text-verdict-declining" },
  stable: { icon: Minus, classes: "bg-verdict-stable/10 text-foreground-2" },
  insufficient: { icon: CircleHelp, classes: "text-verdict-insufficient ring-1 ring-inset ring-verdict-insufficient/45" },
};

export function verdictLabel(verdict: TrendVerdict, t: Translate): string {
  switch (verdict) {
    case "rising": return t("Rising");
    case "saturated": return t("Saturated");
    case "past_peak": return t("Past its peak");
    case "declining": return t("Declining");
    case "stable": return t("Stable");
    default: return t("Insufficient data");
  }
}

export function confidenceLabel(confidence: TrendConfidence, t: Translate): string {
  return confidence === "high" ? t("High confidence") : t("Medium confidence");
}

/** `unit` "period": the verdict was computed on months or quarters (GET /trends/periods). */
export function reasonText(code: TrendReasonCode, t: Translate, unit: "year" | "period" = "year"): string {
  switch (code) {
    case "LOCAL_CORPUS":
      return t("Data comes from the local corpus, so only descriptive figures are shown.");
    case "TOO_FEW_YEARS":
      return unit === "period" ? t("Fewer than 5 complete periods of data.") : t("Fewer than 5 complete years of data.");
    case "TOO_FEW_PAPERS":
      return t("Fewer than 30 papers.");
    case "SIGNIFICANT_INCREASE":
      return unit === "period" ? t("Its share of publications grew clearly over these periods.") : t("Its share of publications grew clearly over the years.");
    case "PLATEAU_AFTER_INCREASE":
      return t("Its share grew over the window but has levelled off near its peak in recent years.");
    case "DECLINE_AFTER_PEAK":
      return t("Its share grew over the window but has since fallen to less than half of its peak.");
    case "SIGNIFICANT_DECREASE":
      return unit === "period" ? t("Its share of publications shrank clearly over these periods.") : t("Its share of publications shrank clearly over the years.");
    default:
      return t("No clear change in its share of publications.");
  }
}

/** Verdict and confidence as one badge. Hover or focus shows the reasons. */
export function TrendVerdictBadge({
  classification,
  size = "md",
  unit = "year",
  showConfidence = size !== "sm",
  className = "",
}: {
  classification: TrendClassification;
  size?: "sm" | "md";
  unit?: "year" | "period";
  /** Appends the confidence to the label; on by default for the medium badge only. */
  showConfidence?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const { icon: Icon, classes } = VERDICT_STYLE[classification.verdict];
  const label = verdictLabel(classification.verdict, t);
  const confidence = showConfidence && classification.confidence ? confidenceLabel(classification.confidence, t) : null;
  const sizing = size === "sm" ? "h-5 gap-1 pl-1.5 pr-2 text-[11.5px]" : "h-[22px] gap-[5px] pl-[7px] pr-[9px] text-xs";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          data-verdict={classification.verdict}
          className={`inline-flex cursor-help items-center whitespace-nowrap rounded-pill font-medium leading-none select-none ${sizing} ${classes} ${className}`}
        >
          <Icon className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          <span>{label}</span>
          {confidence && <span className="opacity-75">· {confidence}</span>}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs space-y-1 p-2.5 text-xs">
        <ul className="list-disc space-y-1 pl-4">
          {classification.reasons.map((code) => (
            <li key={code}>{reasonText(code, t, unit)}</li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}

/** The reasons behind a verdict as visible text (detail page, expanded cards). */
export function TrendReasons({ classification, className = "" }: { classification: TrendClassification; className?: string }) {
  const { t } = useI18n();
  if (classification.reasons.length === 0) return null;
  return (
    <ul className={`space-y-1 text-xs leading-relaxed text-foreground-2 ${className}`}>
      {classification.reasons.map((code) => (
        <li key={code}>{reasonText(code, t)}</li>
      ))}
    </ul>
  );
}

/** Link to a section of the documentation; by default the "decision rules" of the verdict. */
export function TrendHowLink({ section = DOCS_SECTIONS.trendVerdict, anchor = "rules", label, className = "" }: {
  section?: Parameters<typeof docsPath>[0];
  anchor?: string;
  label?: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <Link
      to={docsPath(section, anchor || undefined)}
      onClick={(event) => event.stopPropagation()}
      className={`text-[12px] font-medium text-primary hover:underline ${className}`}
    >
      {label ?? t("How it is calculated")}
    </Link>
  );
}

export function formatRelativeChange(classification: TrendClassification, t: Translate): string | null {
  const value = classification.relativeChangePct;
  if (value === null || !Number.isFinite(value)) return null;
  return t("{{value}}% per year", { value: formatSigned(value, 1) });
}

export function formatDataLine(classification: TrendClassification, source: TrendDataSource | undefined, t: Translate): string {
  const values = { years: classification.yearsUsed, papers: formatNumber(classification.totalPapers) };
  if (source === "openalex") return t("Source: OpenAlex · {{years}} complete years · {{papers}} papers", values);
  if (source === "local") return t("Source: local corpus · {{years}} complete years · {{papers}} papers", values);
  return t("{{years}} complete years · {{papers}} papers", values);
}

/** Primary number (relative change per year) and a one-line data note. */
export function TrendFigures({
  classification,
  source,
  className = "",
}: {
  classification: TrendClassification;
  source?: TrendDataSource;
  className?: string;
}) {
  const { t } = useI18n();
  const relative = formatRelativeChange(classification, t);
  // A saturated or past-peak topic is defined by its recent years: the change over the whole window would read as a rise.
  const recent = classification.recentRelativeChangePct;
  const showRecent = (classification.verdict === "saturated" || classification.verdict === "past_peak") && recent !== null && Number.isFinite(recent);
  return (
    <div className={`space-y-1 ${className}`}>
      {classification.verdict === "insufficient" ? (
        <p className="text-sm font-medium text-verdict-insufficient">{t("Descriptive only: no trend conclusion")}</p>
      ) : showRecent ? (
        <>
          <p className="font-mono text-lg font-medium leading-tight tracking-[-0.02em] text-foreground">
            {t("{{value}}% per year in recent years", { value: formatSigned(recent, 1) })}
          </p>
          {relative && <p className="text-xs text-muted-foreground">{t("{{value}} over the whole window", { value: relative })}</p>}
        </>
      ) : (
        <p className="font-mono text-lg font-medium leading-tight tracking-[-0.02em] text-foreground" title={t("Relative change of the topic's share, per year")}>
          {relative ?? "—"}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{formatDataLine(classification, source, t)}</p>
    </div>
  );
}

/** One plain-language sentence on what a trend means, with a link to the docs for the formulas. */
export function TrendIntro({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <p className={`text-xs leading-relaxed text-muted-foreground ${className}`}>
      {t("A trend means a topic's share of publications rose or fell clearly over recent years. The percentage is the change per year.")}{" "}
      <TrendHowLink className="whitespace-nowrap" />
    </p>
  );
}
