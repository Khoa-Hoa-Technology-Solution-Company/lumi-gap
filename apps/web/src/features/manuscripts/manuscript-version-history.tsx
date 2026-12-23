import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Clock,
  ExternalLink,
  Eye,
  GitCompareArrows,
  MoreHorizontal,
  RotateCcw,
  Share2,
  ShieldCheck,
} from "lucide-react";
import type { ManuscriptFile, ManuscriptSnapshot, SnapshotFile } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n";
import { ManuscriptAttributionDialog } from "./components/manuscript-attribution-dialog";
import { ManuscriptProjectDiff } from "./manuscript-project-diff";
import { ManuscriptVersionDiff } from "./manuscript-version-diff";

const AUTO_PDF_LABEL_RE = /^PDF\s*·\s*\d{4}-\d{2}-\d{2}T/;

const SYSTEM_SNAPSHOT_LABELS: Array<{ match: RegExp; vi: string; en: string }> = [
  { match: /^history comparison$/i, vi: "Bản so sánh tự động", en: "Comparison snapshot" },
  { match: /^external synchronization backup$/i, vi: "Bản sao lưu đồng bộ GitHub", en: "GitHub sync backup" },
  { match: /^(writing contributions|đóng góp viết)$/i, vi: "Bản thống kê phần viết", en: "Writing report snapshot" },
  { match: /^(mentor feedback snapshot|bản chụp gửi cố vấn góp ý|bản gửi giảng viên góp ý)$/i, vi: "Bản gửi giảng viên góp ý", en: "Mentor feedback snapshot" },
  { match: /^(independent review snapshot|bản chụp phản biện độc lập|bản gửi phản biện độc lập)$/i, vi: "Bản gửi phản biện độc lập", en: "Independent review snapshot" },
];

export function formatSnapshotLabel(rawLabel: string, language: string): {
  displayTitle: string;
  kind: "auto" | "manual";
} {
  const trimmed = rawLabel.trim();
  if (AUTO_PDF_LABEL_RE.test(trimmed)) {
    return {
      displayTitle: language === "vi" ? "Bản biên dịch PDF" : "Compiled PDF snapshot",
      kind: "auto",
    };
  }
  const matched = SYSTEM_SNAPSHOT_LABELS.find(entry => entry.match.test(trimmed));
  if (matched) {
    return {
      displayTitle: language === "vi" ? matched.vi : matched.en,
      kind: "auto",
    };
  }
  return { displayTitle: rawLabel, kind: "manual" };
}

export interface ManuscriptVersionHistoryProps {
  projectId: string;
  manuscriptId: string;
  manuscriptTitle: string;
  canWrite: boolean;
  busy: boolean;
  pendingAny: boolean;
  label: string;
  onLabelChange: (value: string) => void;
  onCreateSnapshot: () => void;
  versions: ManuscriptSnapshot[] | undefined;
  versionsLoading?: boolean;
  versionsError?: boolean;
  onRestore: (version: ManuscriptSnapshot) => void;
  createComparisonSnapshot?: () => Promise<{ id: string }>;
  activeTextFile?: ManuscriptFile | SnapshotFile;
  readCurrentTextFile?: () => Promise<string>;
}

