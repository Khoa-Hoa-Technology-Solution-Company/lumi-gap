import { useEffect, useState } from "react";
import type { ContributionArtifactLink, ContributionExternalEvidence, WorkspaceLink } from "@trend/shared-types";
import { Check, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { contributionsApi } from "../api/contributions.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { WorkspaceArtifactPicker, WorkspaceError, WorkspaceLoading, WorkspacePager } from "./workspace-common";

type Kind = "OUTPUT" | "TASK" | "RESEARCH" | "MANUSCRIPT" | "MANUSCRIPT_SNAPSHOT" | "REVIEW" | "EXTERNAL";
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
  const [kind, setKind] = useState<Kind | "">(""), [search, setSearch] = useState(""), [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim(), 220);
  const [selected, setSelected] = useState(""), [link, setLink] = useState<WorkspaceLink | null>(null);
  const [linkLabel, setLinkLabel] = useState("");
  const [url, setUrl] = useState(""), [label, setLabel] = useState(""), [revision, setRevision] = useState(""), [error, setError] = useState("");
  const [scope, setScope] = useState("");
  const [externalKind, setExternalKind] = useState<ContributionExternalEvidence["kind"]>("LINK");
  const outputs = useWorkspaceResource(projectId, "outcome-references", () => researchOutcomesApi.references(projectId), null, kind === "OUTPUT" && !mentorView);
  const tasks = useWorkspaceResource(
    projectId,
    "contribution-task-choices",
    () => workspaceApi.tasks(projectId, { ...(debouncedSearch ? { q: debouncedSearch } : {}), page, pageSize: 20 }),
    { search: debouncedSearch, page },
    kind === "TASK" && !mentorView,
  );
  const research = useWorkspaceResource(projectId, "contribution-evidence-choices", () => contributionsApi.research(projectId, { page, pageSize: 50 }), { page }, kind === "MANUSCRIPT" || kind === "REVIEW");
  const people = useWorkspaceResource(projectId, "contribution-people", () => contributionsApi.people(projectId), undefined, kind === "REVIEW");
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

  const hasDraft = kind === "EXTERNAL"
    ? Boolean(url.trim() || label.trim() || revision.trim() || scope.trim())
    : Boolean(selected || link);
  useEffect(() => {
    onHasDraftChange?.(hasDraft);
    return () => onHasDraftChange?.(false);
  }, [hasDraft, onHasDraftChange]);

  const changeKind = (next: Kind | "") => {
    setKind(next);
    setSelected("");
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

  const addReference = (ref: ContributionArtifactLink, nextLabel: EvidenceLabel) => {
    if (existingRefKeys?.has(`${ref.kind}:${ref.id}`)) {
      setError(t("contributionEditor.duplicateEvidence"));
      return;
    }
    if (onReference(ref, nextLabel) !== false) close();
  };

  const add = () => {
    setError("");
    if (kind === "EXTERNAL") {
      try {
        const parsed = new URL(url.trim());
        if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password || !label.trim()) throw new Error();
        if (existingExternalUrls?.has(parsed.href)) {
          setError(t("contributionEditor.duplicateEvidence"));
          return;
        }
        if (onExternal({ kind: externalKind, url: parsed.href, label: label.trim(), ...(revision.trim() ? { version: revision.trim() } : {}), ...(scope.trim() ? { scope: scope.trim() } : {}) }) !== false) close();
      } catch {
        setError(t("Use a valid HTTP or HTTPS evidence link."));
      }
      return;
    }
    if (kind === "OUTPUT" && !outputs.isError) {
      const item = outputs.data?.outputVersions.find(v => v.id === selected);
      if (item) addReference({ kind: "RESEARCH_OUTPUT_VERSION", id: item.id }, { title: item.title, version: item.versionLabel });
      return;
    }
    if (kind === "TASK" && !tasks.isError) {
      const task = tasks.data?.items.find(item => item.id === selected);
      if (task) addReference({ kind: "TASK", id: task.id }, { title: task.title, version: `v${task.version}` });
      return;
    }
    if (kind === "REVIEW" && !research.isError && !people.isError) {
      const choice = reviewChoices.find(item => `${item.kind}:${item.id}` === selected);
      if (choice) addReference({ kind: choice.kind, id: choice.id }, { title: compactEvidenceTitle(choice.label || t("Academic feedback")), version: choice.version ? `v${choice.version}` : undefined });
      return;
    }
    if (kind === "MANUSCRIPT" && !research.isError) {
      const scopeItem = research.data?.manuscripts.find(item => item.key === selected);
      if (scopeItem) {
        const [sourceKind, id] = scopeItem.key.split(":");
        addReference({ kind: sourceKind === "DRAFT" ? "MANUSCRIPT" : "SUBMISSION", id: id! }, { title: scopeItem.title });
      }
      return;
    }
    if (link) addReference({ kind: link.kind, id: link.id }, { title: linkLabel || t("Linked research artifact") });
  };

  const canAdd = kind === "EXTERNAL" ? Boolean(url.trim() && label.trim()) : Boolean(selected || link);

  return <fieldset className="contribution-evidence-composer" disabled={disabled}>
    <legend className="sr-only">{t("Add evidence")}</legend>
    <label>
      {t("Evidence source")}
      <select value={kind} onChange={event => changeKind(event.target.value as Kind)}>
        <option value="">{t("Choose evidence source")}</option>
        {!mentorView && <>
          <option value="TASK">{t("Task or deliverable")}</option>
          <option value="MANUSCRIPT_SNAPSHOT">{t("Exact manuscript version as evidence")}</option>
          <option value="MANUSCRIPT">{t("Manuscript scope for this work")}</option>
          <option value="RESEARCH">{t("Paper or research content")}</option>
          <option value="OUTPUT">{t("researchContribution.outputVersion")}</option>
        </>}
        {mentorView && <option value="MANUSCRIPT">{t("Manuscript or version")}</option>}
        <option value="REVIEW">{t("Review or mentor feedback")}</option>
        <option value="EXTERNAL">{t("External evidence link")}</option>
      </select>
    </label>

    {kind === "OUTPUT" && (outputs.isLoading ? <WorkspaceLoading /> : outputs.isError ? <WorkspaceError error={outputs.error} retry={() => void outputs.refetch()} /> :
      outputs.data?.outputVersions.length ? (
        <label>{t("researchContribution.outputVersion")}
          <select value={selected} onChange={event => { setSelected(event.target.value); setError(""); }}>
            <option value="">{t("Choose evidence source")}</option>
            {outputs.data.outputVersions.map(item => <option key={item.id} value={item.id}>{item.title} · {item.versionLabel}</option>)}
          </select>
        </label>
      ) : (
        <p className="contribution-field-hint">
          {isVi ? "Dự án chưa có sản phẩm nghiên cứu nào. Bạn có thể chuyển sang Liên kết bên ngoài." : "No research outputs in this project yet. You can switch to External evidence link."}
        </p>
      ))}

    {kind === "TASK" && (
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label={t("Find a related task")}
            maxLength={200}
            value={search}
            placeholder={isVi ? "Lọc công việc theo tiêu đề…" : "Filter tasks by title…"}
            className="w-full pl-8"
            onChange={event => { setSearch(event.target.value); setPage(1); setSelected(""); setError(""); }}
          />
        </div>
        {tasks.isLoading ? (
          <WorkspaceLoading />
        ) : tasks.isError ? (
          <WorkspaceError error={tasks.error} retry={() => void tasks.refetch()} />
        ) : tasks.data?.items.length ? (
          <>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("Related task")}>
              {tasks.data.items.map(task => {
                const isSelected = selected === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => { setSelected(task.id); setError(""); }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                      isSelected ? "bg-primary/10 text-primary font-medium" : "text-foreground hover:bg-muted/50"
                    }`}
                  >
                    <span className="min-w-0 truncate">{task.title}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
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
                : (isVi ? "Dự án chưa có công việc nào trong bảng Công việc." : "This project has no tasks yet.")}
            </p>
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => changeKind("EXTERNAL")}
            >
              {isVi ? "Chuyển sang dán liên kết bên ngoài →" : "Switch to external evidence link →"}
            </button>
          </div>
        )}
      </div>
    )}

    {kind === "RESEARCH" && <WorkspaceArtifactPicker projectId={projectId} value={link} onChange={next => { setLink(next); setError(""); }} onSelectItem={item => setLinkLabel(item?.label ?? "")} allowedKinds={["PAPER", "EVIDENCE", "GAP", "QUESTION", "PLAN", "PLAN_REVISION", "REPORT", "SCREENING"]} />}

    {kind === "MANUSCRIPT_SNAPSHOT" && <>
      <p className="contribution-field-hint">{t("Link only the manuscript this work concerns. Other manuscripts are not included.")}</p>
      <WorkspaceArtifactPicker projectId={projectId} value={link} onChange={next => { setLink(next); setError(""); }} onSelectItem={item => setLinkLabel(item?.label ?? "")} allowedKinds={["MANUSCRIPT_SNAPSHOT"]} />
    </>}

    {kind === "MANUSCRIPT" && <>
      <p className="contribution-field-hint">{t("Link only the manuscript this work concerns. Other manuscripts are not included.")}</p>
      {research.isError ? <WorkspaceError error={research.error} retry={() => void research.refetch()} /> : research.isLoading ? <WorkspaceLoading /> : (
        research.data?.manuscripts.length ? (
          <label>{t("researchContribution.manuscript")}<select value={selected} onChange={event => { setSelected(event.target.value); setError(""); }}><option value="">{t("researchContribution.chooseManuscript")}</option>{research.data.manuscripts.map(scopeItem => <option key={scopeItem.key} value={scopeItem.key}>{scopeItem.title}</option>)}</select></label>
        ) : (
          <p className="contribution-field-hint">{isVi ? "Dự án chưa có bản thảo nào." : "No manuscripts in this project yet."}</p>
        )
      )}
    </>}

    {kind === "REVIEW" && (
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label={t("Choose feedback evidence")}
            maxLength={200}
            value={search}
            placeholder={isVi ? "Lọc theo nội dung, người góp ý, bản thảo…" : "Filter by comment, reviewer, manuscript…"}
            className="w-full pl-8"
            onChange={event => { setSearch(event.target.value); setError(""); }}
          />
        </div>
        {research.isError || people.isError ? (
          <WorkspaceError error={research.error ?? people.error} retry={() => { void research.refetch(); void people.refetch(); }} />
        ) : research.isLoading || people.isLoading ? (
          <WorkspaceLoading />
        ) : filteredReviewChoices.length > 0 ? (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border/70" role="listbox" aria-label={t("Choose feedback evidence")}>
            {filteredReviewChoices.map(item => {
              const value = `${item.kind}:${item.id}`;
              const isSelected = selected === value;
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
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => { setSelected(value); setError(""); }}
                  className={`flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                    isSelected ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted/50"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className={`text-xs leading-snug line-clamp-2 break-words ${isSelected ? "font-medium" : ""}`} title={item.label}>
                      {item.label}
                    </p>
                    <p className="text-[11px] leading-snug text-muted-foreground truncate" title={meta}>
                      {meta}
                    </p>
                  </div>
                  {isSelected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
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

    {kind === "EXTERNAL" && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t("Evidence type")}<select value={externalKind} onChange={event => { setExternalKind(event.target.value as ContributionExternalEvidence["kind"]); setError(""); }}>{["LINK", "REPOSITORY", "COMMIT", "PULL_REQUEST", "DATASET", "EXPERIMENT_REPORT"].map(value => <option key={value} value={value}>{t(`recognition.evidence.${value}`)}</option>)}</select></label>
        <label>{t("Evidence label")}<input maxLength={240} value={label} onChange={event => { setLabel(event.target.value); setError(""); }} placeholder={isVi ? "VD: Notebook phân tích dữ liệu" : "e.g., Data analysis notebook"} /></label>
      </div>
      <label>{t("Evidence URL")}<input type="url" maxLength={2000} value={url} onChange={event => { setUrl(event.target.value); setError(""); }} placeholder="https://…" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t("Commit or source version (optional)")}<input maxLength={160} value={revision} onChange={event => setRevision(event.target.value)} /></label>
        {["REPOSITORY", "COMMIT", "PULL_REQUEST"].includes(externalKind) && <label>{t("Files or changes covered (optional)")}<input maxLength={240} value={scope} onChange={event => setScope(event.target.value)} /></label>}
      </div>
    </>}

    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex items-center gap-2 pt-1">
      <Button type="button" variant="outline" size="sm" disabled={!canAdd} onClick={add}>{t("Add evidence")}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={close}>{t("Cancel evidence selection")}</Button>
    </div>
  </fieldset>;
}
