import { ChevronDown, ChevronUp, Star } from "lucide-react";
import type { ResearchGapItem } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ClosureStatusBadge } from "@/features/gap-closure";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { gapStrength } from "../gap-presentation";

interface GapListRowProps {
  gap: ResearchGapItem;
  rank: number;
  selected: boolean;
  onSelect: (gap: ResearchGapItem) => void;
  isShortlisted: boolean;
  onToggleShortlist: (gap: ResearchGapItem) => void;
  showReorderButtons: boolean;
  onMoveUp: (gapId: string) => void;
  onMoveDown: (gapId: string) => void;
  isFirst: boolean;
  isLast: boolean;
}

/** One opportunity in the workspace list: title, evidence count, confidence and status pills. */
export function GapListRow({
  gap,
  rank,
  selected,
  onSelect,
  isShortlisted,
  onToggleShortlist,
  showReorderButtons,
  onMoveUp,
  onMoveDown,
  isFirst,
  isLast,
}: GapListRowProps) {
  const { t } = useI18n();
  const strength = gapStrength(gap.evidenceStatus);

  return (
    <li data-testid="gap-row" className={cn("flex items-stretch gap-1 transition-colors", selected ? "bg-primary-soft" : "hover:bg-surface-2")}>
      <button
        type="button"
        onClick={() => onSelect(gap)}
        aria-current={selected ? "true" : undefined}
        className="flex min-h-14 min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
      >
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-3 font-mono text-[11px] text-muted-foreground">
          {String(rank).padStart(2, "0")}
        </span>
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block font-display text-sm font-semibold leading-snug tracking-[-0.01em] text-foreground [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
            {gap.title}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{gap.topic}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
            <span>
              <span className="font-mono text-foreground">{gap.evidencePapers.length}</span> {t("evidence")}
            </span>
            <span>
              <span className="font-mono text-foreground">{Math.round(gap.confidence * 100)}%</span> {t("confidence")}
            </span>
            <Badge variant={strength.variant} title={t(strength.tooltip)} className="px-2 py-0 text-[11px]">{t(strength.label)}</Badge>
            {gap.possibleCounterPapers?.length ? (
              <Badge variant="apricot" title={t("Found automatically: these corpus papers are close to this gap and may already answer it. Read them before relying on the gap.")} className="px-2 py-0 text-[11px]">
                {t("May already be answered ({{count}})", { count: gap.possibleCounterPapers.length })}
              </Badge>
            ) : null}
            {gap.status !== "active" ? <Badge variant="outline" className="px-2 py-0 text-[11px]">{t(gap.status)}</Badge> : null}
            {gap.closureStatus && gap.closureStatus !== "NOT_CHECKED" ? <ClosureStatusBadge status={gap.closureStatus} bound={gap.latestClosureCheck?.bound} /> : null}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-start gap-0.5 py-2 pr-2">
        {showReorderButtons && (
          <div className="flex flex-col">
            <Button size="icon" variant="ghost" disabled={isFirst} onClick={() => onMoveUp(gap.id)} className="size-6" title={t("Move Up")} aria-label={t("Move Up")}>
              <ChevronUp className="size-3.5" />
            </Button>
            <Button size="icon" variant="ghost" disabled={isLast} onClick={() => onMoveDown(gap.id)} className="size-6" title={t("Move Down")} aria-label={t("Move Down")}>
              <ChevronDown className="size-3.5" />
            </Button>
          </div>
        )}
        <Button
          size="icon"
          variant="ghost"
          onClick={() => onToggleShortlist(gap)}
          aria-pressed={isShortlisted}
          className="size-10 lg:size-8"
          title={isShortlisted ? t("Remove from saved shortlist") : t("Save to shortlist on this device")}
          aria-label={isShortlisted ? t("Remove from saved shortlist") : t("Save to shortlist on this device")}
        >
          <Star className={cn("size-4", isShortlisted ? "fill-apricot text-apricot" : "text-muted-foreground")} />
        </Button>
      </div>
    </li>
  );
}