export function ManuscriptVersionHistory({
  projectId,
  manuscriptId,
  canWrite,
  busy,
  pendingAny,
  label,
  onLabelChange,
  onCreateSnapshot,
  versions,
  versionsError,
  onRestore,
  createComparisonSnapshot,
  activeTextFile,
  readCurrentTextFile,
}: ManuscriptVersionHistoryProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [comparingId, setComparingId] = useState<string | null>(null);
  const [attributionTarget, setAttributionTarget] = useState<ManuscriptSnapshot | null>(null);
  const [kindFilter, setKindFilter] = useState<"all" | "manual">("all");

  const allVersions = versions ?? [];
  const manualCount = allVersions.filter(
    v => !v.submissionId && formatSnapshotLabel(v.label, language).kind === "manual",
  ).length;
  const autoCount = allVersions.length - manualCount;
  const showKindFilter = manualCount > 0 && autoCount > 0;
  const displayedVersions =
    showKindFilter && kindFilter === "manual"
      ? allVersions.filter(v => !v.submissionId && formatSnapshotLabel(v.label, language).kind === "manual")
      : allVersions;

  const dateFormatter = new Intl.DateTimeFormat(isVi ? "vi-VN" : "en-US", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const formatTime = (iso: string) => {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? iso : dateFormatter.format(parsed);
  };

  return (
    <div className="writing-versions-panel space-y-4 p-3.5" data-no-i18n>
      <header className="space-y-1">
        <h2 className="text-[13.5px] font-semibold leading-snug text-foreground">
          {t("Immutable source versions")}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("Snapshots include server-persisted files. Unsynchronized edits must finish saving first.")}
        </p>
      </header>

      {canWrite ? (
        <form
          className="space-y-1.5"
          onSubmit={event => {
            event.preventDefault();
            onCreateSnapshot();
          }}
        >
          <label htmlFor="manuscript-snapshot-label" className="block text-xs font-medium text-foreground">
            {t("Snapshot name")}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="manuscript-snapshot-label"
              className="h-8 min-w-0 flex-1 text-xs"
              value={label}
              maxLength={160}
              placeholder={isVi ? "VD: Chốt xong mục Phương pháp…" : "e.g., Methods finalized…"}
              onChange={event => onLabelChange(event.target.value)}
              required
            />
            <Button
              type="submit"
              size="sm"
              className="h-8 shrink-0 whitespace-nowrap px-3 text-xs"
              disabled={busy || !label.trim() || pendingAny}
            >
              {t("Create snapshot")}
            </Button>
          </div>
          {pendingAny ? (
            <p role="status" className="text-[11.5px] text-amber-700 dark:text-amber-300">
              {isVi
                ? "Đang đồng bộ thay đổi lên máy chủ — chờ lưu xong để tạo phiên bản."
                : "Syncing edits to server — wait for save to finish before creating a snapshot."}
            </p>
          ) : null}
        </form>
      ) : null}

      {showKindFilter ? (
        <div className="flex items-center gap-1.5" role="group" aria-label={isVi ? "Lọc phiên bản" : "Filter versions"}>
          <Button
            type="button"
            size="sm"
            variant={kindFilter === "all" ? "secondary" : "ghost"}
            aria-pressed={kindFilter === "all"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setKindFilter("all")}
          >
            {isVi ? `Tất cả (${allVersions.length})` : `All (${allVersions.length})`}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={kindFilter === "manual" ? "secondary" : "ghost"}
            aria-pressed={kindFilter === "manual"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setKindFilter("manual")}
          >
            {isVi ? `Mốc đã chốt (${manualCount})` : `Saved (${manualCount})`}
          </Button>
        </div>
      ) : null}

      {versionsError ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {t("Could not load version history.")}
        </p>
      ) : !versions?.length ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-6 text-center">
          <Clock className="mx-auto h-4 w-4 text-muted-foreground/70" aria-hidden="true" />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {isVi
              ? "Chưa có phiên bản nào được lưu. Tạo mốc phiên bản hoặc biên dịch PDF để lưu lại trạng thái bản thảo."
              : "No saved versions yet. Create a named snapshot or compile PDF to record a version."}
          </p>
        </div>
      ) : (
        <ol className="space-y-2.5" aria-label={t("Version history")}>
          {displayedVersions.map(version => {
            const { displayTitle, kind } = formatSnapshotLabel(version.label, language);
            const isSubmitted = Boolean(version.submissionId);
            const isComparing = comparingId === version.id;
            const commentCount = version.collaboration?.comments ?? 0;

            const badgeClass = isSubmitted
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : kind === "manual"
                ? "border-primary/30 bg-primary/10 text-primary"
                : "border-border bg-muted/60 text-muted-foreground";
            const badgeText = isSubmitted
              ? (isVi ? "Đã gửi" : "Submitted")
              : kind === "manual"
                ? (isVi ? "Đã chốt" : "Saved")
                : (isVi ? "Tự động" : "Auto");
            const dotClass = isSubmitted
              ? "bg-emerald-500"
              : kind === "manual"
                ? "bg-primary"
                : "bg-muted-foreground/50";

            return (
              <li
                key={version.id}
                className="rounded-lg border border-border/90 bg-card p-3 transition-colors hover:border-border"
              >
                <article className="space-y-2">
                  {/* Row 1: Title + Revision & Kind Badges */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}`}
                        aria-hidden="true"
                      />
                      <h3 className="min-w-0 break-words text-[13px] font-semibold leading-snug text-foreground">
                        {displayTitle}
                      </h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="rounded border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-muted-foreground">
                        v{version.sourceVersion}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${badgeClass}`}>
                        {badgeText}
                      </span>
                    </div>
                  </div>

                  {/* Row 2: Compact Metadata */}
                  <p className="pl-4 text-[11.5px] leading-relaxed text-muted-foreground tabular-nums">
                    <span>{version.createdBy.name}</span>
                    <span aria-hidden="true"> · </span>
                    <time dateTime={version.createdAt}>{formatTime(version.createdAt)}</time>
                    {commentCount > 0 ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {commentCount} {isVi ? "bình luận" : commentCount === 1 ? "comment" : "comments"}
                        </span>
                      </>
                    ) : null}
                  </p>

                  {/* Row 3: Clean Non-Wrapping Action Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-4 pt-0.5">
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium"
                    >
                      <Link to={`?snapshot=${version.id}`}>
                        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t("View version")}</span>
                      </Link>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant={isComparing ? "secondary" : "ghost"}
                      aria-expanded={isComparing}
                      className="h-7 gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                      onClick={() => setComparingId(current => (current === version.id ? null : version.id))}
                    >
                      <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{isVi ? "So sánh" : "Compare"}</span>
                    </Button>

                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1.5 whitespace-nowrap px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      <Link
                        to={`/projects/${projectId}?tab=chat&channel=team-chat&shareKind=MANUSCRIPT_SNAPSHOT&shareId=${version.id}`}
                        title={t("Share with team")}
                      >
                        <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t("Share with team")}</span>
                      </Link>
                    </Button>

                    {version.submissionId ? (
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1 whitespace-nowrap px-2 text-xs font-medium text-primary hover:text-primary"
                      >
                        <Link to={`/submissions/${version.submissionId}`}>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{t("Open submitted version")}</span>
                        </Link>
                      </Button>
                    ) : null}

                    {canWrite ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="ml-auto h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                            aria-label={isVi ? "Thao tác thêm với phiên bản" : "More version actions"}
                            disabled={busy}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64" data-no-i18n>
                          <DropdownMenuItem
                            disabled={busy}
                            className="items-start py-2"
                            onSelect={() => onRestore(version)}
                          >
                            <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <div className="min-w-0">
                              <div className="font-medium">{t("Restore as new draft")}</div>
                              <p className="text-[11px] leading-snug text-muted-foreground">
                                {isVi
                                  ? "Tạo bản thảo mới từ mốc này, giữ nguyên bài hiện tại"
                                  : "Creates a new draft copy without overwriting the current one"}
                              </p>
                            </div>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => setAttributionTarget(version)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                            <span>{isVi ? "Kiểm tra quyền tác giả (CRediT)" : t("Pre-Submission Attribution Check")}</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>

                  {/* Collapsible Compare Drawer */}
                  {isComparing ? (
                    <div className="ml-4 mt-2 space-y-2.5 rounded-md border border-border/80 bg-muted/25 p-2.5">
                      <ManuscriptProjectDiff
                        key={`${version.id}:project`}
                        project={projectId}
                        manuscript={manuscriptId}
                        baseline={version}
                        versions={versions}
                        current={createComparisonSnapshot}
                      />
                      {activeTextFile && readCurrentTextFile ? (
                        <div className="border-t border-border/70 pt-2">
                          <ManuscriptVersionDiff
                            key={`${version.id}:${activeTextFile.id}`}
                            project={projectId}
                            manuscript={manuscriptId}
                            snapshot={version.id}
                            file={activeTextFile}
                            readCurrent={readCurrentTextFile}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ol>
      )}

      {attributionTarget ? (
        <ManuscriptAttributionDialog
          key={attributionTarget.id}
          projectId={projectId}
          manuscriptId={manuscriptId}
          snapshotId={attributionTarget.id}
          snapshotLabel={formatSnapshotLabel(attributionTarget.label, language).displayTitle}
          sourceVersion={attributionTarget.sourceVersion}
          canWrite={canWrite}
          defaultOpen
          hideTrigger
          onClose={() => setAttributionTarget(null)}
        />
      ) : null}
    </div>
  );
}
