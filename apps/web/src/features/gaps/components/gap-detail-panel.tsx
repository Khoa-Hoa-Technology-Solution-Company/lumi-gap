import { Lightbulb } from "lucide-react";
import type { ResearchGapItem } from "@trend/shared-types";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { GapDetailContent } from "./gap-detail-content";

interface GapDetailPanelProps {
  gap: ResearchGapItem | null;
  onClear: () => void;
  onProjectAction: (gap: ResearchGapItem, mode: "select" | "create") => void;
}

/** Sticky detail panel for the selected gap (wide screens). */
export function GapDetailPanel({ gap, onClear, onProjectAction }: GapDetailPanelProps) {
  const { t } = useI18n();

  return (
    <aside
      aria-label={t("Research Opportunity Detail")}
      className="sticky top-[calc(var(--app-header-height)+16px)] max-h-[calc(100vh-var(--app-header-height)-32px)] min-w-0 self-start"
    >
      <Panel as="div" className="max-h-[inherit] overflow-y-auto p-5" data-testid="gap-detail-panel">
        {gap ? (
          <GapDetailContent
            key={gap.id}
            gap={gap}
            onStatusChanged={onClear}
            onProjectAction={onProjectAction}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <Lightbulb className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="max-w-xs text-sm text-muted-foreground">{t("Select an opportunity to see its evidence, counter-evidence and actions.")}</p>
          </div>
        )}
      </Panel>
    </aside>
  );
}
