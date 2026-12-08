import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ResearchOutputAccessLevel, ResearchOutputInternalRef, ResearchOutputItem, ResearchOutputKind, ResearchOutputLinkedRefs, ResearchOutputProvenance, ResearchOutputVersionItem } from "@trend/shared-types";
import { Download, ExternalLink, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { downloadBlob } from "@/features/gap-closure/api/gap-closure.api";
import { researchOutcomesApi, type OutcomeReferences } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { OutputGithubReference } from "./output-github-reference";
import { projectSectionHref, useUnsavedWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";

const kinds = {
  DATASET: ["Bộ dữ liệu", "Dataset"], SOURCE_CODE: ["Mã nguồn", "Source code"],
  EXPERIMENT_RESULT: ["Kết quả thực nghiệm", "Experiment results"], NOTEBOOK: ["Notebook", "Notebook"],
  AI_MODEL: ["Mô hình AI/ML", "AI/ML model"], RESEARCH_SOFTWARE: ["Phần mềm hoặc bản mẫu", "Software or prototype"],
  FIGURE_TABLE: ["Hình / Bảng", "Figure / Table"], RESEARCH_REPORT: ["Báo cáo kỹ thuật", "Technical report"],
  MANUSCRIPT_ARTIFACT: ["Tài liệu bản thảo", "Manuscript artifact"], OTHER: ["Khác", "Other"],
} satisfies Record<ResearchOutputKind, [string, string]>;
const provenanceLabels = {
  TEAM_CREATED: ["Nhóm tạo", "Team-created"], EXTERNAL_SOURCE: ["Tài nguyên đầu vào", "External input"],
  DERIVED_PROCESSED: ["Phát triển từ nguồn khác", "Derived from another source"],
} satisfies Record<ResearchOutputProvenance, [string, string]>;
const accessLabels = {
  PROJECT_PRIVATE: ["Riêng tư trong dự án", "Private to project"],
  RESTRICTED_METADATA_ONLY: ["Thành viên chỉ xem thông tin", "Metadata only for members"],
  EXTERNAL_PUBLIC: ["Nguồn đã công khai bên ngoài", "Source publicly available elsewhere"],
} satisfies Record<ResearchOutputAccessLevel, [string, string]>;
const sourceLabels = {
  EXTERNAL_LINK: ["Liên kết ngoài", "External reference"], PROJECT_FILE: ["Tệp dự án", "Project file"],
  GITHUB_REPO: ["GitHub", "GitHub"], INTERNAL_REF: ["Tài nguyên LumiGap", "LumiGap resource"],
};
const labelClass = "block space-y-1 text-sm font-medium";
const selectClass = "project-form-select w-full font-normal";
type SourceChoice = "URL" | "FILE" | "INTERNAL";
type EditorTarget = "create" | ResearchOutputItem;

function MultiReference({ label, options, values, onChange }: {
  label: string; options: { id: string; title: string }[]; values: string[]; onChange: (ids: string[]) => void;
}) {
  if (!options.length) return null;
  return <label className={labelClass}><span>{label}</span>
    <select multiple className={selectClass + " min-h-20"} value={values}
      onChange={event => onChange([...event.target.selectedOptions].map(option => option.value))}>
      {options.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
    </select>
  </label>;
}

function OutputEditor({ projectId, target, close, saved }: {
  projectId: string; target: EditorTarget; close: () => void; saved: () => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const tr = (v: string, en: string) => vi ? v : en;
  const creating = target === "create";
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ResearchOutputKind>("DATASET");
  const [provenance, setProvenance] = useState<ResearchOutputProvenance>("TEAM_CREATED");
  const [accessLevel, setAccess] = useState<ResearchOutputAccessLevel>("PROJECT_PRIVATE");
  const [method, setMethod] = useState<SourceChoice>("URL");
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState("");
  const [doi, setDoi] = useState("");
  const [license, setLicense] = useState("");
  const [description, setDescription] = useState("");
  const [versionLabel, setVersionLabel] = useState(creating ? "v1" : `v${target.currentVersion.versionNumber + 1}`);
  const [internalKind, setInternalKind] = useState<ResearchOutputInternalRef["kind"]>("MANUSCRIPT_SNAPSHOT");
  const [internalId, setInternalId] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [contributorIds, setContributors] = useState<string[]>([]);
  const [refs, setRefs] = useState<ResearchOutputLinkedRefs>({});
  const [clientKey] = useState(() => crypto.randomUUID());
  useUnsavedWorkspace(dirty);
  const references = useWorkspaceResource(projectId, "outcome-references", () => researchOutcomesApi.references(projectId), null, method === "INTERNAL" || advanced);
  const data = references.isError ? undefined : references.data;
  const internalChoices = ({
    MANUSCRIPT: data?.manuscripts.map(item => ({ id: item.id, title: item.name })),
    MANUSCRIPT_SNAPSHOT: data?.snapshots.flatMap(item => {
      const workspace = data.manuscripts.find(manuscript => manuscript.id === item.workspaceId);
      return workspace ? [{ id: item.id, title: `${workspace.name} · ${item.label}` }] : [];
    }),
    REPORT: data?.reports.map(item => ({ id: item.id, title: item.title || item.topic || tr("Báo cáo", "Report") })),
    EVIDENCE: data?.evidence.map(item => ({ id: item.id, title: item.claim })),
  } satisfies Record<ResearchOutputInternalRef["kind"], { id: string; title: string }[] | undefined>)[internalKind] ?? [];
  const oversized = Boolean(file && file.size > 25 * 1024 * 1024);
  const mutation = useMutation({
    mutationFn: () => {
      const source = {
        versionLabel: versionLabel.trim(), clientKey, linkedRefs: refs,
        externalUrl: method === "URL" ? url.trim() || undefined : undefined,
        doi: doi.trim() || undefined,
        internalRef: method === "INTERNAL" ? { kind: internalKind, id: internalId } : undefined,
      };
      const attached = method === "FILE" ? file : undefined;
      return creating
        ? researchOutcomesApi.createOutput(projectId, { ...source, title: title.trim(), kind, description: description.trim(),
            provenance, accessLevel, license: license.trim(), contributorIds }, attached)
        : researchOutcomesApi.addOutputVersion(projectId, target.id, {
            ...source, expectedVersion: target.currentVersion.versionNumber, changeNote: description.trim(),
          }, attached);
    },
    onSuccess: saved,
  });
  const validSource = method === "FILE" ? Boolean(file && !oversized) : method === "INTERNAL" ? Boolean(internalId && data) : Boolean(url.trim() || doi.trim());
  function submit(event: FormEvent) { event.preventDefault(); if (validSource && !mutation.isPending) mutation.mutate(); }
  const referenceGroups: { key: keyof Pick<ResearchOutputLinkedRefs,"taskIds"|"milestoneIds"|"researchQuestionIds"|"evidenceIds"|"snapshotIds"|"contributionIds">; label: string; options: { id: string; title: string }[] }[] = data ? [
    { key: "researchQuestionIds", label: tr("Câu hỏi nghiên cứu", "Research questions"), options: data.questions },
    { key: "taskIds", label: tr("Công việc", "Tasks"), options: data.tasks },
    { key: "milestoneIds", label: tr("Cột mốc", "Milestones"), options: data.milestones },
    { key: "evidenceIds", label: tr("Minh chứng nghiên cứu", "Research evidence"), options: data.evidence.map(item => ({ id: item.id, title: item.claim })) },
    { key: "snapshotIds", label: tr("Phiên bản bản thảo", "Manuscript snapshots"), options: data.snapshots.map(item => ({ id: item.id, title: item.label })) },
    { key: "contributionIds", label: tr("Hồ sơ đóng góp", "Contribution records"), options: data.contributions },
  ] : [];

  return <form className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5" onSubmit={submit} onChange={() => setDirty(true)}>
    <h3 className="font-semibold">{creating ? tr("Thêm sản phẩm", "Add output") : tr("Thêm phiên bản", "Add version") + " · " + target.title}</h3>
    {creating && <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass + " sm:col-span-2"}><span>{tr("Tên sản phẩm", "Output title")}</span><Input required minLength={2} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label className={labelClass}><span>{tr("Loại sản phẩm", "Output type")}</span><select className={selectClass} value={kind} onChange={event => setKind(event.target.value as ResearchOutputKind)}>
        {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label[vi ? 0 : 1]}</option>)}
      </select></label>
      <label className={labelClass}><span>{tr("Nguồn gốc", "Provenance")}</span><select className={selectClass} value={provenance} onChange={event => setProvenance(event.target.value as ResearchOutputProvenance)}>
        {Object.entries(provenanceLabels).map(([value, label]) => <option key={value} value={value}>{label[vi ? 0 : 1]}</option>)}
      </select></label>
    </div>}
    <label className={labelClass}><span>{tr("Nơi lưu trữ", "Storage method")}</span>
      <select className={selectClass} value={method} onChange={event => { const value = event.target.value as SourceChoice; setMethod(value); setGithubOpen(false); if (value !== "URL" && accessLevel === "EXTERNAL_PUBLIC") setAccess("PROJECT_PRIVATE"); }}>
        <option value="URL">{tr("Liên kết HTTPS hoặc DOI", "HTTPS link or DOI")}</option>
        <option value="FILE">{tr("Tải tệp từ máy", "Upload a file")}</option>
        <option value="INTERNAL">{tr("Chọn tài nguyên LumiGap", "Choose a LumiGap resource")}</option>
      </select>
    </label>
    {method === "URL" && <div className="space-y-2">
      <label className={labelClass}><span>{tr("Liên kết nguồn", "Source URL")}</span><Input type="url" value={url} maxLength={1000} placeholder="https://" onChange={event => setUrl(event.target.value)} /></label>
      <details open={githubOpen} onToggle={event => setGithubOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm text-primary">{tr("Chọn từ GitHub đã kết nối", "Choose from connected GitHub")}</summary>
        {githubOpen && <div className="mt-2"><OutputGithubReference projectId={projectId} vi={vi} select={value => { setUrl(value); setDirty(true); }} /></div>}
      </details>
    </div>}
    {method === "FILE" && <label className={labelClass}><span>{tr("Tệp, tối đa 25 MB", "File, up to 25 MB")}</span>
      <Input type="file" accept=".csv,.tsv,.json,.jsonl,.xlsx,.pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.tex,.bib,.ipynb" onChange={event => setFile(event.target.files?.[0])} />
      {oversized && <span role="alert" className="text-destructive">{tr("Dùng kho bên ngoài cho tệp lớn hơn 25 MB.", "Link an external repository for files larger than 25 MB.")}</span>}
    </label>}
    {method === "INTERNAL" && <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}><span>{tr("Loại tài nguyên", "Resource type")}</span><select className={selectClass} value={internalKind} onChange={event => { setInternalKind(event.target.value as ResearchOutputInternalRef["kind"]); setInternalId(""); }}>
        <option value="MANUSCRIPT_SNAPSHOT">{tr("Phiên bản bản thảo", "Manuscript snapshot")}</option>
        <option value="MANUSCRIPT">{tr("Bản thảo hiện tại", "Live manuscript")}</option>
        <option value="REPORT">{tr("Báo cáo đã hoàn tất", "Final report")}</option>
        <option value="EVIDENCE">{tr("Minh chứng nghiên cứu", "Research evidence")}</option>
      </select></label>
      <label className={labelClass}><span>{tr("Tài nguyên", "Resource")}</span><select required className={selectClass} value={internalId} onChange={event => setInternalId(event.target.value)}>
        <option value="">{references.isLoading ? tr("Đang tải…", "Loading…") : tr("Chọn tài nguyên", "Select a resource")}</option>
        {internalChoices.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
    </div>}
    <label className={labelClass}><span>{creating ? tr("Mô tả", "Description") : tr("Thay đổi trong phiên bản này", "Changes in this version")}</span>
      <textarea className="project-form-textarea" value={description} maxLength={creating ? 4000 : 2000} onChange={event => setDescription(event.target.value)} />
    </label>
    {creating && <label className={labelClass}><span>{tr("Quyền truy cập", "Access")}</span><select className={selectClass} value={accessLevel} onChange={event => setAccess(event.target.value as ResearchOutputAccessLevel)}>
      {Object.entries(accessLabels).filter(([value]) => value !== "EXTERNAL_PUBLIC" || method === "URL").map(([value, label]) => <option key={value} value={value}>{label[vi ? 0 : 1]}</option>)}
    </select></label>}
    {method === "URL" && !url.trim() && <label className={labelClass}><span>DOI</span><Input value={doi} maxLength={200} placeholder="10.…" onChange={event => setDoi(event.target.value)} /></label>}
    <details className="border-t border-border pt-3" open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">{tr("Phiên bản và liên kết nghiên cứu", "Version and research links")}</summary>
      {advanced && <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={labelClass}><span>{tr("Nhãn phiên bản", "Version label")}</span><Input required maxLength={80} value={versionLabel} onChange={event => setVersionLabel(event.target.value)} /></label>
        {(method !== "URL" || Boolean(url.trim())) && <label className={labelClass}><span>DOI</span><Input value={doi} maxLength={200} onChange={event => setDoi(event.target.value)} /></label>}
        {creating && <label className={labelClass}><span>{tr("Giấy phép", "License")}</span><Input value={license} maxLength={120} onChange={event => setLicense(event.target.value)} /></label>}
        {creating && <MultiReference label={tr("Người đóng góp khai báo", "Declared contributors")} options={data?.members.map(item => ({ id: item.id, title: item.name })) ?? []} values={contributorIds} onChange={setContributors} />}
        {referenceGroups.map(group => <MultiReference key={group.key} label={group.label} options={group.options} values={refs[group.key] ?? []} onChange={ids => setRefs({ ...refs, [group.key]: ids })} />)}
        <MultiReference label={tr("Phiên bản sản phẩm nguồn", "Parent output versions")}
          options={data?.outputVersions.filter(item => creating || item.outputId !== target.id).map(item => ({ id: item.id, title: `${item.title} · ${item.versionLabel}` })) ?? []}
          values={refs.parentOutputVersions?.flatMap(item => item.versionId ?? []) ?? []} onChange={ids => setRefs({
            ...refs, parentOutputVersions: data?.outputVersions.filter(item => ids.includes(item.id)).map(item => ({ outputId: item.outputId, versionId: item.id })),
          })} />
      </div>}
    </details>
    {references.isError && (advanced || method === "INTERNAL") && <WorkspaceError error={references.error} retry={() => void references.refetch()} />}
    {mutation.isError && <WorkspaceError error={mutation.error} />}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={close}>{tr("Hủy", "Cancel")}</Button>
      <Button type="submit" disabled={!validSource || !versionLabel.trim() || mutation.isPending}>{mutation.isPending ? tr("Đang lưu…", "Saving…") : tr("Lưu", "Save")}</Button>
    </div>
  </form>;
}

function renderInternal(projectId: string, ref: ResearchOutputInternalRef, references?: OutcomeReferences) {
  const project = `/projects/${encodeURIComponent(projectId)}`;
  if (ref.kind === "MANUSCRIPT") return `${project}/manuscripts/${ref.id}`;
  if (ref.kind === "MANUSCRIPT_SNAPSHOT") {
    const workspaceId = ref.workspaceId ?? references?.snapshots.find(item => item.id === ref.id)?.workspaceId;
    return workspaceId ? `${project}/manuscripts/${workspaceId}?snapshot=${ref.id}` : `${project}?tab=manuscripts`;
  }
  if (ref.kind === "REPORT") return `/reports/${ref.id}`;
  return projectSectionHref(projectId, "papers", { view: "evidence", evidence: ref.id });
}

function VersionActions({ projectId, outputId, version, vi, canDownload }: { projectId: string; outputId: string; version: ResearchOutputVersionItem; vi: boolean; canDownload: boolean }) {
  const download = useMutation({
    mutationFn: () => researchOutcomesApi.download(projectId, outputId, version.versionNumber),
    onSuccess: bytes => downloadBlob(bytes, version.file!.fileName, "application/octet-stream"),
  });
  const source = version.externalUrl || (version.doi ? `https://doi.org/${encodeURI(version.doi)}` : null);
  return <div className="flex flex-wrap items-center gap-2">
    {version.internalRef && <Button asChild variant="ghost" size="sm"><Link to={renderInternal(projectId, version.internalRef)}>{vi ? "Mở tài nguyên" : "Open resource"}</Link></Button>}
    {source && <Button asChild variant="ghost" size="sm"><a href={source} target="_blank" rel="noreferrer"><ExternalLink size={14} />{vi ? "Mở nguồn" : "Open source"}</a></Button>}
    {version.file && canDownload && <Button type="button" variant="outline" size="sm" disabled={download.isPending} onClick={() => download.mutate()}>
      <Download size={14} />{vi ? "Tải tệp" : "Download file"}
    </Button>}
    {download.isError && <WorkspaceError error={download.error} retry={() => download.mutate()} />}
  </div>;
}

function OutputSettings({ projectId, item, vi, saved }: { projectId: string; item: ResearchOutputItem; vi: boolean; saved: () => void }) {
  const tr = (v: string, en: string) => vi ? v : en;
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  const [license, setLicense] = useState(item.license ?? "");
  const [accessLevel, setAccessLevel] = useState(item.accessLevel);
  const [provenance, setProvenance] = useState(item.provenance);
  const mutation = useMutation({
    mutationFn: () => researchOutcomesApi.updateOutput(projectId, item.id, {
      title: title.trim(), description: description.trim(), license: license.trim() || null, accessLevel, provenance, expectedUpdatedAt: item.updatedAt,
    }),
    onSuccess: saved,
  });
  return <details className="text-sm">
    <summary className="cursor-pointer font-medium">{tr("Sửa thông tin sản phẩm", "Edit output details")}</summary>
    <form className="mt-3 grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
      onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
      <label className={labelClass + " sm:col-span-2"}><span>{tr("Tên sản phẩm", "Output title")}</span>
        <Input required minLength={2} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <label className={labelClass}><span>{tr("Nguồn gốc", "Provenance")}</span>
        <select className={selectClass} value={provenance} onChange={event => setProvenance(event.target.value as ResearchOutputProvenance)}>
          {Object.entries(provenanceLabels).map(([key, label]) => <option key={key} value={key}>{label[vi ? 0 : 1]}</option>)}
        </select>
      </label>
      <label className={labelClass}><span>{tr("Quyền truy cập", "Access")}</span>
        <select className={selectClass} value={accessLevel} onChange={event => setAccessLevel(event.target.value as ResearchOutputAccessLevel)}>
          {Object.entries(accessLabels).filter(([key]) => key !== "EXTERNAL_PUBLIC" || item.versions.every(version => !version.file && !version.internalRef) || item.accessLevel === key)
            .map(([key, label]) => <option key={key} value={key}>{label[vi ? 0 : 1]}</option>)}
        </select>
      </label>
      <label className={labelClass}><span>{tr("Giấy phép", "License")}</span><Input maxLength={120} value={license} onChange={event => setLicense(event.target.value)} /></label>
      <label className={labelClass + " sm:col-span-2"}><span>{tr("Mô tả", "Description")}</span>
        <textarea className="project-form-textarea" maxLength={4000} value={description} onChange={event => setDescription(event.target.value)} />
      </label>
      {mutation.isError && <div className="sm:col-span-2"><WorkspaceError error={mutation.error} /></div>}
      <div className="flex justify-end sm:col-span-2"><Button size="sm" type="submit" disabled={mutation.isPending}>{tr("Lưu thông tin", "Save details")}</Button></div>
    </form>
  </details>;
}

export function ResearchOutputsPanel({ projectId, canEdit, isOwner }: { projectId: string; canEdit: boolean; isOwner: boolean }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const ix = vi ? 0 : 1;
  const tr = (v: string, en: string) => vi ? v : en;
  const client = useQueryClient();
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [origin, setOrigin] = useState("");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const query = useWorkspaceResource(projectId, "research-output-list", () => researchOutcomesApi.listOutputs(projectId));
  const rows = query.isError ? [] : query.data ?? [];
  const matches = rows.filter(item => (!kind || item.kind === kind) && (!origin || item.provenance === origin) &&
    [item.title, item.description, item.currentVersion.doi].some(value => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
  const count = rows.filter(item => item.provenance === "TEAM_CREATED").length;
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  function refresh() {
    setEditor(null);
    void client.invalidateQueries({ predicate: query => query.queryKey[2] === projectId &&
      (query.queryKey[0] === "project" || ["research-output-list", "outcome-references", "completion-readiness"].includes(String(query.queryKey[3]))) });
    void client.invalidateQueries({ predicate: query => query.queryKey[0] === "academic-profile" &&
      ["me", "public", "handle", "portfolio"].includes(String(query.queryKey[1])) });
  }
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {query.data && !query.isError && <p className="text-sm text-muted-foreground">{tr(`${count} sản phẩm do nhóm tạo`, `${count} team-created outputs`)}</p>}
      {canEdit && !editor && <Button size="sm" className="ml-auto" onClick={() => setEditor("create")}><Plus size={15} />{tr("Thêm sản phẩm", "Add output")}</Button>}
    </div>
    {editor && <OutputEditor key={editor === "create" ? "new" : editor.id} target={editor} projectId={projectId} close={() => setEditor(null)} saved={refresh} />}
    <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]">
      <Input type="search" aria-label={tr("Tìm sản phẩm", "Search outputs")} placeholder={tr("Tìm tên sản phẩm hoặc DOI", "Search by title or DOI")} value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label={tr("Loại sản phẩm", "Output type")} className={selectClass} value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">{tr("Tất cả loại", "All types")}</option>
        {Object.entries(kinds).map(([key, value]) => <option key={key} value={key}>{value[ix]}</option>)}
      </select>
      <select aria-label={tr("Nguồn gốc", "Provenance")} className={selectClass} value={origin} onChange={event => setOrigin(event.target.value)}>
        <option value="">{tr("Tất cả nguồn gốc", "All origins")}</option>
        {Object.entries(provenanceLabels).map(([key, value]) => <option key={key} value={key}>{value[ix]}</option>)}
      </select>
    </div>
    {query.isLoading ? <WorkspaceLoading /> : query.isError ? <WorkspaceError error={query.error} retry={() => void query.refetch()} /> :
      !matches.length ? <p className="border-y py-6 text-sm text-muted-foreground">{rows.length ? tr("Không có sản phẩm phù hợp.", "No outputs match the filters.") : tr("Thêm sản phẩm hoặc liên kết tài nguyên đã dùng trong nghiên cứu.", "Add an output or reference a resource used in the study.")}</p> :
      <ul className="divide-y border-y">
        {matches.map(item => <li key={item.id} className="space-y-2 break-words py-4" id={`output-${item.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h3 className="font-semibold">{item.title}</h3>
              <p className="text-xs text-muted-foreground">{kinds[item.kind]?.[ix] ?? item.kind} · {provenanceLabels[item.provenance][ix]} · {sourceLabels[item.currentVersion.storageKind]?.[ix] ?? item.currentVersion.storageKind} · {item.currentVersion.versionLabel}</p>
              <p className="text-xs text-muted-foreground">{accessLabels[item.accessLevel][ix]} · {item.addedBy.name} · {date.format(new Date(item.updatedAt))}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <VersionActions projectId={projectId} outputId={item.id} version={item.currentVersion} vi={vi} canDownload={item.canDownload !== false} />
              {canEdit && (isOwner || item.canAddVersion) && <Button type="button" size="sm" variant="outline" disabled={Boolean(editor)} onClick={() => setEditor(item)}>{tr("Thêm phiên bản", "Add version")}</Button>}
            </div>
          </div>
          {item.description && <p className="max-w-prose whitespace-pre-wrap text-sm text-muted-foreground">{item.description}</p>}
          {canEdit && isOwner && <OutputSettings key={item.updatedAt} projectId={projectId} item={item} vi={vi} saved={refresh} />}
          {Boolean(item.contributors?.length) && <p className="text-xs text-muted-foreground">{tr("Đóng góp khai báo", "Declared contributors")} · {item.contributors?.map(person => person.name).join(", ")}</p>}
          <details open={params.get("output") === item.id ? true : undefined} className="text-sm">
            <summary className="cursor-pointer font-medium">{tr("Phiên bản và liên kết", "Versions and references")} · {item.versions.length}</summary>
            <ul className="mt-2 divide-y border-y">
              {[...item.versions].reverse().map(version => <li key={version.versionId ?? version.versionNumber} className={"space-y-1 py-2 " + (params.get("outputVersion") === version.versionId ? "bg-muted/60" : "")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">{version.versionLabel} · {version.addedBy.name} · {date.format(new Date(version.createdAt))} · {
                    version.referenceState === "VERIFIED_IMMUTABLE" ? tr("Phiên bản cố định đã kiểm tra", "Verified immutable reference")
                    : version.referenceState === "VERSIONED_UNVERIFIED" ? tr("Có định danh phiên bản, chưa xác minh", "Unverified versioned reference")
                    : tr("Có thể thay đổi", "Mutable reference")
                  }</p>
                  <VersionActions projectId={projectId} outputId={item.id} version={version} vi={vi} canDownload={item.canDownload !== false} />
                </div>
                {version.changeNote && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{version.changeNote}</p>}
                {version.doi && <p className="text-xs text-muted-foreground">DOI · {version.doi}</p>}
                {version.file && <p className="break-all text-xs text-muted-foreground">SHA-256 · {version.file.checksumSha256}</p>}
                {version.linkedRefs?.versions?.map(ref => <p key={ref.kind + ref.id} className="text-xs text-muted-foreground">
                  {ref.title} · v{ref.version}
                </p>)}
                {version.linkedRefs?.parentOutputVersions?.map(parent => <Link key={parent.versionId ?? parent.outputId}
                  className="block text-xs text-primary" to={projectSectionHref(projectId, "outcomes", { output: parent.outputId })}>
                  {tr("Phiên bản sản phẩm nguồn", "Parent output version")} · {parent.versionLabel}
                </Link>)}
              </li>)}
            </ul>
          </details>
        </li>)}
      </ul>}
  </section>;
}
