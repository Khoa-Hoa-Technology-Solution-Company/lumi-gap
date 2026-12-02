import type { ResearchGapItem } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils/format";

/** Says how many corpus papers the probe counts were taken over; gaps saved before that was recorded say so. */
export function GapScopeNote({ evidenceScopeSize }: { evidenceScopeSize?: number }) {
  const { t } = useI18n();
  return (
    <p className="text-[10px] text-slate-500 dark:text-slate-400">
      {evidenceScopeSize !== undefined
        ? t("Counted over {{count}} corpus papers", { count: formatNumber(evidenceScopeSize) })
        : t("Counting scope not recorded (gap created before this update)")}
    </p>
  );
}

/** Probability with three decimals; very small values read "< 0.001". */
function formatPValue(p: number): string {
  return p < 0.001 ? "< 0.001" : `= ${p.toFixed(3)}`;
}

/** Expected count with one decimal below 1,000, as a rounded integer above. */
function formatExpected(expected: number): string {
  return expected >= 1000 ? formatNumber(Math.round(expected)) : expected.toFixed(1);
}

/**
 * Observed vs expected papers at the intersection and what the number means: the under-explored signal ranks gaps,
 * it does not decide that one is open (the closure check does).
 */
export function GapSignalNote({
  intersectionCount = 0,
  underExplored,
}: {
  intersectionCount?: number;
  underExplored?: ResearchGapItem["underExplored"];
}) {
  const { t } = useI18n();
  if (!underExplored) return null;
  const values = {
    count: formatNumber(intersectionCount),
    expected: formatExpected(underExplored.expected),
    ratio: underExplored.ratio.toFixed(2),
    p: formatPValue(underExplored.pValue),
  };
  return (
    <div className="space-y-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
      <p>
        {intersectionCount === 1
          ? t("{{count}} paper where {{expected}} would be expected (ratio {{ratio}}, p {{p}})", values)
          : t("{{count}} papers where {{expected}} would be expected (ratio {{ratio}}, p {{p}})", values)}
      </p>
      {underExplored.global && (
        <p>
          {t("OpenAlex: ratio {{ratio}}, p {{p}}", { ratio: underExplored.global.ratio.toFixed(2), p: formatPValue(underExplored.global.pValue) })}
        </p>
      )}
      {underExplored.vetoedByGlobal && (
        <p className="font-medium text-amber-700 dark:text-amber-400">
          {t("Rare in this corpus, but OpenAlex finds the intersection well covered, so it is not marked under-explored.")}
        </p>
      )}
      <p className="text-[10px] italic text-slate-500 dark:text-slate-400">
        {t("A ranking signal, not proof. Run a closure check to decide whether the gap is open.")}
      </p>
    </div>
  );
}
