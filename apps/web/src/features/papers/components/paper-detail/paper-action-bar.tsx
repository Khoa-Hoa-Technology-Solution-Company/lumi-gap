import { Link } from "react-router-dom";
import { Bookmark, Check, FileText, FolderPlus, Loader2, MessageSquare, Scale } from "lucide-react";
import type { Paper } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { AddToProjectDropdown } from "@/features/projects/components/add-to-project-dropdown";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { PaperCitePopover } from "./paper-cite-popover";
import { PaperTranslateMenu, type PaperTranslateMenuProps } from "./paper-translate-menu";

export interface PaperActionBarProps {
  paper: Paper;
  isSignedIn: boolean;
  showReadPdf: boolean;
  isDownloading: boolean;
  onReadPdf: () => void;
  isBookmarked: boolean;
  isBookmarkPending: boolean;
  onToggleBookmark: () => void;
  onCompare: () => void;
  translate: PaperTranslateMenuProps;
}

export function PaperActionBar({
  paper,
  isSignedIn,
  showReadPdf,
  isDownloading,
  onReadPdf,
  isBookmarked,
  isBookmarkPending,
  onToggleBookmark,
  onCompare,
  translate,
}: PaperActionBarProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Paper actions")}>
      {showReadPdf && (
        <Button data-testid="paper-pdf-action" onClick={onReadPdf} disabled={isDownloading}>
          {isDownloading ? <Loader2 className="animate-spin" /> : <FileText />}
          {t("Read PDF")}
        </Button>
      )}

      {isSignedIn && (
        <Button
          variant="outline"
          aria-pressed={isBookmarked}
          onClick={onToggleBookmark}
          disabled={isBookmarkPending}
          className={cn(isBookmarked && "border-apricot/40 bg-apricot-soft")}
        >
          <Bookmark className={cn(isBookmarked && "fill-current text-apricot")} />
          {isBookmarked ? t("Saved") : t("Save")}
        </Button>
      )}

      <PaperCitePopover paper={paper} />

      <PaperTranslateMenu {...translate} />

      {isSignedIn && (
        <Button variant="outline" onClick={onCompare}>
          <Scale /> {t("Compare")}
        </Button>
      )}

      {isSignedIn && (
        <AddToProjectDropdown paperId={paper.id} paper={paper}>
          {({ isAdded, addedCount }) => (
            <Button variant="outline" className={cn(isAdded && "border-sage/40 bg-sage-soft")}>
              {isAdded ? (
                <>
                  <Check className="text-sage" />
                  {t("Đã thêm")}
                  {addedCount > 1 && ` (${addedCount})`}
                </>
              ) : (
                <>
                  <FolderPlus />
                  {t("Add to Project")}
                </>
              )}
            </Button>
          )}
        </AddToProjectDropdown>
      )}

      <Button asChild variant="outline">
        <Link to={`/forum/new?type=PAPER_DISCUSSION&paper=${encodeURIComponent(paper.id)}`}>
          <MessageSquare /> {t("Start discussion")}
        </Link>
      </Button>
    </div>
  );
}
