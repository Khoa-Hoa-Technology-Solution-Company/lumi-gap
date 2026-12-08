import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  ResearchOutputAccessLevel,
  ResearchOutputInternalRef,
  ResearchOutputItem,
  ResearchOutputKind,
  ResearchOutputLinkedRefs,
  ResearchOutputProvenance,
  ResearchOutputVersionItem,
} from "@trend/shared-types";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  GitBranch,
  Link2,
  Pencil,
  Plus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { downloadBlob } from "@/features/gap-closure/api/gap-closure.api";
import { researchOutcomesApi, type OutcomeReferences } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { OutputGithubReference } from "./output-github-reference";
import {
  canLeaveWorkspace,
  projectSectionHref,
  useUnsavedWorkspace,
  WorkspaceError,
  WorkspaceLoading,
} from "./workspace-common";

const kinds = {
  DATASET: ["Bộ dữ liệu", "Dataset"],
  SOURCE_CODE: ["Mã nguồn", "Source code"],
  EXPERIMENT_RESULT: ["Kết quả thực nghiệm", "Experiment results"],
  NOTEBOOK: ["Notebook", "Notebook"],
  AI_MODEL: ["Mô hình AI/ML", "AI/ML model"],
  RESEARCH_SOFTWARE: ["Phần mềm hoặc bản mẫu", "Software or prototype"],
  FIGURE_TABLE: ["Hình / Bảng", "Figure / Table"],
  RESEARCH_REPORT: ["Báo cáo kỹ thuật", "Technical report"],
  MANUSCRIPT_ARTIFACT: ["Tài liệu bản thảo", "Manuscript artifact"],
  OTHER: ["Khác", "Other"],
} satisfies Record<ResearchOutputKind, [string, string]>;

const provenanceLabels = {
  TEAM_CREATED: ["Nhóm tạo", "Team-created"],
  EXTERNAL_SOURCE: ["Tài nguyên đầu vào", "External input"],
  DERIVED_PROCESSED: ["Phát triển từ nguồn khác", "Derived from another source"],
} satisfies Record<ResearchOutputProvenance, [string, string]>;

const accessLabels = {
  PROJECT_PRIVATE: ["Riêng tư trong dự án", "Private to project"],
  RESTRICTED_METADATA_ONLY: ["Thành viên chỉ xem thông tin", "Metadata only for members"],
  EXTERNAL_PUBLIC: ["Nguồn đã công khai bên ngoài", "Source publicly available elsewhere"],
} satisfies Record<ResearchOutputAccessLevel, [string, string]>;

const sourceLabels = {
  EXTERNAL_LINK: ["Liên kết ngoài", "External reference"],
  PROJECT_FILE: ["Tệp dự án", "Project file"],
  GITHUB_REPO: ["GitHub", "GitHub"],
  INTERNAL_REF: ["Tài nguyên LumiGap", "LumiGap resource"],
};

const labelClass = "block space-y-1.5 text-sm font-medium text-foreground";
const selectClass = "project-form-select h-9 w-full font-normal";
type SourceChoice = "URL" | "FILE" | "INTERNAL";
type EditorTarget = "create" | ResearchOutputItem;

