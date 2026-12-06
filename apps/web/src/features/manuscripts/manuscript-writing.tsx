import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import type { CreditRole, ManuscriptContributionDraftInput, ManuscriptWritingAllocation, ManuscriptWritingReport } from "@trend/shared-types";
import { manuscriptsApi } from "./manuscripts.api";
import { useAuthStore } from "@/stores/auth-store";
import {
  ContributionEditor,
  type ContributionEditorInitialScope,
} from "@/features/projects/components/work-contributions";
import { CreditRolePicker } from "@/features/projects/components/credit-role-picker";
import { writingMemberColor } from "./writing-source-color";
import {
  ManuscriptContributionsAckTab,
  ManuscriptContributionsContentTab,
  ManuscriptContributionsOverviewTab,
  type OutlineHeading,
} from "./manuscript-contributions-tabs";

function WritingAllocation({ scope, names, compact = false }: { scope: ManuscriptWritingAllocation; names: Map<string, string>; compact?: boolean }) {
  const { t, language } = useI18n();
  const percent = (points: number) => (points / 10000).toLocaleString(language, { style: "percent", maximumFractionDigits: 2 });
  const words = (units: number) => (units / 1000).toLocaleString(language, { maximumFractionDigits: 3 });
  const totalUnits = scope.totalWords * 1000;
  const unknownBasisPoints = scope.unknownBasisPoints ?? (totalUnits ? Math.round((scope.unknownWordUnits / totalUnits) * 10000) : 0);
  const coverage = scope.sourceCoverageBasisPoints ?? (totalUnits ? 10000 - unknownBasisPoints : 0);
  const rows = (scope.members ?? []).map(member => ({
    id: member.userId, name: names.get(member.userId) ?? t("Researcher"), units: member.retainedWordUnits,
    points: member.overallBasisPoints, color: writingMemberColor(member.userId),
  })).sort((a, b) => a.name.localeCompare(b.name, language));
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
        {rows.map(row => <li key={row.id}><span><i aria-hidden="true" style={{ background: row.color }} />{row.name}</span><span>{words(row.units)}</span><span>{percent(row.points)}</span></li>)}
      </ul>
    )}
  </>;
}

export function WritingReportResult({ report, onNavigateSource, onScopeChange }: { report: ManuscriptWritingReport; onNavigateSource?: (file: string, line?: number) => void; onScopeChange?: (scope: ManuscriptContributionDraftInput["scope"]) => void }) {
  const { t, language } = useI18n(), result = report.result;
  const [mode, setMode] = useState<"all" | "files">("all");
  const [fileId, setFileId] = useState<string>();
  const [sectionIndex, setSectionIndex] = useState<number>();
  if (!result) return null;
  const files = result.files.filter(file => file.totalWords);
  const file = files.find(entry => entry.id === fileId);
  const section = sectionIndex === undefined ? undefined : file?.sections?.[sectionIndex];
  const names = new Map(result.members.map(member => [member.userId, member.name]));
  return <div className="writing-contribution-result">
    <div><h4 className="font-semibold">{t("Writing contribution report")}</h4>
      <p className="writing-small">v{report.sourceVersion} · {result.totalWords.toLocaleString(language)} {t("word equivalents")}</p>
    </div>
    {report.isStale && <p role="status" className="writing-notice">{t("The manuscript changed. This report still describes the saved version.")}</p>}
    <div className="writing-report-options" role="group" aria-label={t("Writing report view")}>
      <Button type="button" size="sm" variant={mode === "all" ? "secondary" : "ghost"} aria-pressed={mode === "all"} onClick={() => { setMode("all"); setFileId(undefined); setSectionIndex(undefined); onScopeChange?.(undefined); }}>{t("Whole manuscript")}</Button>
      <Button type="button" size="sm" variant={mode === "files" ? "secondary" : "ghost"} aria-pressed={mode === "files"} onClick={() => setMode("files")}>{t("By file")}</Button>
    </div>
    {mode === "all" ? <WritingAllocation scope={{ ...result, sourceCoverageBasisPoints: result.sourceCoverageBasisPoints ?? result.coverageBasisPoints }} names={names} /> : file ? <>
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
      {files.map(entry => <li key={entry.id}>
        <button type="button" onClick={() => { setFileId(entry.id); setSectionIndex(undefined); onScopeChange?.(entry.members ? { fileId: entry.id } : undefined); }}>
          <span className="break-all">{entry.path}</span><span>{entry.totalWords.toLocaleString(language)} {t("word equivalents")}</span>
        </button>
        <WritingAllocation scope={entry} names={names} compact />
      </li>)}
    </ul> : <p className="writing-small">{t("This version has no eligible prose.")}</p>}
    <p className="writing-small">{t("These figures describe the text retained in this version. They do not measure overall research contribution.")}</p>
    <details><summary>{t("View source details")}</summary><p>{t("Only retained prose is counted. Mixed words are divided by character ownership. Deleted text, comments, bibliography and common LaTeX commands do not add writing credit.")}</p><p>{t("Recorded insertion does not prove intellectual authorship: pasted or AI text may be included. Research, analysis and review must be evaluated separately.")}</p></details>
  </div>;
}

