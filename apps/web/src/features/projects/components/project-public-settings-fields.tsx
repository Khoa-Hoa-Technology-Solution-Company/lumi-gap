import { useId, useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronRight, Download, ExternalLink, Loader2, Package } from "lucide-react";
import type {
  PublicationAttemptItem,
  PublicationAttemptStatus,
  PublicProjectSettings,
  ResearchOutputItem,
  ResearchOutputKind,
} from "@trend/shared-types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";

export const defaultPublicSettings: PublicProjectSettings = {
  keywords: [], objectives: [], questions: [], outcomes: "", showTeamCounts: false, outputs: [], publications: [],
};

type SharingTab = "outputs" | "publications";
type PublicSettingsPanel = "research" | "sharing";

interface PublicSettingsEditorProps {
  value: PublicProjectSettings;
  onChange: (value: PublicProjectSettings) => void;
  canEdit: boolean;
}

function PublicResearchEditor({
  projectId,
  projectKeywords = [],
  value,
  onChange,
  canEdit,
}: PublicSettingsEditorProps & { projectId: string; projectKeywords?: string[] }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const id = useId();
  const [importing, setImporting] = useState(false);

  async function prefillFromPlan() {
    if (!canEdit || importing) return;
    setImporting(true);
    try {
      const plan = await workspaceApi.plan(projectId);
      const nextKeywords = value.keywords.length
        ? value.keywords
        : projectKeywords.map(k => k.trim().slice(0, 80)).filter(Boolean).slice(0, 10);
      const nextObjectives = value.objectives.length
        ? value.objectives
        : (plan.content.objectives ?? []).map(o => o.trim().slice(0, 300)).filter(Boolean).slice(0, 10);
      const nextQuestions = value.questions.length
        ? value.questions
        : (plan.content.questions ?? []).map(q => q.text.trim().slice(0, 300)).filter(Boolean).slice(0, 10);

      const added =
        (nextKeywords.length > value.keywords.length ? 1 : 0) +
        (nextObjectives.length > value.objectives.length ? 1 : 0) +
        (nextQuestions.length > value.questions.length ? 1 : 0);

      if (!added) {
        toast.info(
          vi
            ? "Các mục đang trống chưa có thêm dữ liệu trong Kế hoạch nghiên cứu."
            : "No additional objectives, questions, or keywords found in the Research Plan.",
        );
        return;
      }

      onChange({
        ...value,
        keywords: nextKeywords,
        objectives: nextObjectives,
        questions: nextQuestions,
      });
      toast.success(
        vi
          ? "Đã điền sẵn từ Kế hoạch nghiên cứu. Kiểm tra lại rồi bấm Lưu quyền riêng tư."
          : "Prefilled from the Research Plan. Review before saving.",
      );
    } catch {
      toast.error(vi ? "Không thể đọc Kế hoạch nghiên cứu lúc này." : "Could not load the Research Plan right now.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {vi
              ? "Lấy nhanh mục tiêu, câu hỏi và từ khóa từ Kế hoạch nghiên cứu."
              : "Quickly prefill objectives, questions, and keywords from your Research Plan."}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1.5 text-xs"
            disabled={importing}
            onClick={() => void prefillFromPlan()}
          >
            {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{vi ? "Điền sẵn từ kế hoạch" : "Prefill from plan"}</span>
          </Button>
        </div>
      )}

      <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor={id + "-objectives"}>{vi ? "Mục tiêu nghiên cứu" : "Research objectives"}</Label>
          <textarea
            id={id + "-objectives"}
            className="project-form-textarea min-h-[76px]"
            rows={3}
            placeholder={vi ? "VD: Xây dựng mô hình phát hiện khoảng trống nghiên cứu…" : "e.g., Build a model to detect research gaps…"}
            value={value.objectives.join("\n")}
            onChange={event =>
              onChange({
                ...value,
                objectives: event.target.value.split("\n").slice(0, 10).map(line => line.slice(0, 300)),
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            {vi ? "Mỗi dòng một mục — hiển thị thành 01, 02… trên trang công khai (tối đa 10 dòng)." : "One per line — shown as 01, 02… on the public page (max 10)."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={id + "-questions"}>{vi ? "Câu hỏi nghiên cứu" : "Research questions"}</Label>
          <textarea
            id={id + "-questions"}
            className="project-form-textarea min-h-[76px]"
            rows={3}
            placeholder={vi ? "VD: Làm thế nào cải thiện độ chính xác trên tập dữ liệu đa ngôn ngữ?" : "e.g., How can accuracy be improved on multilingual datasets?"}
            value={value.questions.join("\n")}
            onChange={event =>
              onChange({
                ...value,
                questions: event.target.value.split("\n").slice(0, 10).map(line => line.slice(0, 300)),
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            {vi ? "Mỗi dòng một câu hỏi — hiển thị thành RQ1, RQ2… trên trang công khai (tối đa 10 dòng)." : "One per line — shown as RQ1, RQ2… on the public page (max 10)."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={id + "-outcomes"}>{vi ? "Tổng kết kết quả" : "Outcome summary"}</Label>
          <textarea
            id={id + "-outcomes"}
            className="project-form-textarea min-h-[84px]"
            rows={3}
            maxLength={2000}
            placeholder={vi ? "Tóm tắt ngắn những kết quả chính hoặc phát hiện nổi bật của đề tài…" : "Briefly summarize the key findings or outcomes of this project…"}
            value={value.outcomes}
            onChange={event => onChange({ ...value, outcomes: event.target.value })}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={id + "-keywords"}>{vi ? "Từ khóa công khai" : "Public keywords"}</Label>
          <textarea
            id={id + "-keywords"}
            className="project-form-textarea min-h-[64px]"
            rows={2}
            placeholder={vi ? "VD: Information Retrieval\nLarge Language Models" : "e.g., Information Retrieval\nLarge Language Models"}
            value={value.keywords.join("\n")}
            onChange={event =>
              onChange({
                ...value,
                keywords: event.target.value.split("\n").slice(0, 10).map(line => line.slice(0, 80)),
              })
            }
          />
          <p className="text-xs text-muted-foreground">
            {vi ? "Mỗi dòng một từ khóa (tối đa 10 từ)." : "One keyword per line (max 10)."}
          </p>
        </div>
      </fieldset>
    </div>
  );
}

const OUTPUT_KIND_LABELS: Record<ResearchOutputKind, [string, string]> = {
  DATASET: ["Bộ dữ liệu", "Dataset"],
  SOURCE_CODE: ["Mã nguồn", "Source code"],
  EXPERIMENT_RESULT: ["Kết quả thực nghiệm", "Experiment results"],
  NOTEBOOK: ["Notebook", "Notebook"],
  AI_MODEL: ["Mô hình AI/ML", "AI/ML model"],
  RESEARCH_SOFTWARE: ["Phần mềm / bản mẫu", "Software / prototype"],
  FIGURE_TABLE: ["Hình / Bảng", "Figure / Table"],
  RESEARCH_REPORT: ["Báo cáo kỹ thuật", "Technical report"],
  MANUSCRIPT_ARTIFACT: ["Tài liệu bản thảo", "Manuscript artifact"],
  OTHER: ["Khác", "Other"],
};

const PUB_STATUS_LABELS: Record<PublicationAttemptStatus, [string, string]> = {
  NOT_SUBMITTED: ["Chưa nộp", "Not submitted"],
  SUBMITTED: ["Đã nộp", "Submitted"],
  UNDER_REVIEW: ["Đang phản biện", "Under review"],
  REVISION_REQUESTED: ["Yêu cầu chỉnh sửa", "Revision requested"],
  RESUBMITTED: ["Đã nộp lại", "Resubmitted"],
  ACCEPTED: ["Được chấp nhận", "Accepted"],
  REJECTED: ["Bị từ chối", "Rejected"],
  WITHDRAWN: ["Đã rút bài", "Withdrawn"],
  PUBLISHED: ["Đã công bố", "Published"],
};

function outputExternalLink(item: ResearchOutputItem): string | null {
  const v = item.currentVersion;
  if (v.externalUrl) return v.externalUrl;
  if (v.githubRepo?.owner && v.githubRepo?.repo) {
    return `https://github.com/${encodeURIComponent(v.githubRepo.owner)}/${encodeURIComponent(v.githubRepo.repo)}`;
  }
  if (v.doi) return `https://doi.org/${encodeURI(v.doi)}`;
  return null;
}

// A link the owner can preview may still be ineligible for the public page.
function canShareOutputLink(item: ResearchOutputItem) {
  const version = item.currentVersion;
  if (item.accessLevel === "RESTRICTED_METADATA_ONLY" || version.storageKind === "PROJECT_FILE" || version.storageKind === "INTERNAL_REF") return false;
  if (version.doi) return true;
  if (!version.externalUrl) return false;
  try {
    const url = new URL(version.externalUrl);
    return url.protocol === "https:" && !url.port && !url.username && !url.password && !url.search && !url.hash &&
      !/^\/(?:api\/|private\/|uploads\/)/i.test(url.pathname) && !/(?:^|\.)r2\.cloudflarestorage\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}

function outputPreviewLink(projectId: string, item: ResearchOutputItem): { href: string; external: boolean; labelVi: string; labelEn: string } | null {
  const ext = outputExternalLink(item);
  if (ext) return { href: ext, external: true, labelVi: "Xem nguồn", labelEn: "Open link" };
  const ref = item.currentVersion.internalRef;
  if (ref?.kind === "MANUSCRIPT") {
    return {
      href: `/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(ref.id)}`,
      external: false,
      labelVi: "Xem bản thảo",
      labelEn: "Open manuscript",
    };
  }
  if (ref?.kind === "MANUSCRIPT_SNAPSHOT" && ref.workspaceId) {
    return {
      href: `/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(ref.workspaceId)}?snapshot=${encodeURIComponent(ref.id)}`,
      external: false,
      labelVi: "Xem bản thảo",
      labelEn: "Open snapshot",
    };
  }
  return {
    href: `/projects/${encodeURIComponent(projectId)}?tab=outcomes&outcomeTab=outputs`,
    external: false,
    labelVi: "Xem chi tiết",
    labelEn: "View details",
  };
}

function PublicSharingEditor({ projectId, value, onChange, canEdit }: PublicSettingsEditorProps & { projectId: string }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const ix = vi ? 0 : 1;
  const id = useId();
  const [kind, setKind] = useState<SharingTab>("outputs");
  const outputQuery = useWorkspaceResource(projectId, "research-output-list", () => researchOutcomesApi.listOutputs(projectId), null, kind === "outputs");
  const publicationQuery = useWorkspaceResource(projectId, "publication-attempts", () => researchOutcomesApi.listAttempts(projectId), null, kind === "publications");

  const outputs = (outputQuery.data ?? []).filter(item => !item.archived && item.currentVersion.versionId);
  const allAttempts = publicationQuery.data ?? [];
  const publishedAttempts = allAttempts.filter(
    item => item.status === "PUBLISHED" && item.version && item.publishedTitle && (item.publicationUrl || item.doi),
  );
  const unpublishedAttempts = allAttempts.filter(
    item => !(item.status === "PUBLISHED" && item.version && item.publishedTitle && (item.publicationUrl || item.doi)),
  );

  const query = kind === "outputs" ? outputQuery : publicationQuery;
  const outdated = !query.isSuccess ? [] : kind === "outputs"
    ? value.outputs.filter(row => !outputs.some(item => item.id === row.id && item.currentVersion.versionId === row.versionId))
    : value.publications.filter(row => !publishedAttempts.some(item => item.id === row.id && item.version === row.version));

  const toggleOutput = (item: ResearchOutputItem, checked: boolean) => {
    const versionId = item.currentVersion.versionId!;
    const remaining = value.outputs.filter(row => row.id !== item.id);
    if (!checked) {
      onChange({ ...value, outputs: remaining });
      return;
    }
    onChange({
      ...value,
      outputs: [...remaining, { id: item.id, versionId, exposure: "METADATA", description: "" }],
    });
  };

  const toggleOutputLinkExposure = (outputId: string, showLink: boolean) => {
    onChange({
      ...value,
      outputs: value.outputs.map(row => row.id === outputId ? { ...row, exposure: showLink ? "LINK" : "METADATA" } : row),
    });
  };

  const togglePublication = (item: PublicationAttemptItem, checked: boolean) => {
    const version = item.version!;
    const remaining = value.publications.filter(row => row.id !== item.id);
    onChange({
      ...value,
      publications: checked ? [...remaining, { id: item.id, version }] : remaining,
    });
  };

  return (
    <div className="space-y-3">
      <Tabs idBase={id} label={t("projectPublic.sharingTitle")} value={kind} onValueChange={setKind}
        items={[
          { value: "outputs", label: t("projectPublic.outputs"), count: value.outputs.length },
          { value: "publications", label: t("projectPublic.publications"), count: value.publications.length },
        ]} />

      <TabPanel idBase={id} value={kind} className="space-y-3">
        {query.isError ? (
          <p role="alert" className="text-sm text-destructive">{t(kind === "outputs" ? "projectPublic.outputsError" : "projectPublic.publicationsError")}</p>
        ) : query.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : kind === "outputs" ? (
          !outputs.length ? (
            <p className="py-3 text-sm text-muted-foreground">{t("projectPublic.outputsEmpty")}</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {outputs.map(item => {
                const versionId = item.currentVersion.versionId!;
                const selection = value.outputs.find(row => row.id === item.id && row.versionId === versionId);
                const checked = Boolean(selection);
                const extLink = canShareOutputLink(item);
                const preview = outputPreviewLink(projectId, item);
                const kindLabel = OUTPUT_KIND_LABELS[item.kind]?.[ix] ?? item.kind;
                const fileName = item.currentVersion.file?.fileName;
                return (
                  <li key={item.id} className="py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          disabled={!canEdit}
                          checked={checked}
                          onChange={event => toggleOutput(item, event.target.checked)}
                        />
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium text-foreground break-words">{item.title}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {kindLabel}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {item.currentVersion.versionLabel}
                            </span>
                          </span>
                          {item.description && (
                            <span className="block line-clamp-1 text-xs text-muted-foreground">{item.description}</span>
                          )}
                          <span className="block text-[11px] text-muted-foreground">
                            {extLink
                              ? (vi ? "Liên kết ngoài" : "External link")
                              : fileName
                                ? `${vi ? "Tệp nội bộ" : "Internal file"}: ${fileName} · ${vi ? "chỉ hiện tên & mô tả" : "metadata only"}`
                                : (vi ? "Tài nguyên LumiGap · chỉ hiện tên & mô tả (không lộ nội bộ)" : "LumiGap resource · metadata only")}
                          </span>
                        </span>
                      </label>
                      {preview && (
                        preview.external ? (
                          <a
                            href={preview.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            <span>{vi ? preview.labelVi : preview.labelEn}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <Link
                            to={preview.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            <span>{vi ? preview.labelVi : preview.labelEn}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </Link>
                        )
                      )}
                    </div>
                    {checked && (extLink || selection?.exposure === "LINK") && (
                      <label className="mt-1.5 ml-6 inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={selection?.exposure === "LINK"}
                          onChange={event => toggleOutputLinkExposure(item.id, event.target.checked)}
                        />
                        <span>{extLink
                          ? (vi ? "Kèm đường dẫn ngoài trên trang công khai" : "Include external link on public page")
                          : (vi ? "Đường dẫn không còn đủ điều kiện công khai. Hãy bỏ chọn trước khi lưu." : "This link is no longer eligible for public sharing. Uncheck it before saving.")}</span>
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <div className="space-y-3">
            {publishedAttempts.length > 0 ? (
              <ul className="divide-y divide-border/70">
                {publishedAttempts.map(item => {
                  const version = item.version!;
                  const checked = value.publications.some(row => row.id === item.id && row.version === version);
                  const pubHref = item.publicationUrl || (item.doi ? `https://doi.org/${encodeURI(item.doi)}` : null);
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          disabled={!canEdit}
                          checked={checked}
                          onChange={event => togglePublication(item, event.target.checked)}
                        />
                        <span className="min-w-0 flex-1 space-y-0.5">
                          <span className="block text-sm font-medium text-foreground break-words">{item.publishedTitle}</span>
                          <span className="block text-xs text-muted-foreground break-words">
                            {item.venueName}{item.doi ? ` · DOI: ${item.doi}` : ""}
                          </span>
                        </span>
                      </label>
                      {pubHref && (
                        <a
                          href={pubHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <span>{vi ? "Xem bài" : "Open"}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : unpublishedAttempts.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                {vi
                  ? "Dự án chưa ghi nhận lần nộp hoặc công bố nào."
                  : t("projectPublic.publicationsEmpty")}
              </p>
            ) : null}

            {unpublishedAttempts.length > 0 && (
              <div className="space-y-2 rounded-lg border border-border/70 bg-muted/25 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {vi
                      ? "Chưa ở trạng thái Đã công bố (chỉ bài Đã công bố kèm tiêu đề và DOI/link mới hiển thị công khai):"
                      : "Not yet published (only Published records with title and DOI/URL can appear publicly):"}
                  </p>
                  <Link
                    to={`/projects/${encodeURIComponent(projectId)}?tab=outcomes&outcomeTab=publications`}
                    className="shrink-0 text-xs font-medium text-primary hover:underline"
                  >
                    {vi ? "Cập nhật trạng thái →" : "Update status →"}
                  </Link>
                </div>
                <ul className="divide-y divide-border/60">
                  {unpublishedAttempts.map(item => (
                    <li key={item.id} className="flex items-start justify-between gap-2 py-2 first:pt-1 last:pb-0">
                      <span className="min-w-0 flex-1 text-xs text-foreground/80 break-words">
                        {item.venueName}
                      </span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {PUB_STATUS_LABELS[item.status]?.[ix] ?? item.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {outdated.map(row => (
          <Button key={row.id} type="button" variant="link" size="sm" disabled={!canEdit} className="whitespace-normal px-0 text-left"
            onClick={() => {
              if (kind === "outputs") onChange({ ...value, outputs: value.outputs.filter(item => item.id !== row.id) });
              else onChange({ ...value, publications: value.publications.filter(item => item.id !== row.id) });
            }}>
            {t(kind === "outputs" ? "projectPublic.clearOutput" : "projectPublic.clearPublication")}
          </Button>
        ))}
      </TabPanel>
    </div>
  );
}

export function ProjectPublicSettingsFields({ projectId, projectKeywords, value, onChange, canEdit }: PublicSettingsEditorProps & { projectId: string; projectKeywords?: string[] }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const [panel, setPanel] = useState<PublicSettingsPanel>("research");
  const [isOpen, setIsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const selectedCount = value.outputs.length + value.publications.length;
  const objCount = value.objectives.filter(s => s.trim()).length;
  const rqCount = value.questions.filter(s => s.trim()).length;
  const hasOutcomes = Boolean(value.outcomes.trim());
  const kwCount = value.keywords.filter(s => s.trim()).length;
  const researchParts = [
    objCount ? (vi ? `${objCount} mục tiêu` : `${objCount} objectives`) : "",
    rqCount ? (vi ? `${rqCount} câu hỏi` : `${rqCount} questions`) : "",
    hasOutcomes ? (vi ? "có tổng kết" : "summary") : "",
    kwCount ? (vi ? `${kwCount} từ khóa` : `${kwCount} keywords`) : "",
  ].filter(Boolean);
  const researchDetail = researchParts.length
    ? researchParts.join(" · ")
    : (vi ? "Mục tiêu (01), câu hỏi nghiên cứu (RQ1), tổng kết kết quả & từ khóa" : "Objectives (01), research questions (RQ1), outcome summary & keywords");
  const isResearch = panel === "research";

  function openEditor(event: MouseEvent<HTMLButtonElement>, next: PublicSettingsPanel) {
    trigger.current = event.currentTarget;
    setPanel(next);
    setIsOpen(true);
  }

  return (
    <div className="divide-y divide-border/70 border-y border-border/70" data-no-i18n>
      <button type="button" aria-haspopup="dialog" onClick={event => openEditor(event, "research")}
        className="group flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">
            {vi ? "Nội dung nghiên cứu công khai" : "Public research details"}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{researchDetail}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
      </button>
      <button type="button" aria-haspopup="dialog" onClick={event => openEditor(event, "sharing")}
        className="group flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">{t("projectPublic.sharingTitle")}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {selectedCount ? t("{{count}} selected", { count: selectedCount }) : t("projectPublic.sharingEmpty")}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
      </button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent closeLabel={t("Close")} className="flex max-h-[85vh] max-w-xl flex-col" data-no-i18n
          onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle>
              {isResearch
                ? (vi ? "Nội dung nghiên cứu công khai" : "Public research details")
                : t("projectPublic.sharingTitle")}
            </DialogTitle>
            <DialogDescription>
              {isResearch
                ? (vi
                    ? "Các mục bạn nhập ở đây sẽ hiển thị trực tiếp trên trang công khai của dự án (Mục tiêu 01, Câu hỏi RQ1, Tổng kết kết quả)."
                    : "Items entered here appear directly on the public project page (Objectives, RQs, and Outcome summary).")
                : t("projectPublic.sharingIntro")}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {isResearch ? (
              <PublicResearchEditor projectId={projectId} projectKeywords={projectKeywords} value={value} onChange={onChange} canEdit={canEdit} />
            ) : (
              <PublicSharingEditor projectId={projectId} value={value} onChange={onChange} canEdit={canEdit} />
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            {canEdit && <p className="text-xs text-muted-foreground">{t("projectPublic.saveHint")}</p>}
            <Button type="button" className="ml-auto" onClick={() => setIsOpen(false)}>{t("projectPublic.done")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
