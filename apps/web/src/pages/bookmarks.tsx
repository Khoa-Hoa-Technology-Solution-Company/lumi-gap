import { confirmAction } from "@/services/confirmation";
import { useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, tabId, tabPanelId } from "@/components/ui/tabs";
import { useI18n } from "@/i18n";
import { BookmarkRow } from "./bookmark-row";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBookmarks, useDeleteBookmark, useUpdateBookmarkNote } from "@/features/bookmarks";
import { FollowedTopicsPanel } from "@/features/trends/components/followed-topics-panel";
import { Bookmark, Search } from "lucide-react";
import { toast } from "sonner";

export function BookmarksPage() {
  const { t } = useI18n();
  const { data: bookmarks, isLoading } = useBookmarks();
  const deleteBookmark = useDeleteBookmark();
  const updateNote = useUpdateBookmarkNote();

  const [activeTab, setActiveTab] = useState<"all" | "paper" | "report">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Edit Note Modal State
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState("");

  const handleOpenEditNote = (id: string, note?: string | null) => {
    setEditingBookmarkId(id);
    setEditingNoteValue(note || "");
  };

  const handleSaveNote = () => {
    if (!editingBookmarkId) return;
    updateNote.mutate(
      { id: editingBookmarkId, note: editingNoteValue },
      {
        onSuccess: () => {
          toast.success("Bookmark note updated successfully!");
          setEditingBookmarkId(null);
        },
        onError: () => {
          toast.error("Failed to update bookmark note.");
        },
      }
    );
  };

  const handleDeleteBookmark = async (id: string, targetKind: "paper" | "report", targetId: string) => {
    if ((await confirmAction({ kind: "delete", description: "Are you sure you want to remove this item from your library?" }))) {
      deleteBookmark.mutate(
        { id, targetKind, targetId },
        {
          onSuccess: () => {
            toast.success("Removed from library.");
          },
          onError: () => {
            toast.error("Failed to remove from library.");
          },
        }
      );
    }
  };

  // Filter out orphaned bookmarks (where paper or report details are missing)
  const validBookmarks = bookmarks?.filter((b) => {
    if (b.targetKind === "paper") return !!b.paperDetail;
    if (b.targetKind === "report") return !!b.reportDetail;
    return false;
  }) || [];

  // Filter and Search logic
  const filteredBookmarks = validBookmarks.filter((b) => {
    // 1. Tab filter
    if (activeTab !== "all" && b.targetKind !== activeTab) return false;

    // 2. Search query filter
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();

    if (b.targetKind === "paper" && b.paperDetail) {
      return (
        b.paperDetail.title.toLowerCase().includes(query) ||
        b.paperDetail.journalName?.toLowerCase().includes(query) ||
        b.paperDetail.abstractText?.toLowerCase().includes(query) ||
        b.note?.toLowerCase().includes(query)
      );
    }

    if (b.targetKind === "report" && b.reportDetail) {
      return (
        b.reportDetail.topic?.toLowerCase().includes(query) ||
        b.reportDetail.query.toLowerCase().includes(query) ||
        b.note?.toLowerCase().includes(query)
      );
    }

    return false;
  });

  const counts = {
    all: validBookmarks.length,
    paper: validBookmarks.filter((b) => b.targetKind === "paper").length,
    report: validBookmarks.filter((b) => b.targetKind === "report").length,
  };

  return (
    <main className="pb-12">
      <PageHeader
        title="My Library"
        eyebrow={<><Bookmark className="size-3.5" /> {t("Saved items")}</>}
        lede={t("Manage saved papers and AI reports.")}
      />

      <FollowedTopicsPanel />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <Tabs
          idBase="library"
          label={t("Library")}
          value={activeTab}
          onValueChange={setActiveTab}
          items={[
            { value: "all", label: t("All"), count: counts.all },
            { value: "paper", label: t("Papers"), count: counts.paper },
            { value: "report", label: t("Reports"), count: counts.report },
          ]}
          className="md:flex-1"
        />
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("Search saved items...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-10 pl-9 text-sm"
          />
        </div>
      </div>

      {isLoading ? (
        <Panel className="divide-y divide-border">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-2 px-5 py-4">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </Panel>
      ) : filteredBookmarks.length > 0 ? (
        <Panel className="overflow-hidden">
          <ul id={tabPanelId("library", activeTab)} role="tabpanel" aria-labelledby={tabId("library", activeTab)} className="divide-y divide-border">
            {filteredBookmarks.map((bookmark) => (
              <BookmarkRow key={bookmark.id} bookmark={bookmark} onEditNote={handleOpenEditNote} onDelete={handleDeleteBookmark} />
            ))}
          </ul>
        </Panel>
      ) : (
        <Panel className="mx-auto mt-8 max-w-xl border-dashed px-6 py-16 text-center shadow-none">
          <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-xl bg-surface-3 text-muted-foreground">
            <Bookmark className="size-6" />
          </div>
          <h3 className="mb-2 font-display text-lg font-semibold tracking-[-0.02em] text-foreground">{t("Library is empty")}</h3>
          <p className="mx-auto mb-6 max-w-sm text-sm text-muted-foreground">
            {searchQuery
              ? t("No items found matching \"{{query}}\".", { query: searchQuery })
              : t("Save papers or AI reports here for quick access.")}
          </p>
          {!searchQuery && (
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild size="sm">
                <Link to="/home">{t("Explore Papers")}</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/trends">{t("Analyze Trends")}</Link>
              </Button>
            </div>
          )}
        </Panel>
      )}

      {/* Edit Note Dialog */}
      <Dialog open={editingBookmarkId !== null} onOpenChange={(open) => !open && setEditingBookmarkId(null)}>
        <DialogContent className="max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-base font-semibold tracking-[-0.02em]">Edit Note</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Add a description, tags, or annotation to your saved item.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <textarea
              className="w-full h-32 p-3 text-xs border border-border bg-transparent rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 text-foreground placeholder:text-muted-foreground"
              placeholder="Write personal notes (max 500 characters)..."
              maxLength={500}
              value={editingNoteValue}
              onChange={(e) => setEditingNoteValue(e.target.value)}
            />
            <div className="text-right text-[10px] text-muted-foreground mt-1">
              {editingNoteValue.length}/500 characters
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => setEditingBookmarkId(null)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="text-xs"
              onClick={handleSaveNote}
              disabled={updateNote.isPending}
            >
              {updateNote.isPending ? "Saving..." : "Save Note"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
