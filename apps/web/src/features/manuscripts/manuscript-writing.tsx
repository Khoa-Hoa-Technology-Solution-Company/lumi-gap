import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ExternalLink, FileCode2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import type { ManuscriptContributionDraftInput, ManuscriptWritingAllocation, ManuscriptWritingCalculation, ManuscriptWritingReport } from "@trend/shared-types";
import { manuscriptsApi } from "./manuscripts.api";
import { useAuthStore } from "@/stores/auth-store";
import { writingMemberColor } from "./writing-source-color";
import { formatSnapshotLabel } from "./manuscript-version-history";
import {
  ManuscriptContributionsOverviewTab,
  type OutlineHeading,
} from "./manuscript-contributions-tabs";

type MemberWritingLocation = {
  fileId: string;
  filePath: string;
  sectionTitle?: string | null;
  line?: number;
  wordUnits: number;
};

function buildMemberLocations(files: ManuscriptWritingCalculation["files"]): Map<string, MemberWritingLocation[]> {
  const map = new Map<string, MemberWritingLocation[]>();
  const add = (key: string, loc: MemberWritingLocation) => {
    const list = map.get(key) ?? [];
    list.push(loc);
    map.set(key, list);
  };
  for (const file of files) {
    if (!file.totalWords) continue;
    if (file.sections?.length) {
      for (const sec of file.sections) {
        for (const m of sec.members ?? []) {
          if (m.retainedWordUnits > 0) {
            add(m.userId, {
              fileId: file.id,
              filePath: file.path,
              sectionTitle: sec.title,
              line: sec.line,
              wordUnits: m.retainedWordUnits,
            });
          }
        }
        if ((sec.externalWordUnits ?? 0) > 0) {
          add("external", {
            fileId: file.id,
            filePath: file.path,
            sectionTitle: sec.title,
            line: sec.line,
            wordUnits: sec.externalWordUnits!,
          });
        }
        if (sec.unknownWordUnits > 0) {
          add("unknown", {
            fileId: file.id,
            filePath: file.path,
            sectionTitle: sec.title,
            line: sec.line,
            wordUnits: sec.unknownWordUnits,
          });
        }
      }
    } else {
      for (const m of file.members ?? []) {
        if (m.retainedWordUnits > 0) {
          add(m.userId, { fileId: file.id, filePath: file.path, wordUnits: m.retainedWordUnits });
        }
      }
      if ((file.externalWordUnits ?? 0) > 0) {
        add("external", { fileId: file.id, filePath: file.path, wordUnits: file.externalWordUnits! });
      }
      if (file.unknownWordUnits > 0) {
        add("unknown", { fileId: file.id, filePath: file.path, wordUnits: file.unknownWordUnits });
      }
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => b.wordUnits - a.wordUnits);
  }
  return map;
}

function shortFileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function WritingAllocation({
  scope,
  names,
  compact = false,
  locationsByRow,
  onOpenLocation,
}: {
  scope: ManuscriptWritingAllocation;
  names: Map<string, string>;
  compact?: boolean;
  locationsByRow?: Map<string, MemberWritingLocation[]>;
  onOpenLocation?: (loc: MemberWritingLocation) => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const percent = (points: number) => (points / 10000).toLocaleString(language, { style: "percent", maximumFractionDigits: 2 });
  const words = (units: number) => (units / 1000).toLocaleString(language, { maximumFractionDigits: 3 });
  const totalUnits = scope.totalWords * 1000;
  const unknownBasisPoints = scope.unknownBasisPoints ?? (totalUnits ? Math.round((scope.unknownWordUnits / totalUnits) * 10000) : 0);
  const coverage = scope.sourceCoverageBasisPoints ?? (totalUnits ? 10000 - unknownBasisPoints : 0);
  const rows = (scope.members ?? []).map(member => ({
    id: member.userId, name: names.get(member.userId) ?? t("Researcher"), units: member.retainedWordUnits,
    points: member.overallBasisPoints, color: writingMemberColor(member.userId),
  })).sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, language));
  if (scope.externalWordUnits) rows.push({ id: "external", name: t("Verified GitHub source"), units: scope.externalWordUnits, points: scope.externalBasisPoints ?? 0, color: "var(--writing-external-segment)" });
  if (scope.unknownWordUnits) rows.push({ id: "unknown", name: t("Unattributed words"), units: scope.unknownWordUnits, points: unknownBasisPoints, color: "var(--writing-unknown-segment)" });
  return <>
    {!compact && <dl className="writing-report-metrics">
      <div><dt>{t("Retained text")}</dt><dd>{words(totalUnits)} {t("word equivalents")}</dd></div>
      <div><dt>{t("Source identified")}</dt><dd>{percent(coverage)}</dd></div>
    </dl>}
    {scope.members ? <div className="writing-report-bar" aria-hidden="true">{rows.map(row => <span key={row.id} style={{ flexGrow: row.units, background: row.color }} />)}</div> : null}
    {compact ? null : !totalUnits ? <p className="writing-small">{t("This version has no eligible prose.")}</p> : (
      <ul className="writing-report-allocation">
        {rows.map(row => {
          const locations = locationsByRow?.get(row.id) ?? [];
          const expanded = Boolean(expandedRows[row.id]);
          const maxVisible = row.id === "unknown" ? 2 : 3;
          const visibleLocations = expanded ? locations : locations.slice(0, maxVisible);
          const hiddenCount = locations.length - visibleLocations.length;
          return (
            <li key={row.id}>
              <span><i aria-hidden="true" style={{ background: row.color }} />{row.name}</span>
              <span>{words(row.units)}</span>
              <span>{percent(row.points)}</span>
              {locations.length > 0 ? (
                <div className="col-span-full mt-0.5 flex flex-wrap items-center gap-1 pl-3.5">
                  {visibleLocations.map((loc, idx) => {
                    const label = loc.sectionTitle
                      ? `${loc.filePath} · ${loc.sectionTitle}`
                      : loc.filePath;
                    return (
                      <button
                        key={`${loc.fileId}:${loc.line ?? idx}`}
                        type="button"
                        title={isVi ? `Mở ${label} trong trình soạn thảo` : `Open ${label} in editor`}
                        onClick={() => onOpenLocation?.(loc)}
                        className="inline-flex max-w-full items-center gap-1 rounded border border-border/80 bg-muted/35 px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-muted/70 hover:text-foreground"
                      >
                        <FileCode2 className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
                        <span className="truncate">{shortFileName(loc.filePath)}{loc.sectionTitle ? ` · ${loc.sectionTitle}` : ""}</span>
                        <span className="shrink-0 font-medium tabular-nums text-foreground/80">{words(loc.wordUnits)}</span>
                      </button>
                    );
                  })}
                  {hiddenCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setExpandedRows(prev => ({ ...prev, [row.id]: true }))}
                      className="rounded border border-dashed border-border px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-muted/50"
                    >
                      {isVi ? `+${hiddenCount} vị trí` : `+${hiddenCount} more`}
                    </button>
                  ) : null}
                  {expanded && locations.length > maxVisible ? (
                    <button
                      type="button"
                      onClick={() => setExpandedRows(prev => ({ ...prev, [row.id]: false }))}
                      className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      {isVi ? "Thu gọn" : "Less"}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    )}
  </>;
}

export function WritingReportResult({ report, onNavigateSource, onScopeChange }: { report: ManuscriptWritingReport; onNavigateSource?: (file: string, line?: number) => void; onScopeChange?: (scope: ManuscriptContributionDraftInput["scope"]) => void }) {
  const { t, language } = useI18n(), result = report.result;
  const isVi = language === "vi";
  const [mode, setMode] = useState<"all" | "files">("all");
  const [fileId, setFileId] = useState<string>();
  const [sectionIndex, setSectionIndex] = useState<number>();
  if (!result) return null;
  const files = result.files
    .filter(file => file.totalWords)
    .slice()
    .sort((a, b) => {
      const aAttr = (a.members ?? []).reduce((sum, m) => sum + m.retainedWordUnits, 0) + (a.externalWordUnits ?? 0);
      const bAttr = (b.members ?? []).reduce((sum, m) => sum + m.retainedWordUnits, 0) + (b.externalWordUnits ?? 0);
      return bAttr - aAttr || b.totalWords - a.totalWords || a.path.localeCompare(b.path);
    });
  const file = files.find(entry => entry.id === fileId);
  const section = sectionIndex === undefined ? undefined : file?.sections?.[sectionIndex];
  const names = new Map(result.members.map(member => [member.userId, member.name]));
  const locationsByRow = buildMemberLocations(files);
  const words = (units: number) => (units / 1000).toLocaleString(language, { maximumFractionDigits: 3 });

  const openLocation = (loc: MemberWritingLocation) => {
    if (onNavigateSource) {
      onNavigateSource(loc.fileId, loc.line);
      return;
    }
    setMode("files");
    setFileId(loc.fileId);
    setSectionIndex(undefined);
  };

  return <div className="writing-contribution-result">
    <div><h4 className="font-semibold">{t("Writing contribution report")}</h4>
      <p className="writing-small">v{report.sourceVersion} · {result.totalWords.toLocaleString(language)} {t("word equivalents")}</p>
    </div>
    {report.isStale && <p role="status" className="writing-notice">{t("The manuscript changed. This report still describes the saved version.")}</p>}
    <div className="writing-report-options" role="group" aria-label={t("Writing report view")}>
      <Button type="button" size="sm" variant={mode === "all" ? "secondary" : "ghost"} aria-pressed={mode === "all"} onClick={() => { setMode("all"); setFileId(undefined); setSectionIndex(undefined); onScopeChange?.(undefined); }}>{t("Whole manuscript")}</Button>
      <Button type="button" size="sm" variant={mode === "files" ? "secondary" : "ghost"} aria-pressed={mode === "files"} onClick={() => setMode("files")}>{t("By file")}</Button>
    </div>
    {mode === "all" ? (
      <WritingAllocation
        scope={{ ...result, sourceCoverageBasisPoints: result.sourceCoverageBasisPoints ?? result.coverageBasisPoints }}
        names={names}
        locationsByRow={locationsByRow}
        onOpenLocation={openLocation}
      />
    ) : file ? <>
      <Button className="justify-self-start" size="sm" variant="ghost" onClick={() => { setFileId(undefined); setSectionIndex(undefined); onScopeChange?.(undefined); }}>{t("Back to files")}</Button>
      <p className="break-all font-medium">{file.path}</p>
      {onNavigateSource && <Button size="sm" variant="outline" className="justify-self-start" onClick={() => onNavigateSource(file.id, section?.line)}>{t("Open saved source file")}</Button>}
      {file.sections?.length ? <label className="mc-select-label">
        <span>{t("Writing section")}</span>
        <select value={sectionIndex ?? ""} onChange={event => { const next = event.target.value === "" ? undefined : Number(event.target.value); setSectionIndex(next); onScopeChange?.({ fileId: file.id, sectionIndex: next }); }}>
          <option value="">{t("Entire file")}</option>
          {file.sections.map((entry, index) => <option key={index} value={index}>{entry.level === 2 ? "↳ " : ""}{entry.title ?? t("Before the first section")}</option>)}
        </select>
      </label> : null}
      <WritingAllocation scope={section ?? file} names={names} />
      {!file.members && <p className="writing-small">{t("Per-member file detail is unavailable for this older report.")}</p>}
    </> : files.length ? <ul className="writing-report-files">
      {files.map(entry => {
        const writers = (entry.members ?? [])
          .filter(m => m.retainedWordUnits > 0)
          .sort((a, b) => b.retainedWordUnits - a.retainedWordUnits)
          .map(m => `${names.get(m.userId) ?? t("Researcher")} (${words(m.retainedWordUnits)})`);
        const isTemplateOnly = writers.length === 0 && !entry.externalWordUnits;
        const sectionNames = (entry.sections ?? [])
          .map(s => s.title)
          .filter((title): title is string => Boolean(title));
        return (
          <li key={entry.id} className={isTemplateOnly ? "opacity-70" : undefined}>
            <button type="button" onClick={() => { setFileId(entry.id); setSectionIndex(undefined); onScopeChange?.(entry.members ? { fileId: entry.id } : undefined); }}>
              <span className="break-all font-medium">{entry.path}</span>
              <span className="tabular-nums">{entry.totalWords.toLocaleString(language)} {t("word equivalents")}</span>
            </button>
            <WritingAllocation scope={entry} names={names} compact />
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {writers.length > 0
                ? `${writers.join(", ")}${sectionNames.length ? ` · ${sectionNames.slice(0, 2).join(", ")}` : ""}`
                : (isVi ? "Chỉ có chữ từ mẫu / chưa rõ người viết" : "Template / unattributed text only")}
            </p>
          </li>
        );
      })}
    </ul> : <p className="writing-small">{t("This version has no eligible prose.")}</p>}
    <details className="rounded-md border border-border/70 bg-muted/20 px-2.5 py-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground/85 hover:text-foreground">
        {t("View source details")}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed">
        <li>{t("Only retained prose is counted. Mixed words are divided by character ownership. Deleted text, comments, bibliography and common LaTeX commands do not add writing credit.")}</li>
        <li>{t("Recorded insertion does not prove intellectual authorship: pasted or AI text may be included. Research, analysis and review must be evaluated separately.")}</li>
      </ul>
    </details>
  </div>;
}

export function TechnicalWritingEvidence({
  projectId,
  manuscriptId,
  canWrite,
  prepare,
  currentVersion,
  onNavigateSource,
}: {
  projectId: string;
  manuscriptId: string;
  canWrite: boolean;
  prepare: () => Promise<string>;
  currentVersion?: number;
  onNavigateSource?: (fileId: string, line?: number) => void;
}) {
  const { t, language } = useI18n(), client = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const userId = useAuthStore(state => state.user?.id);
  const key = ["manuscript-writing", userId, projectId, manuscriptId];

  const history = useQuery({
    queryKey: [...key, page],
    queryFn: () => manuscriptsApi.writingReports(projectId, manuscriptId, page),
    refetchInterval: query => query.state.data?.items.some(r => r.status === "QUEUED") ? 2000 : false,
  });
  const id = selectedId ?? history.data?.items[0]?.id;
  const detail = useQuery({
    queryKey: [...key, "report", id],
    queryFn: () => manuscriptsApi.writingReport(projectId, manuscriptId, id!),
    enabled: Boolean(id),
    refetchInterval: query => query.state.data?.status === "QUEUED" ? 1500 : false,
  });
  const calculate = useMutation({
    mutationFn: async () => manuscriptsApi.requestWritingReport(projectId, manuscriptId, await prepare()),
    onSuccess: async report => {
      setSelectedId(report.id);
      setPage(1);
      client.setQueryData([...key, "report", report.id], report);
      await client.invalidateQueries({ queryKey: key });
      await client.invalidateQueries({ queryKey: ["manuscript-contributions"] });
    },
  });
  const retry = useMutation({
    mutationFn: async () => manuscriptsApi.requestWritingReport(projectId, manuscriptId, detail.data!.snapshotId),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
    },
  });

  const busy = calculate.isPending || retry.isPending;
  const pending = busy || detail.data?.status === "QUEUED";

  function selectReport(next: string | null, nextPage = page) {
    if (busy) return;
    setSelectedId(next);
    setPage(nextPage);
    calculate.reset();
    retry.reset();
  }

  return (
    <div className="mc-technical-content">
      <div className="mc-technical-header">
        <h3>{t("Technical evidence — Text provenance")}</h3>
      </div>

      {canWrite ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => calculate.mutate()}>
          {t(calculate.isPending ? "Saving a version for analysis…" : "Save version and calculate writing")}
        </Button>
      ) : null}

      {(history.isLoading || (id && detail.isLoading)) ? (
        <p role="status">{t("Loading writing evidence…")}</p>
      ) : null}

      {(history.isError || detail.isError || calculate.isError || retry.isError) ? (
        <div role="alert">
          <p className="writing-error">
            {t("Could not complete writing analysis. Your manuscript is preserved.")}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (calculate.isError && canWrite) calculate.mutate();
              else if (retry.isError && canWrite) retry.mutate();
              else {
                void history.refetch();
                if (id) void detail.refetch();
              }
            }}
          >
            {t("Try again")}
          </Button>
        </div>
      ) : null}

      {history.data?.items.length ? (
        history.data.items.length > 1 || page > 1 || history.data.hasNext ? (
          <label className="mc-select-label">
            <span>{t("Writing report version")}</span>
            <select disabled={busy} value={id ?? ""} onChange={e => selectReport(e.target.value)}>
              {selectedId && !history.data.items.some(r => r.id === selectedId) && detail.data ? (
                <option value={selectedId}>{formatSnapshotLabel(detail.data.snapshotLabel, language).displayTitle}</option>
              ) : null}
              {history.data.items.map(report => (
                <option value={report.id} key={report.id}>
                  {formatSnapshotLabel(report.snapshotLabel, language).displayTitle} · v{report.sourceVersion}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-[11.5px] text-muted-foreground">
            {t("Writing report version")}:{" "}
            <span className="font-medium text-foreground">
              {formatSnapshotLabel(history.data.items[0]!.snapshotLabel, language).displayTitle} · v{history.data.items[0]!.sourceVersion}
            </span>
          </p>
        )
      ) : !history.isLoading ? (
        <p className="mc-small-note">{t("Save a version to calculate a reproducible writing report.")}</p>
      ) : null}

      {history.data && (page > 1 || history.data.hasNext) ? (
        <div className="writing-pagination">
          <Button size="sm" variant="outline" disabled={busy || page === 1} onClick={() => selectReport(null, page - 1)}>
            {t("Previous")}
          </Button>
          <span>{page}</span>
          <Button size="sm" variant="outline" disabled={busy || !history.data.hasNext} onClick={() => selectReport(null, page + 1)}>
            {t("Next")}
          </Button>
        </div>
      ) : null}

      {detail.data?.status === "QUEUED" ? (
        <p role="status">{t("Tracing retained words and their edit history. You can continue writing.")}</p>
      ) : null}

      {detail.data?.status === "FAILED" ? (
        <div role="alert">
          <p>{t("Writing analysis was interrupted. Retry this saved version.")}</p>
          {canWrite ? (
            <Button size="sm" disabled={busy} onClick={() => retry.mutate()}>
              {t("Try again")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {detail.data?.status === "COMPLETED" ? (
        <WritingReportResult
          key={detail.data.id}
          report={{
            ...detail.data,
            isStale:
              detail.data.isStale ||
              (currentVersion !== undefined && currentVersion !== detail.data.sourceVersion),
          }}
          onNavigateSource={(fileId, line) => {
            if (onNavigateSource) {
              onNavigateSource(fileId, line);
              return;
            }
            if (!detail.data) return;
            const params = new URLSearchParams({ snapshot: detail.data.snapshotId, file: fileId, ...(line ? { line: String(line) } : {}) });
            navigate(`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}?${params}`);
          }}
        />
      ) : null}
    </div>
  );
}

export function ManuscriptWriting({
  projectId,
  manuscriptId,
  canWrite,
  prepare,
  currentVersion,
  onNavigateSource,
}: {
  projectId: string;
  manuscriptId: string;
  canWrite: boolean;
  prepare: () => Promise<string>;
  currentVersion?: number;
  manuscriptTitle?: string;
  selectedFileId?: string;
  selectedFilePath?: string;
  activeOutline?: OutlineHeading[];
  onNavigateSource?: (fileId: string, line?: number) => void;
  defaultTechnicalOpen?: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const userId = useAuthStore(state => state.user?.id ?? "");

  const summaryKey = ["manuscript-contributions", userId, projectId, manuscriptId];
  const summaryQuery = useQuery({
    queryKey: summaryKey,
    queryFn: () => manuscriptsApi.contributions(projectId, manuscriptId),
    enabled: Boolean(projectId && manuscriptId && typeof manuscriptsApi.contributions === "function"),
    staleTime: 15000,
  });

  const summary = summaryQuery.data;
  const effectiveVersion = currentVersion ?? summary?.currentVersion;
  const isStale = Boolean(
    summary?.latestSnapshot && effectiveVersion !== undefined && summary.latestSnapshot.sourceVersion !== effectiveVersion,
  );
  const pendingCount = summary?.viewerActionableDeclarations.length ?? 0;
  const attribution = summary?.attributionCheck;
  const attributionUrl = attribution?.checkId
    ? `/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}/integrity?snapshot=${encodeURIComponent(attribution.snapshotId)}&panel=authors`
    : undefined;
  const verifiedNames = attribution?.verifiedNames;

  const projectContributionsUrl = `/projects/${encodeURIComponent(projectId)}?tab=contributions${pendingCount > 0 ? "&contributionTab=pending" : ""}`;

  return (
    <section className="writing-context writing-contributions mc-panel" aria-label={t("Manuscript contributions")}>
      <header className="mc-header space-y-2">
        <div className="mc-header-top">
          <h2>{t("Manuscript contributions")}</h2>
          {effectiveVersion !== undefined ? (
            <span className="mc-version-pill">v{effectiveVersion}</span>
          ) : null}
        </div>
        <p className="mc-subtitle">
          {isVi
            ? "Thống kê phần viết và người tham gia bản thảo này. Khai báo & xác nhận chi tiết được quản lý tập trung tại dự án."
            : "Writing statistics and contributors for this manuscript. Manage full declarations and acknowledgements in Project Contributions."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={projectContributionsUrl}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/50"
          >
            <span>{t("Project Contributions")}</span>
            {pendingCount > 0 ? (
              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">
                {pendingCount} {isVi ? "cần bạn xác nhận" : "pending"}
              </span>
            ) : null}
            <ExternalLink className="ml-auto h-3 w-3 text-muted-foreground" aria-hidden="true" />
          </Link>
          {attributionUrl ? (
            <Button asChild size="sm" variant={attribution?.viewerNeedsDecision ? "secondary" : "outline"} className="h-7 px-2 text-xs">
              <Link to={attributionUrl}>
                {attribution?.viewerNeedsDecision
                  ? (isVi ? "Xác nhận quyền tác giả" : "Confirm authorship")
                  : (isVi ? "Xem khai báo tác giả" : "View authorship declaration")}
              </Link>
            </Button>
          ) : null}
        </div>
        {verifiedNames && (
          <dl className="space-y-1 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs">
            <div className="flex flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">{isVi ? "Tác giả đã xác nhận" : "Confirmed authors"}</dt>
              <dd className="break-words text-muted-foreground">{verifiedNames.authors.join(", ")}</dd>
            </div>
            <div className="flex flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">{isVi ? "Lời cảm ơn trong bản khai" : "Acknowledgements in the declaration"}</dt>
              <dd className="break-words text-muted-foreground">{verifiedNames.acknowledgements.join(", ") || (verifiedNames.hasAcknowledgementText
                ? (isVi ? "Xem nội dung trong bản khai" : "See text in the declaration")
                : (isVi ? "Chưa ghi" : "None recorded"))}</dd>
            </div>
          </dl>
        )}
        {isStale && summary?.latestSnapshot && effectiveVersion !== undefined ? (
          <p className="mc-stale-banner" role="status">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t("Latest saved snapshot is v{{snap}} (draft is v{{curr}}).", {
                snap: summary.latestSnapshot.sourceVersion,
                curr: effectiveVersion,
              })}
            </span>
          </p>
        ) : null}
        {!canWrite ? (
          <p className="mc-readonly-note">{t("Read-only view: you can inspect contributions and evidence without modifying records.")}</p>
        ) : null}
      </header>

      {summaryQuery.isLoading ? (
        <p role="status" className="mc-loading-note">
          {t("Loading manuscript contributions…")}
        </p>
      ) : null}

      {summaryQuery.isError ? (
        <div role="alert" className="mc-error-box">
          <p className="writing-error">{t("Could not load manuscript contributions. Your unsaved edits remain safe.")}</p>
          <Button size="sm" variant="outline" type="button" onClick={() => void summaryQuery.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : null}

      <ManuscriptContributionsOverviewTab
        summary={summary}
        technicalPanel={
          <TechnicalWritingEvidence
            projectId={projectId}
            manuscriptId={manuscriptId}
            canWrite={canWrite}
            prepare={prepare}
            currentVersion={effectiveVersion}
            onNavigateSource={onNavigateSource}
          />
        }
      />
    </section>
  );
}
