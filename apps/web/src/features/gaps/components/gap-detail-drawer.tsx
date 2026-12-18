import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ResearchGapItem } from "@trend/shared-types";
import { ResearchGapDrawer } from "@/features/projects/components/research-gap-drawer";
import { useI18n } from "@/i18n";
import { GapDetailContent } from "./gap-detail-content";

interface GapDetailDrawerProps {
  onProjectAction?: (gap: ResearchGapItem, mode: "select" | "create") => void;
  researchProjectId?: string;
  gap: ResearchGapItem | null;
  isOpen: boolean;
  onClose: () => void;
  /** When set (project context), shows a button that turns this gap into a research proposal draft. */
  onDraftProposal?: (gap: ResearchGapItem) => void;
}

/** Slide-over detail view of one gap (the sticky panel replaces it on wide screens). */
export function GapDetailDrawer({ gap, isOpen, onClose, onDraftProposal, researchProjectId, onProjectAction }: GapDetailDrawerProps) {
  const { t } = useI18n();
  if (!gap) return null;
  if (researchProjectId) return <ResearchGapDrawer key={gap.id} gap={gap} projectId={researchProjectId} open={isOpen} onClose={onClose} onDraftProposal={onDraftProposal} />;

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed right-0 top-0 z-50 flex h-full w-full max-w-xl flex-col border-l border-border bg-card p-0 shadow-2xl duration-300 focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right lg:max-w-2xl">
          <div className="flex-1 overflow-y-auto p-5 sm:p-6">
            <GapDetailContent
              gap={gap}
              onStatusChanged={onClose}
              onProjectAction={onProjectAction}
              onDraftProposal={onDraftProposal}
              TitleTag={DialogPrimitive.Title}
              DescriptionTag={DialogPrimitive.Description}
              headerAction={
                <DialogPrimitive.Close
                  onClick={onClose}
                  className="inline-flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:size-8"
                  aria-label={t("Close details")}
                >
                  <X className="size-5" />
                </DialogPrimitive.Close>
              }
            />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
