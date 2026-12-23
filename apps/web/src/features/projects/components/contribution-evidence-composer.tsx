import { useEffect, useState } from "react";
import type { ContributionArtifactLink, ContributionExternalEvidence, WorkspaceLink } from "@trend/shared-types";
import { BookOpen, Check, CheckSquare, FileText, Link2, MessageSquareText, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { contributionsApi } from "../api/contributions.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { WorkspaceArtifactPicker, WorkspaceError, WorkspaceLoading, WorkspacePager } from "./workspace-common";

type TabKey = "TASK" | "MANUSCRIPT" | "RESEARCH" | "REVIEW" | "EXTERNAL";
export type EvidenceLabel = { title: string; version?: string };

export function ContributionEvidenceComposer({
  projectId,
  mentorView,
  disabled,
  existingRefKeys,
  existingExternalUrls,
  onHasDraftChange,
  onReference,
  onExternal,
  close,
}: {
  projectId: string;
  mentorView: boolean;
  disabled: boolean;
  existingRefKeys?: ReadonlySet<string>;
  existingExternalUrls?: ReadonlySet<string>;
  onHasDraftChange?: (hasDraft: boolean) => void;
  onReference: (ref: ContributionArtifactLink, label: EvidenceLabel) => boolean | void;
  onExternal: (item: ContributionExternalEvidence) => boolean | void;
  close: () => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [tab, setTab] = useState<TabKey>(mentorView ? "REVIEW" : "TASK");
  const [manuscriptMode, setManuscriptMode] = useState<"SCOPE" | "SNAPSHOT">("SCOPE");
  const [researchMode, setResearchMode] = useState<"ARTIFACTS" | "OUTPUTS">("ARTIFACTS");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim(), 220);

  // Picker states for artifact/snapshot/external inputs
  const [link, setLink] = useState<WorkspaceLink | null>(null);
  const [linkLabel, setLinkLabel] = useState("");
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [revision, setRevision] = useState("");
  const [scope, setScope] = useState("");
  const [externalKind, setExternalKind] = useState<ContributionExternalEvidence["kind"]>("LINK");
  const [error, setError] = useState("");

  const outputs = useWorkspaceResource(
    projectId,
    "outcome-references",
    () => researchOutcomesApi.references(projectId),
    null,
    tab === "RESEARCH" && researchMode === "OUTPUTS" && !mentorView,
  );
  const tasks = useWorkspaceResource(
    projectId,
    "contribution-task-choices",
    () => workspaceApi.tasks(projectId, { ...(debouncedSearch ? { q: debouncedSearch } : {}), page, pageSize: 20 }),
    { search: debouncedSearch, page },
    tab === "TASK" && !mentorView,
  );
  const research = useWorkspaceResource(
    projectId,
    "contribution-evidence-choices",
    () => contributionsApi.research(projectId, { page, pageSize: 50 }),
    { page },
    (tab === "MANUSCRIPT" && manuscriptMode === "SCOPE") || tab === "REVIEW",
  );
  const people = useWorkspaceResource(
    projectId,
    "contribution-people",
    () => contributionsApi.people(projectId),
    undefined,
    tab === "REVIEW",
  );

  const manuscriptTitleByKey = new Map(
    (research.isError ? [] : research.data?.manuscripts ?? []).map(item => [item.key, item.title]),
  );
  const rawReviewChoices: Array<{
    kind: "HUMAN_REVIEW" | "MENTOR_FEEDBACK";
    id: string;
    label: string;
    version?: number | null;
    actorName?: string;
    manuscriptTitle?: string;
    createdAt?: string;
  }> = [
    ...(people.isError ? [] : people.data?.feedbackReferences ?? []).map(item => ({
      kind: item.kind,
      id: item.id,
      label: item.label.replace(/\s+/g, " ").trim() || t("Academic feedback"),
    })),
    ...(research.isError
      ? []
      : research.data?.items.flatMap(record => {
          if (!record.link || (record.link.kind !== "HUMAN_REVIEW" && record.link.kind !== "MENTOR_FEEDBACK")) return [];
          const cleanText = (record.description || "").replace(/\s+/g, " ").trim() || record.title?.trim() || t("Academic feedback");
          const manuscriptTitle = record.manuscriptKeys.map(key => manuscriptTitleByKey.get(key)).find(Boolean);
          return [{
            kind: record.link.kind,
            id: record.link.id,
            label: cleanText,
            version: record.artifactVersion,
            actorName: record.actor?.name,
            manuscriptTitle,
            createdAt: record.createdAt,
          }];
        }) ?? []),
  ];
  const reviewChoices = rawReviewChoices.filter(
    (item, index, items) => items.findIndex(other => other.id === item.id && other.kind === item.kind) === index,
  );
  const normalizedReviewQuery = debouncedSearch.toLocaleLowerCase(isVi ? "vi" : "en");
  const filteredReviewChoices = normalizedReviewQuery
    ? reviewChoices.filter(item =>
        [item.label, item.actorName ?? "", item.manuscriptTitle ?? "", item.version ? `v${item.version}` : ""]
          .some(value => value.toLocaleLowerCase(isVi ? "vi" : "en").includes(normalizedReviewQuery)),
      )
    : reviewChoices;

  const formatShortDate = (iso?: string) => {
    if (!iso) return undefined;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return undefined;
    return date.toLocaleDateString(isVi ? "vi-VN" : "en-US", { day: "2-digit", month: "2-digit", year: "numeric" });
  };
  const compactEvidenceTitle = (text: string) => (text.length > 120 ? `${text.slice(0, 117).trimEnd()}…` : text);

  const hasDraft = tab === "EXTERNAL"
    ? Boolean(url.trim() || label.trim() || revision.trim() || scope.trim())
    : Boolean(link);
  useEffect(() => {
    onHasDraftChange?.(hasDraft);
    return () => onHasDraftChange?.(false);
  }, [hasDraft, onHasDraftChange]);

  const switchTab = (next: TabKey) => {
    setTab(next);
    setLink(null);
    setLinkLabel("");
    setSearch("");
    setPage(1);
    setUrl("");
    setLabel("");
    setRevision("");
    setScope("");
    setError("");
  };

  const attachReference = (ref: ContributionArtifactLink, nextLabel: EvidenceLabel) => {
    setError("");
    if (existingRefKeys?.has(`${ref.kind}:${ref.id}`)) {
      setError(t("contributionEditor.duplicateEvidence"));
      return;
    }
    if (onReference(ref, nextLabel) !== false) close();
  };

  const attachExternal = () => {
    setError("");
    try {
      const parsed = new URL(url.trim());
      if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password || !label.trim()) throw new Error();
      if (existingExternalUrls?.has(parsed.href)) {
        setError(t("contributionEditor.duplicateEvidence"));
        return;
      }
      if (
        onExternal({
          kind: externalKind,
          url: parsed.href,
          label: label.trim(),
          ...(revision.trim() ? { version: revision.trim() } : {}),
          ...(scope.trim() ? { scope: scope.trim() } : {}),
        }) !== false
      ) {
        close();
      }
    } catch {
      setError(t("Use a valid HTTP or HTTPS evidence link."));
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: typeof CheckSquare }> = mentorView
    ? [
        { key: "REVIEW", label: isVi ? "Góp ý & Phản biện" : "Reviews & feedback", icon: MessageSquareText },
        { key: "MANUSCRIPT", label: isVi ? "Bản thảo" : "Manuscripts", icon: FileText },
        { key: "EXTERNAL", label: isVi ? "Liên kết ngoài" : "External link", icon: Link2 },
      ]
    : [
        { key: "TASK", label: isVi ? "Công việc" : "Tasks", icon: CheckSquare },
        { key: "MANUSCRIPT", label: isVi ? "Bản thảo" : "Manuscripts", icon: FileText },
        { key: "RESEARCH", label: isVi ? "Tài liệu & Sản phẩm" : "Library & outputs", icon: BookOpen },
        { key: "REVIEW", label: isVi ? "Góp ý & Phản biện" : "Reviews & feedback", icon: MessageSquareText },
        { key: "EXTERNAL", label: isVi ? "Liên kết ngoài" : "External link", icon: Link2 },
      ];

  return (
    <fieldset className="contribution-evidence-composer rounded-lg border border-border bg-[var(--pw-sidebar,hsl(var(--muted)/0.3))] p-3.5 space-y-3" disabled={disabled}>
      <legend className="sr-only">{t("Add evidence")}</legend>

      {/* Top quick-pick category tabs + close */}
      <div className="flex items-start justify-between gap-2">
        <div role="tablist" aria-label={t("Evidence source")} className="flex flex-wrap gap-1.5">
          {tabs.map(item => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-primary/40 bg-background text-foreground shadow-2xs ring-1 ring-primary/15"
                    : "border-border/70 bg-background/60 text-muted-foreground hover:bg-background hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label={t("Cancel evidence selection")}
          onClick={close}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* 1. TASKS — 1-click attach */}
      {tab === "TASK" && !mentorView && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label={t("Find a related task")}
              maxLength={200}
              value={search}
              placeholder={isVi ? "Tìm công việc theo tiêu đề (bấm 1 cái để đính kèm)…" : "Search tasks by title (click to attach)…"}
              className="w-full !pl-8"
              onChange={event => { setSearch(event.target.value); setPage(1); setError(""); }}
            />
          </div>
          {tasks.isLoading ? (
            <WorkspaceLoading />
          ) : tasks.isError ? (
            <WorkspaceError error={tasks.error} retry={() => void tasks.refetch()} />
          ) : tasks.data?.items.length ? (
            <>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("Related task")}>
                {tasks.data.items.map(task => {
                  const alreadyAdded = Boolean(existingRefKeys?.has(`TASK:${task.id}`));
                  return (
                    <button
                      key={task.id}
                      type="button"
                      role="option"
                      aria-selected={alreadyAdded}
                      disabled={alreadyAdded}
                      onClick={() => attachReference({ kind: "TASK", id: task.id }, { title: task.title, version: `v${task.version}` })}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                        alreadyAdded
                          ? "bg-muted/40 text-muted-foreground cursor-default"
                          : "text-foreground hover:bg-primary/[0.06]"
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium">{task.title}</span>
                      {alreadyAdded ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Đã đính kèm" : "Attached"}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary">
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Chọn" : "Attach"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <WorkspacePager data={tasks.data} page={page} onPage={setPage} />
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-background px-3 py-3 text-xs text-muted-foreground space-y-1.5">
              <p>
                {debouncedSearch
                  ? (isVi ? `Không tìm thấy công việc khớp "${debouncedSearch}".` : `No tasks matching "${debouncedSearch}".`)
                  : (isVi ? "Dự án chưa có công việc nào." : "This project has no tasks yet.")}
              </p>
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => switchTab("EXTERNAL")}>
                {isVi ? "Chuyển sang dán liên kết ngoài →" : "Switch to external link →"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. MANUSCRIPTS — 1-click scope attach + optional exact snapshot toggle */}
      {tab === "MANUSCRIPT" && (
        <div className="space-y-2.5">
          {!mentorView && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                {manuscriptMode === "SCOPE"
                  ? (isVi ? "Chọn bản thảo liên quan (bấm 1 cái để đính kèm):" : "Pick a related manuscript (click to attach):")
                  : (isVi ? "Chọn một phiên bản (snapshot) cố định của bản thảo:" : "Pick a fixed manuscript snapshot:")}
              </span>
              <button
                type="button"
                onClick={() => { setManuscriptMode(m => (m === "SCOPE" ? "SNAPSHOT" : "SCOPE")); setLink(null); setLinkLabel(""); setError(""); }}
                className="font-medium text-primary hover:underline"
              >
                {manuscriptMode === "SCOPE"
                  ? (isVi ? "Hoặc chọn snapshot cụ thể →" : "Or pick a specific snapshot →")
                  : (isVi ? "← Quay lại danh sách bản thảo" : "← Back to manuscripts")}
              </button>
            </div>
          )}

          {manuscriptMode === "SCOPE" || mentorView ? (
            research.isError ? (
              <WorkspaceError error={research.error} retry={() => void research.refetch()} />
            ) : research.isLoading ? (
              <WorkspaceLoading />
            ) : research.data?.manuscripts.length ? (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("researchContribution.manuscript")}>
                {research.data.manuscripts.map(scopeItem => {
                  const [sourceKind, id] = scopeItem.key.split(":");
                  const refKind = sourceKind === "DRAFT" ? "MANUSCRIPT" as const : "SUBMISSION" as const;
                  const alreadyAdded = Boolean(existingRefKeys?.has(`${refKind}:${id}`));
                  return (
                    <button
                      key={scopeItem.key}
                      type="button"
                      role="option"
                      aria-selected={alreadyAdded}
                      disabled={alreadyAdded}
                      onClick={() => attachReference({ kind: refKind, id: id! }, { title: scopeItem.title })}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                        alreadyAdded
                          ? "bg-muted/40 text-muted-foreground cursor-default"
                          : "text-foreground hover:bg-primary/[0.06]"
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium">{scopeItem.title}</span>
                      {alreadyAdded ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Đã đính kèm" : "Attached"}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary">
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Chọn" : "Attach"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="contribution-field-hint">{isVi ? "Dự án chưa có bản thảo nào." : "No manuscripts in this project yet."}</p>
            )
          ) : (
            <div className="space-y-2.5">
              <WorkspaceArtifactPicker
                projectId={projectId}
                value={link}
                onChange={next => { setLink(next); setError(""); }}
                onSelectItem={item => setLinkLabel(item?.label ?? "")}
                allowedKinds={["MANUSCRIPT_SNAPSHOT"]}
              />
              {link && (
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" onClick={() => attachReference({ kind: link.kind, id: link.id }, { title: linkLabel || t("Linked research artifact") })}>
                    {t("Add evidence")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. LIBRARY & OUTPUTS */}
      {tab === "RESEARCH" && !mentorView && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => { setResearchMode("ARTIFACTS"); setLink(null); setLinkLabel(""); setError(""); }}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${researchMode === "ARTIFACTS" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {isVi ? "Bài báo, khoảng trống & kế hoạch" : "Papers, gaps & plans"}
            </button>
            <button
              type="button"
              onClick={() => { setResearchMode("OUTPUTS"); setLink(null); setLinkLabel(""); setError(""); }}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${researchMode === "OUTPUTS" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {isVi ? "Sản phẩm nghiên cứu" : "Research outputs"}
            </button>
          </div>

          {researchMode === "ARTIFACTS" ? (
            <div className="space-y-2.5">
              <WorkspaceArtifactPicker
                projectId={projectId}
                value={link}
                onChange={next => { setLink(next); setError(""); }}
                onSelectItem={item => setLinkLabel(item?.label ?? "")}
                allowedKinds={["PAPER", "EVIDENCE", "GAP", "QUESTION", "PLAN", "PLAN_REVISION", "REPORT", "SCREENING"]}
              />
              {link && (
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" onClick={() => attachReference({ kind: link.kind, id: link.id }, { title: linkLabel || t("Linked research artifact") })}>
                    {t("Add evidence")}
                  </Button>
                </div>
              )}
            </div>
          ) : outputs.isLoading ? (
            <WorkspaceLoading />
          ) : outputs.isError ? (
            <WorkspaceError error={outputs.error} retry={() => void outputs.refetch()} />
          ) : outputs.data?.outputVersions.length ? (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("researchContribution.outputVersion")}>
              {outputs.data.outputVersions.map(item => {
                const alreadyAdded = Boolean(existingRefKeys?.has(`RESEARCH_OUTPUT_VERSION:${item.id}`));
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={alreadyAdded}
                    disabled={alreadyAdded}
                    onClick={() => attachReference({ kind: "RESEARCH_OUTPUT_VERSION", id: item.id }, { title: item.title, version: item.versionLabel })}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                      alreadyAdded ? "bg-muted/40 text-muted-foreground cursor-default" : "text-foreground hover:bg-primary/[0.06]"
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{item.title}</span>
                      <span className="text-muted-foreground"> · {item.versionLabel}</span>
                    </span>
                    {alreadyAdded ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {isVi ? "Đã đính kèm" : "Attached"}
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-primary">
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        {isVi ? "Chọn" : "Attach"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="contribution-field-hint">
              {isVi ? "Dự án chưa có sản phẩm nghiên cứu nào." : "No research outputs in this project yet."}
            </p>
          )}
        </div>
      )}

      {/* 4. REVIEWS & MENTOR FEEDBACK — 1-click attach */}
      {tab === "REVIEW" && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label={t("Choose feedback evidence")}
              maxLength={200}
              value={search}
              placeholder={isVi ? "Lọc theo nội dung, người góp ý, bản thảo…" : "Filter by comment, reviewer, manuscript…"}
              className="w-full !pl-8"
              onChange={event => { setSearch(event.target.value); setError(""); }}
            />
          </div>
          {research.isError || people.isError ? (
            <WorkspaceError error={research.error ?? people.error} retry={() => { void research.refetch(); void people.refetch(); }} />
          ) : research.isLoading || people.isLoading ? (
            <WorkspaceLoading />
          ) : filteredReviewChoices.length > 0 ? (
            <div className="max-h-52 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("Choose feedback evidence")}>
              {filteredReviewChoices.map(item => {
                const key = `${item.kind}:${item.id}`;
                const alreadyAdded = Boolean(existingRefKeys?.has(key));
                const meta = [
                  item.kind === "MENTOR_FEEDBACK"
                    ? (isVi ? "Góp ý cố vấn" : "Mentor feedback")
                    : (isVi ? "Phản biện" : "Peer review"),
                  item.actorName,
                  item.version ? `v${item.version}` : undefined,
                  item.manuscriptTitle,
                  formatShortDate(item.createdAt),
                ].filter(Boolean).join(" · ");
                return (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={alreadyAdded}
                    disabled={alreadyAdded}
                    onClick={() => attachReference(
                      { kind: item.kind, id: item.id },
                      { title: compactEvidenceTitle(item.label || t("Academic feedback")), version: item.version ? `v${item.version}` : undefined },
                    )}
                    className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition-colors ${
                      alreadyAdded ? "bg-muted/40 text-muted-foreground cursor-default" : "text-foreground hover:bg-primary/[0.06]"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-medium leading-snug line-clamp-2 break-words" title={item.label}>
                        {item.label}
                      </p>
                      <p className="text-[11px] leading-snug text-muted-foreground truncate" title={meta}>
                        {meta}
                      </p>
                    </div>
                    {alreadyAdded ? (
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {isVi ? "Đã đính kèm" : "Attached"}
                      </span>
                    ) : (
                      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] text-primary">
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        {isVi ? "Chọn" : "Attach"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="contribution-field-hint">
              {normalizedReviewQuery
                ? (isVi ? `Không tìm thấy phản hồi khớp "${debouncedSearch}".` : `No feedback matching "${debouncedSearch}".`)
                : t("No permitted feedback on this page.")}
            </p>
          )}
          <WorkspacePager data={research.data} page={page} onPage={setPage} />
        </div>
      )}

      {/* 5. EXTERNAL LINK */}
      {tab === "EXTERNAL" && (
        <div className="space-y-2.5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label>
              {t("Evidence type")}
              <select value={externalKind} onChange={event => { setExternalKind(event.target.value as ContributionExternalEvidence["kind"]); setError(""); }}>
                {["LINK", "REPOSITORY", "COMMIT", "PULL_REQUEST", "DATASET", "EXPERIMENT_REPORT"].map(value => (
                  <option key={value} value={value}>{t(`recognition.evidence.${value}`)}</option>
                ))}
              </select>
            </label>
            <label>
              {t("Evidence label")}
              <input maxLength={240} value={label} onChange={event => { setLabel(event.target.value); setError(""); }} placeholder={isVi ? "VD: Notebook phân tích dữ liệu" : "e.g., Data analysis notebook"} />
            </label>
          </div>
          <label>
            {t("Evidence URL")}
            <input type="url" maxLength={2000} value={url} onChange={event => { setUrl(event.target.value); setError(""); }} placeholder="https://…" />
          </label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label>
              {t("Commit or source version (optional)")}
              <input maxLength={160} value={revision} onChange={event => setRevision(event.target.value)} />
            </label>
            {["REPOSITORY", "COMMIT", "PULL_REQUEST"].includes(externalKind) && (
              <label>
                {t("Files or changes covered (optional)")}
                <input maxLength={240} value={scope} onChange={event => setScope(event.target.value)} />
              </label>
            )}
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <Button type="button" size="sm" disabled={!url.trim() || !label.trim()} onClick={attachExternal}>
              {t("Add evidence")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
    </fieldset>
  );
}