export function TechnicalWritingEvidence({
  projectId,
  manuscriptId,
  canWrite,
  prepare,
  currentVersion,
  existingWritingDraftId,
  onDraftCreated,
}: {
  projectId: string;
  manuscriptId: string;
  canWrite: boolean;
  prepare: () => Promise<string>;
  currentVersion?: number;
  existingWritingDraftId?: string | null;
  onDraftCreated?: () => void;
}) {
  const { t } = useI18n(), client = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  const [reviewingRoles, setReviewingRoles] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<Record<string, CreditRole[]>>({});
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [scope, setScope] = useState<ManuscriptContributionDraftInput["scope"]>();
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
      setScope(undefined);
      setCreated(false);
      setReviewingRoles(false);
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
  const draft = useMutation({
    mutationFn: (payload?: ManuscriptContributionDraftInput) =>
      manuscriptsApi.writingContribution(projectId, manuscriptId, id!, payload),
    onMutate: () => {
      setSelectedId(id!);
    },
    onSuccess: record => {
      setCreated(true);
      setReviewingRoles(false);
      void client.invalidateQueries({ queryKey: ["manuscript-contributions"] });
      onDraftCreated?.();
      if (record?.id) {
        const params = new URLSearchParams({ tab: "contributions", contributionTab: "declarations", contributionId: record.id, editContribution: "1" });
        navigate(`/projects/${encodeURIComponent(projectId)}?${params}`);
      }
    },
  });

  const busy = calculate.isPending || draft.isPending || retry.isPending;
  const pending = busy || detail.data?.status === "QUEUED";

  function selectReport(next: string | null, nextPage = page) {
    if (busy) return;
    setSelectedId(next);
    setScope(undefined);
    setPage(nextPage);
    setCreated(false);
    setReviewingRoles(false);
    setSelectedRoles({});
    setConfirmDuplicate(false);
    calculate.reset();
    draft.reset();
    retry.reset();
  }

  const result = detail.data?.result;
  const scopedFile = scope ? result?.files.find(file => file.id === scope.fileId) : undefined;
  const scopedAllocation = scope ? (scope.sectionIndex === undefined ? scopedFile : scopedFile?.sections?.[scope.sectionIndex]) : result;
  const scopedMembers = (scopedAllocation?.members ?? []).flatMap(member => {
    const full = result?.members.find(item => item.userId === member.userId);
    return full ? [full] : [];
  });
  function startRoleReview() {
    const initial: Record<string, CreditRole[]> = {};
    for (const member of scopedMembers) {
      // Never auto-assign WRITING_ORIGINAL_DRAFT — users must explicitly choose roles.
      initial[member.userId] = [];
    }
    if (userId && !initial[userId]) {
      initial[userId] = [];
    }
    setSelectedRoles(initial);
    setReviewingRoles(true);
  }

  function submitDraft() {
    const participantIds = [...new Set([...scopedMembers.filter(member => selectedRoles[member.userId]?.length).map(m => m.userId), ...(userId ? [userId] : [])])];
    const participants = participantIds.map(uid => ({
      userId: uid,
      roles: selectedRoles[uid] ?? [],
    }));
    draft.mutate({
      participants,
      ...(scope ? { scope } : {}),
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    });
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

      {(history.isError || detail.isError || calculate.isError || draft.isError || retry.isError) ? (
        <div role="alert">
          <p className="writing-error">
            {(draft.error as Error | null)?.message || t("Could not complete writing analysis. Your manuscript is preserved.")}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (calculate.isError && canWrite) calculate.mutate();
              else if (draft.isError && canWrite) submitDraft();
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
        <label className="mc-select-label">
          <span>{t("Writing report version")}</span>
          <select disabled={busy} value={id ?? ""} onChange={e => selectReport(e.target.value)}>
            {selectedId && !history.data.items.some(r => r.id === selectedId) && detail.data ? (
              <option value={selectedId}>{detail.data.snapshotLabel}</option>
            ) : null}
            {history.data.items.map(report => (
              <option value={report.id} key={report.id}>
                {report.snapshotLabel} · v{report.sourceVersion}
              </option>
            ))}
          </select>
        </label>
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
        <>
          <WritingReportResult
            key={detail.data.id}
            report={{
              ...detail.data,
              isStale:
                detail.data.isStale ||
                (currentVersion !== undefined && currentVersion !== detail.data.sourceVersion),
            }}
            onNavigateSource={(fileId, line) => {
              if (!detail.data) return;
              const params = new URLSearchParams({ snapshot: detail.data.snapshotId, file: fileId, ...(line ? { line: String(line) } : {}) });
              navigate(`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}?${params}`);
            }}
            onScopeChange={next => { setScope(next); setReviewingRoles(false); }}
          />

          {canWrite && scopedMembers.length ? (
            <div className="mc-draft-creator">
              {!reviewingRoles ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || created}
                  onClick={startRoleReview}
                >
                  {t(created ? "Contribution draft created" : "Create contribution draft from this report")}
                </Button>
              ) : (
                <div className="mc-role-review-box">
                  <h4>{t("Review CRediT roles before creating draft")}</h4>
                  <p className="mc-small-note">
                    {t("No CRediT role is auto-assigned from text counts. Select applicable roles for each participant or leave empty to edit later.")}
                  </p>
                  {existingWritingDraftId ? (
                    <div className="mc-alert-box is-pending" role="status">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <div>
                        <p>{t("A writing evidence draft already exists for this manuscript.")}</p>
                        <label className="mc-follow-toggle">
                          <input
                            type="checkbox"
                            checked={confirmDuplicate}
                            onChange={e => setConfirmDuplicate(e.target.checked)}
                          />
                          <span>{t("Create an additional draft for this snapshot anyway")}</span>
                        </label>
                      </div>
                    </div>
                  ) : null}
                  {scopedMembers.map(member => (
                    <div key={member.userId} className="mc-role-review-person">
                      <strong>{member.name}</strong>
                      <CreditRolePicker
                        value={selectedRoles[member.userId] ?? []}
                        onChange={roles =>
                          setSelectedRoles(prev => ({ ...prev, [member.userId]: roles }))
                        }
                      />
                    </div>
                  ))}
                  <div className="mc-ack-primary-row">
                    <Button
                      size="sm"
                      type="button"
                      disabled={busy || (Boolean(existingWritingDraftId) && !confirmDuplicate)}
                      onClick={submitDraft}
                    >
                      {t("Confirm and save draft")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      disabled={busy}
                      onClick={() => setReviewingRoles(false)}
                    >
                      {t("Cancel")}
                    </Button>
                  </div>
                </div>
              )}

              {created ? (
                <p className="mc-small-note">
                  <Link className="mc-inline-link" to={`/projects/${projectId}?tab=contributions`}>
                    {t("Open contributions to review and submit")}
                  </Link>
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

type ContributionPanelTab = "overview" | "content" | "ack";

export function ManuscriptWriting({
  projectId,
  manuscriptId,
  canWrite,
  prepare,
  currentVersion,
  manuscriptTitle,
  selectedFileId,
  selectedFilePath,
  activeOutline,
  onNavigateSource,
  defaultTechnicalOpen = false,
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
  const { t } = useI18n();
  const client = useQueryClient();
  const userId = useAuthStore(state => state.user?.id ?? "");
  const [activeTab, setActiveTab] = useState<ContributionPanelTab>("overview");
  const [technicalOpen, setTechnicalOpen] = useState(defaultTechnicalOpen);
  const [declareScope, setDeclareScope] = useState<ContributionEditorInitialScope | null>(null);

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
  const pendingCount =
    (summary?.viewerActionableDeclarations.length ?? 0) +
    (summary?.attributionCheck?.viewerCanDecide ? 1 : 0);

  const refreshAll = () => {
    void client.invalidateQueries({ queryKey: summaryKey });
    void client.invalidateQueries({ queryKey: ["manuscript-writing", userId, projectId, manuscriptId] });
  };

  return (
    <section className="writing-context writing-contributions mc-panel" aria-label={t("Manuscript contributions")}>
      <header className="mc-header">
        <div className="mc-header-top">
          <h2>{t("Manuscript contributions")}</h2>
          {effectiveVersion !== undefined ? (
            <span className="mc-version-pill">v{effectiveVersion}</span>
          ) : null}
        </div>
        <p className="mc-subtitle">
          {t("Evidence-based contribution attribution linked to this manuscript — separate from authorship eligibility.")}
        </p>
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

      {/* 3 Internal Tabs */}
      <div className="mc-tabs" role="tablist" aria-label={t("Manuscript contribution views")}>
        <button
          type="button"
          role="tab"
          id="mc-tab-overview"
          aria-selected={activeTab === "overview"}
          aria-controls="mc-panel-overview"
          className={activeTab === "overview" ? "is-active" : ""}
          onClick={() => setActiveTab("overview")}
        >
          {t("Overview")}
        </button>
        <button
          type="button"
          role="tab"
          id="mc-tab-content"
          aria-selected={activeTab === "content"}
          aria-controls="mc-panel-content"
          className={activeTab === "content" ? "is-active" : ""}
          onClick={() => setActiveTab("content")}
        >
          {t("By Content")}
        </button>
        <button
          type="button"
          role="tab"
          id="mc-tab-ack"
          aria-selected={activeTab === "ack"}
          aria-controls="mc-panel-ack"
          className={activeTab === "ack" ? "is-active" : ""}
          onClick={() => setActiveTab("ack")}
        >
          <span>{t("Acknowledgement")}</span>
          {pendingCount > 0 ? <small className="mc-tab-badge">{pendingCount}</small> : null}
        </button>
      </div>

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

      {activeTab === "overview" ? (
        <ManuscriptContributionsOverviewTab
          summary={summary}
          canWrite={canWrite}
          selectedFilePath={selectedFilePath}
          technicalOpen={technicalOpen}
          onToggleTechnical={() => setTechnicalOpen(open => !open)}
          onOpenDeclare={scope => setDeclareScope(scope)}
          onOpenAcknowledgement={() => setActiveTab("ack")}
          technicalPanel={
            <TechnicalWritingEvidence
              projectId={projectId}
              manuscriptId={manuscriptId}
              canWrite={canWrite}
              prepare={prepare}
              currentVersion={effectiveVersion}
              existingWritingDraftId={summary?.existingWritingDraftId}
              onDraftCreated={refreshAll}
            />
          }
        />
      ) : activeTab === "content" ? (
        <ManuscriptContributionsContentTab
          summary={summary}
          canWrite={canWrite}
          selectedFileId={selectedFileId}
          selectedFilePath={selectedFilePath}
          activeOutline={activeOutline}
          onNavigateSource={onNavigateSource}
          onOpenDeclare={scope => setDeclareScope(scope)}
        />
      ) : (
        <ManuscriptContributionsAckTab
          projectId={projectId}
          manuscriptId={manuscriptId}
          summary={summary}
          canWrite={canWrite}
          onRefresh={refreshAll}
        />
      )}

      {/* Pre-filled Declare Contribution Dialog (reuses ContributionEditor) */}
      <Dialog open={Boolean(declareScope)} onOpenChange={open => { if (!open) setDeclareScope(null); }}>
        <DialogContent className="mc-declare-dialog max-w-2xl max-h-[88vh] overflow-y-auto" closeLabel={t("Close")} data-no-i18n>
          <DialogHeader className="text-left">
            <DialogTitle>{t("Declare manuscript contribution")}</DialogTitle>
            <DialogDescription>
              {manuscriptTitle || summary?.manuscriptTitle || t("Pre-linked to the current manuscript")}
            </DialogDescription>
          </DialogHeader>
          {declareScope ? (
            <ContributionEditor
              key={`${declareScope.manuscriptId}:${declareScope.filePath ?? ""}:${declareScope.sectionHeading ?? ""}`}
              projectId={projectId}
              currentUserId={userId}
              readOnly={!canWrite}
              initialScope={declareScope}
              close={() => setDeclareScope(null)}
              saved={() => {
                setDeclareScope(null);
                toast.success(t("Contribution draft saved."));
                refreshAll();
                setActiveTab("ack");
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
