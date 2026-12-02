import { Link } from "react-router-dom";
import { FileDown, Pencil, Sparkles, Trash2 } from "lucide-react";
import type { Bookmark } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

interface BookmarkRowProps {
  bookmark: Bookmark;
  onEditNote: (id: string, note?: string | null) => void;
  onDelete: (id: string, targetKind: "paper" | "report", targetId: string) => void;
}

/** Library list row (mock "pitem"): title, byline, meta, optional note, quiet actions. */
export function BookmarkRow({ bookmark, onEditNote, onDelete }: BookmarkRowProps) {
  const { t } = useI18n();
  const { id, targetKind, targetId, note, createdAt } = bookmark;
  const paper = targetKind === "paper" ? bookmark.paperDetail : undefined;
  const report = targetKind === "report" ? bookmark.reportDetail : undefined;
  if (!paper && !report) return null;

  const href = paper ? `/papers/${paper.id}` : `/reports/${report!.id}`;
  const title = paper ? paper.title : report!.topic || t("AI Research Analysis");
  const authors = paper?.authors.map((author) => author.displayName).filter(Boolean) ?? [];
  const byline = paper
    ? [authors.slice(0, 4).join(", "), authors.length > 4 ? t("+{{n}} others", { n: authors.length - 4 }) : ""].filter(Boolean).join(" ")
    : `"${report!.query}"`;

  return (
    <li className="group min-w-0 px-4 py-3.5 transition-colors duration-fast hover:bg-surface-2 sm:px-5">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-1">
        <div className="min-w-0">
          <Link to={href} className="font-display text-[15.5px] font-semibold leading-snug tracking-[-0.02em] text-foreground hover:text-primary">
            {title}
          </Link>
          {byline ? <p className="mt-0.5 line-clamp-2 text-[12.5px] text-foreground-2">{byline}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            {paper ? (
              <>
                {paper.journalName ? <span className="max-w-full truncate">{paper.journalName}</span> : null}
                <span className="font-mono">{paper.publicationYear}</span>
                {paper.openAccessUrl ? <Badge variant="sage" className="h-[18px] px-1.5 text-[11px]">{t("Open Access")}</Badge> : null}
              </>
            ) : (
              <>
                <Badge variant="teal" className="h-[18px] gap-1 px-1.5 text-[11px]"><Sparkles className="size-3" /> {t("AI Report")}</Badge>
                <span className="capitalize">{report!.status}</span>
              </>
            )}
            <span>
              {t("Saved")} <span className="font-mono">{new Date(createdAt).toLocaleDateString()}</span>
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-1">
          {paper?.openAccessUrl ? (
            <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs text-muted-foreground" onClick={() => window.open(paper.openAccessUrl, "_blank")}>
              <FileDown className="size-3.5" /> {t("PDF")}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            title={note ? t("Edit Note") : t("Add Note")}
            aria-label={note ? t("Edit Note") : t("Add Note")}
            onClick={() => onEditNote(id, note)}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            title={t("Delete")}
            aria-label={t("Delete")}
            onClick={() => onDelete(id, targetKind as "paper" | "report", targetId)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
      {paper?.abstractText ? <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{paper.abstractText}</p> : null}
      {note ? (
        <div className="mt-2 rounded-md bg-apricot-soft px-3 py-2 text-[13px] text-foreground-2">
          <span className="mr-1.5 text-xs font-medium text-muted-foreground">{t("Note:")}</span>
          <span className="whitespace-pre-wrap">{note}</span>
        </div>
      ) : null}
    </li>
  );
}