function ContributorChipPicker({
  label,
  options,
  values,
  onChange,
  vi,
}: {
  label: string;
  options: { id: string; title: string }[];
  values: string[];
  onChange: (ids: string[]) => void;
  vi: boolean;
}) {
  if (!options.length) return null;
  const selected = new Set(values);
  function toggle(id: string) {
    if (selected.has(id)) onChange(values.filter(item => item !== id));
    else onChange([...values, id]);
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{label}</span>
        {values.length > 0 && (
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => onChange([])}
          >
            {vi ? `Bỏ chọn (${values.length})` : `Clear (${values.length})`}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map(option => {
          const active = selected.has(option.id);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(option.id)}
              className={
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors " +
                (active
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-foreground hover:bg-muted/60")
              }
            >
              {active && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
              <span className="max-w-[16rem] truncate">{option.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ReferenceChecklistGroup({
  label,
  options,
  values,
  onChange,
  vi,
}: {
  label: string;
  options: { id: string; title: string }[];
  values: string[];
  onChange: (ids: string[]) => void;
  vi: boolean;
}) {
  const [open, setOpen] = useState(values.length > 0);
  const [filter, setFilter] = useState("");
  if (!options.length) return null;
  const selected = new Set(values);
  const query = filter.trim().toLocaleLowerCase();
  const visible = query
    ? options.filter(item => item.title.toLocaleLowerCase().includes(query))
    : options;

  function toggle(id: string) {
    if (selected.has(id)) onChange(values.filter(item => item !== id));
    else onChange([...values, id]);
  }

  return (
    <div className="rounded-lg border border-border bg-background">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="truncate">{label}</span>
          <span className="text-muted-foreground font-normal tabular-nums">({options.length})</span>
        </span>
        {values.length > 0 && (
          <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary tabular-nums">
            {vi ? `Đã chọn ${values.length}` : `${values.length} selected`}
          </span>
        )}
      </button>
      {open && (
        <div className="border-t border-border p-2 space-y-2">
          {options.length > 5 && (
            <Input
              type="search"
              value={filter}
              onChange={event => setFilter(event.target.value)}
              placeholder={vi ? "Lọc nhanh…" : "Quick filter…"}
              className="h-8 text-xs"
            />
          )}
          <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
            {visible.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">
                {vi ? "Không có mục phù hợp." : "No matching items."}
              </p>
            ) : (
              visible.map(option => {
                const active = selected.has(option.id);
                return (
                  <label
                    key={option.id}
                    className={
                      "flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-xs transition-colors " +
                      (active ? "bg-primary/5 text-foreground" : "text-foreground/90 hover:bg-muted/50")
                    }
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggle(option.id)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-border accent-primary"
                    />
                    <span className="line-clamp-2 leading-snug">{option.title}</span>
                  </label>
                );
              })
            )}
          </div>
          {values.length > 0 && (
            <div className="flex justify-end border-t border-border/60 pt-1.5">
              <button
                type="button"
                className="text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => onChange([])}
              >
                {vi ? "Bỏ chọn mục này" : "Clear selection"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OutputEditor({
  projectId,
  target,
  close,
  saved,
}: {
  projectId: string;
  target: EditorTarget;
  close: () => void;
  saved: () => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const tr = (v: string, en: string) => (vi ? v : en);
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
  const [versionLabel, setVersionLabel] = useState(
    creating ? "v1" : `v${target.currentVersion.versionNumber + 1}`,
  );
  const [internalKind, setInternalKind] =
    useState<ResearchOutputInternalRef["kind"]>("MANUSCRIPT_SNAPSHOT");
  const [internalId, setInternalId] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [contributorIds, setContributors] = useState<string[]>([]);
  const [refs, setRefs] = useState<ResearchOutputLinkedRefs>({});
  const [clientKey] = useState(() => crypto.randomUUID());
  useUnsavedWorkspace(dirty);

  const references = useWorkspaceResource(
    projectId,
    "outcome-references",
    () => researchOutcomesApi.references(projectId),
    null,
    method === "INTERNAL" || advanced,
  );
  const data = references.isError ? undefined : references.data;
  const internalChoices =
    ({
      MANUSCRIPT: data?.manuscripts.map(item => ({ id: item.id, title: item.name })),
      MANUSCRIPT_SNAPSHOT: data?.snapshots.flatMap(item => {
        const workspace = data.manuscripts.find(manuscript => manuscript.id === item.workspaceId);
        return workspace ? [{ id: item.id, title: `${workspace.name} · ${item.label}` }] : [];
      }),
      REPORT: data?.reports.map(item => ({
        id: item.id,
        title: item.title || item.topic || tr("Báo cáo", "Report"),
      })),
      EVIDENCE: data?.evidence.map(item => ({ id: item.id, title: item.claim })),
    } satisfies Record<
      ResearchOutputInternalRef["kind"],
      { id: string; title: string }[] | undefined
    >)[internalKind] ?? [];

  const oversized = Boolean(file && file.size > 25 * 1024 * 1024);
  const mutation = useMutation({
    mutationFn: () => {
      const source = {
        versionLabel: versionLabel.trim(),
        clientKey,
        linkedRefs: refs,
        externalUrl: method === "URL" ? url.trim() || undefined : undefined,
        doi: doi.trim() || undefined,
        internalRef: method === "INTERNAL" ? { kind: internalKind, id: internalId } : undefined,
      };
      const attached = method === "FILE" ? file : undefined;
      return creating
        ? researchOutcomesApi.createOutput(
            projectId,
            {
              ...source,
              title: title.trim(),
              kind,
              description: description.trim(),
              provenance,
              accessLevel,
              license: license.trim(),
              contributorIds,
            },
            attached,
          )
        : researchOutcomesApi.addOutputVersion(
            projectId,
            target.id,
            {
              ...source,
              expectedVersion: target.currentVersion.versionNumber,
              changeNote: description.trim(),
            },
            attached,
          );
    },
    onSuccess: saved,
  });

  const validSource =
    method === "FILE"
      ? Boolean(file && !oversized)
      : method === "INTERNAL"
        ? Boolean(internalId && data)
        : Boolean(url.trim() || doi.trim());

  function submit(event: FormEvent) {
    event.preventDefault();
    if (validSource && !mutation.isPending) mutation.mutate();
  }

  const referenceGroups: {
    key: keyof Pick<
      ResearchOutputLinkedRefs,
      | "taskIds"
      | "milestoneIds"
      | "researchQuestionIds"
      | "evidenceIds"
      | "snapshotIds"
      | "contributionIds"
    >;
    label: string;
    options: { id: string; title: string }[];
  }[] = data
    ? [
        {
          key: "researchQuestionIds",
          label: tr("Câu hỏi nghiên cứu", "Research questions"),
          options: data.questions,
        },
        { key: "taskIds", label: tr("Công việc", "Tasks"), options: data.tasks },
        { key: "milestoneIds", label: tr("Cột mốc", "Milestones"), options: data.milestones },
        {
          key: "evidenceIds",
          label: tr("Minh chứng nghiên cứu", "Research evidence"),
          options: data.evidence.map(item => ({ id: item.id, title: item.claim })),
        },
        {
          key: "snapshotIds",
          label: tr("Phiên bản bản thảo", "Manuscript snapshots"),
          options: data.snapshots.map(item => ({ id: item.id, title: item.label })),
        },
        {
          key: "contributionIds",
          label: tr("Hồ sơ đóng góp", "Contribution records"),
          options: data.contributions,
        },
      ]
    : [];

  const parentVersionOptions =
    data?.outputVersions
      .filter(item => creating || item.outputId !== target.id)
      .map(item => ({ id: item.id, title: `${item.title} · ${item.versionLabel}` })) ?? [];
  const selectedParentIds = refs.parentOutputVersions?.flatMap(item => item.versionId ?? []) ?? [];
  const linkedCount =
    contributorIds.length +
    referenceGroups.reduce((sum, group) => sum + (refs[group.key]?.length ?? 0), 0) +
    selectedParentIds.length;

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit} onChange={() => setDirty(true)}>
      <div className="flex-none border-b border-border px-5 py-4 pr-12 sm:px-6">
        <DialogTitle className="text-base font-semibold leading-snug">
          {creating
            ? tr("Thêm sản phẩm nghiên cứu", "Add research output")
            : tr("Thêm phiên bản mới", "Add new version") + " · " + target.title}
        </DialogTitle>
        <DialogDescription className="mt-1 text-xs text-muted-foreground">
          {creating
            ? tr(
                "Ghi nhận dữ liệu, mã nguồn, kết quả thực nghiệm hoặc tài nguyên nghiên cứu của dự án.",
                "Record datasets, source code, experiment results, or research resources for this project.",
              )
            : tr(
                "Tải lên hoặc liên kết phiên bản mới cho sản phẩm hiện có.",
                "Upload or link a new version for this output.",
              )}
        </DialogDescription>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        {creating && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass + " sm:col-span-2"}>
              <span>{tr("Tên sản phẩm", "Output title")}</span>
              <Input
                required
                minLength={2}
                maxLength={200}
                placeholder={tr("VD: Bộ dữ liệu thí nghiệm, Mã nguồn huấn luyện…", "e.g. Experiment dataset, Training code…")}
                value={title}
                onChange={event => setTitle(event.target.value)}
              />
            </label>
            <label className={labelClass}>
              <span>{tr("Loại sản phẩm", "Output type")}</span>
              <select
                className={selectClass}
                value={kind}
                onChange={event => setKind(event.target.value as ResearchOutputKind)}
              >
                {Object.entries(kinds).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label[vi ? 0 : 1]}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              <span>{tr("Nguồn gốc", "Provenance")}</span>
              <select
                className={selectClass}
                value={provenance}
                onChange={event => setProvenance(event.target.value as ResearchOutputProvenance)}
              >
                {Object.entries(provenanceLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label[vi ? 0 : 1]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <label className={labelClass}>
          <span>{tr("Nơi lưu trữ", "Storage method")}</span>
          <select
            className={selectClass}
            value={method}
            onChange={event => {
              const value = event.target.value as SourceChoice;
              setMethod(value);
              setGithubOpen(false);
              if (value !== "URL" && accessLevel === "EXTERNAL_PUBLIC") setAccess("PROJECT_PRIVATE");
            }}
          >
            <option value="URL">{tr("Liên kết HTTPS hoặc DOI", "HTTPS link or DOI")}</option>
            <option value="FILE">{tr("Tải tệp từ máy", "Upload a file")}</option>
            <option value="INTERNAL">{tr("Chọn tài nguyên LumiGap", "Choose a LumiGap resource")}</option>
          </select>
        </label>

        {method === "URL" && (
          <div className="space-y-2.5">
            <label className={labelClass}>
              <span>{tr("Liên kết nguồn", "Source URL")}</span>
              <Input
                type="url"
                value={url}
                maxLength={1000}
                placeholder="https://"
                onChange={event => setUrl(event.target.value)}
              />
            </label>
            <button
              type="button"
              aria-expanded={githubOpen}
              onClick={() => setGithubOpen(current => !current)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              {githubOpen ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{tr("Chọn từ GitHub đã kết nối", "Choose from connected GitHub")}</span>
            </button>
            {githubOpen && (
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <OutputGithubReference
                  projectId={projectId}
                  vi={vi}
                  select={value => {
                    setUrl(value);
                    setDirty(true);
                  }}
                />
              </div>
            )}
          </div>
        )}

        {method === "FILE" && (
          <label className={labelClass}>
            <span>{tr("Tệp tải lên (tối đa 25 MB)", "File upload (up to 25 MB)")}</span>
            <Input
              type="file"
              accept=".csv,.tsv,.json,.jsonl,.xlsx,.pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.tex,.bib,.ipynb"
              onChange={event => setFile(event.target.files?.[0])}
            />
            {oversized && (
              <span role="alert" className="text-xs text-destructive">
                {tr(
                  "Dùng kho bên ngoài cho tệp lớn hơn 25 MB.",
                  "Link an external repository for files larger than 25 MB.",
                )}
              </span>
            )}
          </label>
        )}

        {method === "INTERNAL" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              <span>{tr("Loại tài nguyên", "Resource type")}</span>
              <select
                className={selectClass}
                value={internalKind}
                onChange={event => {
                  setInternalKind(event.target.value as ResearchOutputInternalRef["kind"]);
                  setInternalId("");
                }}
              >
                <option value="MANUSCRIPT_SNAPSHOT">
                  {tr("Phiên bản bản thảo", "Manuscript snapshot")}
                </option>
                <option value="MANUSCRIPT">{tr("Bản thảo hiện tại", "Live manuscript")}</option>
                <option value="REPORT">{tr("Báo cáo đã hoàn tất", "Final report")}</option>
                <option value="EVIDENCE">{tr("Minh chứng nghiên cứu", "Research evidence")}</option>
              </select>
            </label>
            <label className={labelClass}>
              <span>{tr("Tài nguyên", "Resource")}</span>
              <select
                required
                className={selectClass}
                value={internalId}
                onChange={event => setInternalId(event.target.value)}
              >
                <option value="">
                  {references.isLoading
                    ? tr("Đang tải…", "Loading…")
                    : tr("Chọn tài nguyên", "Select a resource")}
                </option>
                {internalChoices.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <label className={labelClass}>
          <span>
            {creating
              ? tr("Mô tả", "Description")
              : tr("Thay đổi trong phiên bản này", "Changes in this version")}
          </span>
          <textarea
            className="project-form-textarea min-h-[76px]"
            value={description}
            maxLength={creating ? 4000 : 2000}
            onChange={event => setDescription(event.target.value)}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          {creating && (
            <label className={labelClass}>
              <span>{tr("Quyền truy cập", "Access")}</span>
              <select
                className={selectClass}
                value={accessLevel}
                onChange={event => setAccess(event.target.value as ResearchOutputAccessLevel)}
              >
                {Object.entries(accessLabels)
                  .filter(([value]) => value !== "EXTERNAL_PUBLIC" || method === "URL")
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label[vi ? 0 : 1]}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {method === "URL" && !url.trim() && (
            <label className={labelClass}>
              <span>DOI</span>
              <Input
                value={doi}
                maxLength={200}
                placeholder="10.…"
                onChange={event => setDoi(event.target.value)}
              />
            </label>
          )}
        </div>

        <div className="rounded-lg border border-border bg-muted/20">
          <button
            type="button"
            aria-expanded={advanced}
            onClick={() => setAdvanced(current => !current)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/40"
          >
            <span className="flex items-center gap-2">
              {advanced ? (
                <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              )}
              <span>{tr("Phiên bản & liên kết nghiên cứu", "Version & research links")}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
              <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] border border-border">
                {versionLabel || "v1"}
              </span>
              {linkedCount > 0 && (
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary tabular-nums">
                  +{linkedCount}
                </span>
              )}
            </span>
          </button>

          {advanced && (
            <div className="space-y-4 border-t border-border px-3.5 py-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  <span>{tr("Nhãn phiên bản", "Version label")}</span>
                  <Input
                    required
                    maxLength={80}
                    value={versionLabel}
                    onChange={event => setVersionLabel(event.target.value)}
                  />
                </label>
                {creating && (
                  <label className={labelClass}>
                    <span>{tr("Giấy phép", "License")}</span>
                    <Input
                      value={license}
                      maxLength={120}
                      placeholder="VD: MIT, CC-BY-4.0"
                      onChange={event => setLicense(event.target.value)}
                    />
                  </label>
                )}
                {(method !== "URL" || Boolean(url.trim())) && (
                  <label className={labelClass}>
                    <span>DOI</span>
                    <Input
                      value={doi}
                      maxLength={200}
                      placeholder="10.…"
                      onChange={event => setDoi(event.target.value)}
                    />
                  </label>
                )}
              </div>

              {creating && (
                <ContributorChipPicker
                  label={tr("Người đóng góp khai báo", "Declared contributors")}
                  options={data?.members.map(item => ({ id: item.id, title: item.name })) ?? []}
                  values={contributorIds}
                  onChange={ids => {
                    setContributors(ids);
                    setDirty(true);
                  }}
                  vi={vi}
                />
              )}

              {(referenceGroups.some(g => g.options.length > 0) || parentVersionOptions.length > 0) && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {tr("Liên kết tới tài nguyên nghiên cứu (tùy chọn)", "Link to research records (optional)")}
                  </p>
                  <div className="space-y-1.5">
                    {referenceGroups.map(group => (
                      <ReferenceChecklistGroup
                        key={group.key}
                        label={group.label}
                        options={group.options}
                        values={refs[group.key] ?? []}
                        onChange={ids => {
                          setRefs(current => ({ ...current, [group.key]: ids }));
                          setDirty(true);
                        }}
                        vi={vi}
                      />
                    ))}
                    <ReferenceChecklistGroup
                      label={tr("Phiên bản sản phẩm nguồn", "Parent output versions")}
                      options={parentVersionOptions}
                      values={selectedParentIds}
                      onChange={ids => {
                        setRefs(current => ({
                          ...current,
                          parentOutputVersions: data?.outputVersions
                            .filter(item => ids.includes(item.id))
                            .map(item => ({ outputId: item.outputId, versionId: item.id })),
                        }));
                        setDirty(true);
                      }}
                      vi={vi}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {references.isError && (advanced || method === "INTERNAL") && (
          <WorkspaceError error={references.error} retry={() => void references.refetch()} />
        )}
        {mutation.isError && <WorkspaceError error={mutation.error} />}
      </div>

      <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3.5 sm:px-6">
        <span className="text-xs text-muted-foreground">
          {!validSource
            ? method === "FILE"
              ? tr("Chọn tệp tải lên (≤ 25 MB) để lưu.", "Choose a file (≤ 25 MB) to save.")
              : method === "INTERNAL"
                ? tr("Chọn tài nguyên LumiGap để lưu.", "Select a LumiGap resource to save.")
                : tr("Nhập liên kết nguồn (URL) hoặc DOI để lưu.", "Enter a source URL or DOI to save.")
            : !versionLabel.trim()
              ? tr("Nhập nhãn phiên bản để lưu.", "Enter a version label to save.")
              : ""}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={close}>
            {tr("Hủy", "Cancel")}
          </Button>
          <Button
            type="submit"
            disabled={!validSource || !versionLabel.trim() || mutation.isPending}
          >
            {mutation.isPending ? tr("Đang lưu…", "Saving…") : tr("Lưu", "Save")}
          </Button>
        </div>
      </div>
    </form>
  );
}

function renderInternal(
  projectId: string,
  ref: ResearchOutputInternalRef,
  references?: OutcomeReferences,
) {
  const project = `/projects/${encodeURIComponent(projectId)}`;
  if (ref.kind === "MANUSCRIPT") return `${project}/manuscripts/${ref.id}`;
  if (ref.kind === "MANUSCRIPT_SNAPSHOT") {
    const workspaceId =
      ref.workspaceId ?? references?.snapshots.find(item => item.id === ref.id)?.workspaceId;
    return workspaceId
      ? `${project}/manuscripts/${workspaceId}?snapshot=${ref.id}`
      : `${project}?tab=manuscripts`;
  }
  if (ref.kind === "REPORT") return `/reports/${ref.id}`;
  return projectSectionHref(projectId, "papers", { view: "evidence", evidence: ref.id });
}

function VersionActions({
  projectId,
  outputId,
  version,
  vi,
  canDownload,
}: {
  projectId: string;
  outputId: string;
  version: ResearchOutputVersionItem;
  vi: boolean;
  canDownload: boolean;
}) {
  const download = useMutation({
    mutationFn: () => researchOutcomesApi.download(projectId, outputId, version.versionNumber),
    onSuccess: bytes => downloadBlob(bytes, version.file!.fileName, "application/octet-stream"),
  });
  const source =
    version.externalUrl || (version.doi ? `https://doi.org/${encodeURI(version.doi)}` : null);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {version.internalRef && (
        <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs">
          <Link to={renderInternal(projectId, version.internalRef)}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {vi ? "Mở tài nguyên" : "Open resource"}
          </Link>
        </Button>
      )}
      {source && (
        <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 px-2.5 text-xs">
          <a href={source} target="_blank" rel="noreferrer">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            {vi ? "Mở nguồn" : "Open source"}
          </a>
        </Button>
      )}
      {version.file && canDownload && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 px-2.5 text-xs"
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {vi ? "Tải tệp" : "Download file"}
        </Button>
      )}
      {download.isError && <WorkspaceError error={download.error} retry={() => download.mutate()} />}
    </div>
  );
}

function OutputSettingsDialog({
  projectId,
  item,
  vi,
  close,
  saved,
}: {
  projectId: string;
  item: ResearchOutputItem;
  vi: boolean;
  close: () => void;
  saved: () => void;
}) {
  const tr = (v: string, en: string) => (vi ? v : en);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  const [license, setLicense] = useState(item.license ?? "");
  const [accessLevel, setAccessLevel] = useState(item.accessLevel);
  const [provenance, setProvenance] = useState(item.provenance);
  const [dirty, setDirty] = useState(false);
  useUnsavedWorkspace(dirty);

  const mutation = useMutation({
    mutationFn: () =>
      researchOutcomesApi.updateOutput(projectId, item.id, {
        title: title.trim(),
        description: description.trim(),
        license: license.trim() || null,
        accessLevel,
        provenance,
        expectedUpdatedAt: item.updatedAt,
      }),
    onSuccess: saved,
  });

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onChange={() => setDirty(true)}
      onSubmit={event => {
        event.preventDefault();
        if (!mutation.isPending) mutation.mutate();
      }}
    >
      <div className="flex-none border-b border-border px-5 py-4 pr-12 sm:px-6">
        <DialogTitle className="text-base font-semibold leading-snug">
          {tr("Sửa thông tin sản phẩm", "Edit output details")}
        </DialogTitle>
        <DialogDescription className="mt-1 text-xs text-muted-foreground">
          {item.title}
        </DialogDescription>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass + " sm:col-span-2"}>
            <span>{tr("Tên sản phẩm", "Output title")}</span>
            <Input
              required
              minLength={2}
              maxLength={200}
              value={title}
              onChange={event => setTitle(event.target.value)}
            />
          </label>
          <label className={labelClass}>
            <span>{tr("Nguồn gốc", "Provenance")}</span>
            <select
              className={selectClass}
              value={provenance}
              onChange={event => setProvenance(event.target.value as ResearchOutputProvenance)}
            >
              {Object.entries(provenanceLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label[vi ? 0 : 1]}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            <span>{tr("Quyền truy cập", "Access")}</span>
            <select
              className={selectClass}
              value={accessLevel}
              onChange={event => setAccessLevel(event.target.value as ResearchOutputAccessLevel)}
            >
              {Object.entries(accessLabels)
                .filter(
                  ([key]) =>
                    key !== "EXTERNAL_PUBLIC" ||
                    item.versions.every(version => !version.file && !version.internalRef) ||
                    item.accessLevel === key,
                )
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label[vi ? 0 : 1]}
                  </option>
                ))}
            </select>
          </label>
          <label className={labelClass + " sm:col-span-2"}>
            <span>{tr("Giấy phép", "License")}</span>
            <Input
              maxLength={120}
              placeholder="VD: MIT, CC-BY-4.0"
              value={license}
              onChange={event => setLicense(event.target.value)}
            />
          </label>
          <label className={labelClass + " sm:col-span-2"}>
            <span>{tr("Mô tả", "Description")}</span>
            <textarea
              className="project-form-textarea min-h-[96px]"
              maxLength={4000}
              value={description}
              onChange={event => setDescription(event.target.value)}
            />
          </label>
        </div>
        {mutation.isError && <WorkspaceError error={mutation.error} />}
      </div>

      <div className="flex flex-none items-center justify-end gap-2 border-t border-border bg-card px-5 py-3.5 sm:px-6">
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={close}>
          {tr("Hủy", "Cancel")}
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? tr("Đang lưu…", "Saving…") : tr("Lưu thông tin", "Save details")}
        </Button>
      </div>
    </form>
  );
}

function OutputDetailDialog({
  projectId,
  item,
  vi,
  date,
  highlightVersionId,
  canEditDetails,
  canAddVersion,
  onEditDetails,
  onAddVersion,
  onOpenParent,
  close,
}: {
  projectId: string;
  item: ResearchOutputItem;
  vi: boolean;
  date: Intl.DateTimeFormat;
  highlightVersionId: string | null;
  canEditDetails: boolean;
  canAddVersion: boolean;
  onEditDetails: () => void;
  onAddVersion: () => void;
  onOpenParent: (outputId: string) => void;
  close: () => void;
}) {
  const ix = vi ? 0 : 1;
  const tr = (v: string, en: string) => (vi ? v : en);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-none border-b border-border px-5 py-4 pr-12 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="text-base font-semibold leading-snug text-foreground">
            {item.title}
          </DialogTitle>
          <span className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {item.currentVersion.versionLabel}
          </span>
        </div>
        <DialogDescription className="mt-1 text-xs text-muted-foreground">
          {kinds[item.kind]?.[ix] ?? item.kind} · {provenanceLabels[item.provenance][ix]} ·{" "}
          {accessLabels[item.accessLevel][ix]}
        </DialogDescription>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
        <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
          <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{tr("Nguồn lưu trữ hiện tại", "Current storage")}</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {sourceLabels[item.currentVersion.storageKind]?.[ix] ??
                  item.currentVersion.storageKind}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{tr("Người thêm & cập nhật", "Added & updated")}</dt>
              <dd className="mt-0.5 font-medium text-foreground tabular-nums">
                {item.addedBy.name} · {date.format(new Date(item.updatedAt))}
              </dd>
            </div>
            {item.license && (
              <div>
                <dt className="text-muted-foreground">{tr("Giấy phép", "License")}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{item.license}</dd>
              </div>
            )}
            {Boolean(item.contributors?.length) && (
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">{tr("Người đóng góp khai báo", "Declared contributors")}</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {item.contributors?.map(person => (
                    <span
                      key={person.id}
                      className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-xs text-foreground"
                    >
                      {person.name}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>
          {item.description && (
            <div className="border-t border-border/70 pt-2.5">
              <p className="text-[11px] font-medium text-muted-foreground">{tr("Mô tả", "Description")}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {item.description}
              </p>
            </div>
          )}
        </div>

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <GitBranch className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{tr("Phiên bản & liên kết", "Versions & references")}</span>
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                ({item.versions.length})
              </span>
            </h4>
            {canAddVersion && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-xs"
                onClick={onAddVersion}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {tr("Thêm phiên bản", "Add version")}
              </Button>
            )}
          </div>

          <ul className="space-y-2.5">
            {[...item.versions].reverse().map(version => {
              const highlighted = Boolean(
                highlightVersionId && highlightVersionId === version.versionId,
              );
              return (
                <li
                  key={version.versionId ?? version.versionNumber}
                  className={
                    "space-y-2 rounded-lg border p-3.5 " +
                    (highlighted ? "border-primary/50 bg-primary/5" : "border-border bg-card")
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md bg-muted px-2 py-0.5 font-mono font-medium text-foreground">
                        {version.versionLabel}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {version.addedBy.name} · {date.format(new Date(version.createdAt))}
                      </span>
                      <span className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {version.referenceState === "VERIFIED_IMMUTABLE"
                          ? tr("Cố định đã kiểm tra", "Verified immutable")
                          : version.referenceState === "VERSIONED_UNVERIFIED"
                            ? tr("Có định danh phiên bản", "Versioned reference")
                            : tr("Có thể thay đổi", "Mutable reference")}
                      </span>
                    </div>
                    <VersionActions
                      projectId={projectId}
                      outputId={item.id}
                      version={version}
                      vi={vi}
                      canDownload={item.canDownload !== false}
                    />
                  </div>

                  {version.changeNote && (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
                      {version.changeNote}
                    </p>
                  )}

                  {(version.doi || version.file) && (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {version.doi && <p>DOI: {version.doi}</p>}
                      {version.file && (
                        <p className="break-all font-mono text-[11px]">
                          SHA-256: {version.file.checksumSha256}
                        </p>
                      )}
                    </div>
                  )}

                  {(Boolean(version.linkedRefs?.versions?.length) ||
                    Boolean(version.linkedRefs?.parentOutputVersions?.length)) && (
                    <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
                      {version.linkedRefs?.versions?.map(ref => (
                        <span
                          key={ref.kind + ref.id}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground"
                        >
                          <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {ref.title} · v{ref.version}
                          </span>
                        </span>
                      ))}
                      {version.linkedRefs?.parentOutputVersions?.map(parent => (
                        <button
                          key={parent.versionId ?? parent.outputId}
                          type="button"
                          onClick={() => onOpenParent(parent.outputId)}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                        >
                          <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {tr("Sản phẩm nguồn", "Parent output")} · {parent.versionLabel}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          {canEditDetails && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={onEditDetails}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {tr("Sửa thông tin", "Edit details")}
            </Button>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          {tr("Đóng", "Close")}
        </Button>
      </div>
    </div>
  );
}

export function ResearchOutputsPanel({
  projectId,
  canEdit,
  isOwner,
}: {
  projectId: string;
  canEdit: boolean;
  isOwner: boolean;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const ix = vi ? 0 : 1;
  const tr = (v: string, en: string) => (vi ? v : en);
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [origin, setOrigin] = useState("");
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [detailOutputId, setDetailOutputId] = useState<string | null>(() => params.get("output"));
  const [editingDetailsId, setEditingDetailsId] = useState<string | null>(null);

  const query = useWorkspaceResource(projectId, "research-output-list", () =>
    researchOutcomesApi.listOutputs(projectId),
  );
  const rows = query.isError ? [] : query.data ?? [];

  const linkedOutputParam = params.get("output");
  useEffect(() => {
    if (linkedOutputParam) setDetailOutputId(linkedOutputParam);
  }, [linkedOutputParam]);

  const detailItem = detailOutputId ? rows.find(item => item.id === detailOutputId) ?? null : null;
  const editingDetailsItem = editingDetailsId
    ? rows.find(item => item.id === editingDetailsId) ?? null
    : null;

  const matches = rows.filter(
    item =>
      (!kind || item.kind === kind) &&
      (!origin || item.provenance === origin) &&
      [item.title, item.description, item.currentVersion.doi].some(value =>
        value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
      ),
  );
  const count = rows.filter(item => item.provenance === "TEAM_CREATED").length;
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });

  function refresh() {
    setEditor(null);
    setEditingDetailsId(null);
    void client.invalidateQueries({
      predicate: q =>
        q.queryKey[2] === projectId &&
        (q.queryKey[0] === "project" ||
          ["research-output-list", "outcome-references", "completion-readiness"].includes(
            String(q.queryKey[3]),
          )),
    });
    void client.invalidateQueries({
      predicate: q =>
        q.queryKey[0] === "academic-profile" &&
        ["me", "public", "handle", "portfolio"].includes(String(q.queryKey[1])),
    });
  }

  async function dismissEditor() {
    if (!(await canLeaveWorkspace())) return;
    setEditor(null);
  }

  async function dismissEditDetails() {
    if (!(await canLeaveWorkspace())) return;
    setEditingDetailsId(null);
  }

  function closeDetailDialog() {
    setDetailOutputId(null);
    if (params.has("output") || params.has("outputVersion")) {
      setParams(
        current => {
          const next = new URLSearchParams(current);
          next.delete("output");
          next.delete("outputVersion");
          return next;
        },
        { replace: true },
      );
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {query.data && !query.isError && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {tr(`${count} sản phẩm do nhóm tạo`, `${count} team-created outputs`)}
          </p>
        )}
        {canEdit && (
          <Button size="sm" className="ml-auto gap-1.5" onClick={() => setEditor("create")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {tr("Thêm sản phẩm", "Add output")}
          </Button>
        )}
      </div>

      {/* Create output / Add version popup */}
      {editor && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) void dismissEditor();
          }}
        >
          <DialogContent
            className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0"
            closeLabel={tr("Đóng", "Close")}
            data-no-i18n
          >
            <OutputEditor
              key={editor === "create" ? "new" : editor.id}
              target={editor}
              projectId={projectId}
              close={() => void dismissEditor()}
              saved={refresh}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Edit output metadata popup */}
      {editingDetailsItem && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) void dismissEditDetails();
          }}
        >
          <DialogContent
            className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0"
            closeLabel={tr("Đóng", "Close")}
            data-no-i18n
          >
            <OutputSettingsDialog
              key={`${editingDetailsItem.id}-${editingDetailsItem.updatedAt}`}
              projectId={projectId}
              item={editingDetailsItem}
              vi={vi}
              close={() => void dismissEditDetails()}
              saved={refresh}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Output detail & versions popup */}
      {detailItem && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) closeDetailDialog();
          }}
        >
          <DialogContent
            className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0"
            closeLabel={tr("Đóng", "Close")}
            data-no-i18n
          >
            <OutputDetailDialog
              projectId={projectId}
              item={detailItem}
              vi={vi}
              date={date}
              highlightVersionId={params.get("outputVersion")}
              canEditDetails={canEdit && isOwner}
              canAddVersion={canEdit && (isOwner || Boolean(detailItem.canAddVersion))}
              onEditDetails={() => {
                setDetailOutputId(null);
                setEditingDetailsId(detailItem.id);
              }}
              onAddVersion={() => {
                setDetailOutputId(null);
                setEditor(detailItem);
              }}
              onOpenParent={parentId => setDetailOutputId(parentId)}
              close={closeDetailDialog}
            />
          </DialogContent>
        </Dialog>
      )}

      <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]">
        <Input
          type="search"
          aria-label={tr("Tìm sản phẩm", "Search outputs")}
          placeholder={tr("Tìm tên sản phẩm hoặc DOI", "Search by title or DOI")}
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        <select
          aria-label={tr("Loại sản phẩm", "Output type")}
          className={selectClass}
          value={kind}
          onChange={event => setKind(event.target.value)}
        >
          <option value="">{tr("Tất cả loại", "All types")}</option>
          {Object.entries(kinds).map(([key, value]) => (
            <option key={key} value={key}>
              {value[ix]}
            </option>
          ))}
        </select>
        <select
          aria-label={tr("Nguồn gốc", "Provenance")}
          className={selectClass}
          value={origin}
          onChange={event => setOrigin(event.target.value)}
        >
          <option value="">{tr("Tất cả nguồn gốc", "All origins")}</option>
          {Object.entries(provenanceLabels).map(([key, value]) => (
            <option key={key} value={key}>
              {value[ix]}
            </option>
          ))}
        </select>
      </div>

      {query.isLoading ? (
        <WorkspaceLoading />
      ) : query.isError ? (
        <WorkspaceError error={query.error} retry={() => void query.refetch()} />
      ) : !matches.length ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/15 px-5 py-8 text-center text-sm text-muted-foreground">
          {rows.length
            ? tr("Không có sản phẩm phù hợp với bộ lọc.", "No outputs match the filters.")
            : tr(
                "Thêm sản phẩm hoặc liên kết tài nguyên đã dùng trong nghiên cứu.",
                "Add an output or reference a resource used in the study.",
              )}
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {matches.map(item => (
            <li
              key={item.id}
              id={`output-${item.id}`}
              className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/25 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailOutputId(item.id)}
                    className="min-w-0 text-left text-[15px] font-semibold leading-snug text-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.title}
                  </button>
                  <span className="rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {item.currentVersion.versionLabel}
                  </span>
                  <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {kinds[item.kind]?.[ix] ?? item.kind}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground tabular-nums">
                  {provenanceLabels[item.provenance][ix]} ·{" "}
                  {sourceLabels[item.currentVersion.storageKind]?.[ix] ??
                    item.currentVersion.storageKind}{" "}
                  · {accessLabels[item.accessLevel][ix]} · {item.addedBy.name} ·{" "}
                  {date.format(new Date(item.updatedAt))}
                </p>

                {item.description && (
                  <p className="line-clamp-2 max-w-prose text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                )}

                {Boolean(item.contributors?.length) && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {tr("Đóng góp khai báo", "Declared contributors")}:{" "}
                      {item.contributors?.map(person => person.name).join(", ")}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                <VersionActions
                  projectId={projectId}
                  outputId={item.id}
                  version={item.currentVersion}
                  vi={vi}
                  canDownload={item.canDownload !== false}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  onClick={() => setDetailOutputId(item.id)}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {tr("Chi tiết", "Details")} ({item.versions.length})
                  </span>
                </Button>
                {canEdit && isOwner && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 px-2.5 text-xs"
                    onClick={() => setEditingDetailsId(item.id)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tr("Sửa", "Edit")}</span>
                  </Button>
                )}
                {canEdit && (isOwner || item.canAddVersion) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 px-2.5 text-xs"
                    disabled={Boolean(editor)}
                    onClick={() => setEditor(item)}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tr("Thêm phiên bản", "Add version")}</span>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
