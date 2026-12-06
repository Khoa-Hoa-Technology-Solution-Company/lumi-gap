import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  PublicationAttemptStatus,
  ResearchCompletionOutcome,
  ResearchOutputKind,
} from "@trend/shared-types";
import { AlertTriangle, CheckCircle2, ExternalLink, GitBranch, Plus, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { projectSectionHref } from "./workspace-common";

type Subview = "outputs" | "publications" | "closeout";

interface Props {
  projectId: string;
  canEdit: boolean;
  isOwner: boolean;
}

const OUTPUT_KINDS: ResearchOutputKind[] = [
  "DATASET",
  "SOURCE_CODE",
  "EXPERIMENT_RESULT",
  "NOTEBOOK",
  "FIGURE_TABLE",
  "RESEARCH_REPORT",
  "MANUSCRIPT_ARTIFACT",
  "OTHER",
];

const ATTEMPT_STATUSES: PublicationAttemptStatus[] = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "REVISION_REQUESTED",
  "RESUBMITTED",
  "ACCEPTED",
  "REJECTED",
  "WITHDRAWN",
  "PUBLISHED",
];

const COMPLETION_OUTCOMES: ResearchCompletionOutcome[] = [
  "COMPLETED_PUBLISHED",
  "COMPLETED_UNDER_REVIEW",
  "COMPLETED_UNPUBLISHED",
  "COMPLETED_INTERNAL_OUTPUT",
  "PAUSED",
  "ENDED_INCOMPLETE",
];

function outputKindLabel(kind: ResearchOutputKind, isVi: boolean): string {
  const map: Record<ResearchOutputKind, [string, string]> = {
    DATASET: ["Dataset", "Dataset"],
    SOURCE_CODE: ["Mã nguồn", "Source code"],
    EXPERIMENT_RESULT: ["Kết quả thực nghiệm", "Experiment result"],
    NOTEBOOK: ["Notebook", "Notebook"],
    FIGURE_TABLE: ["Biểu đồ / Bảng", "Figure / Table"],
    RESEARCH_REPORT: ["Báo cáo nghiên cứu", "Research report"],
    MANUSCRIPT_ARTIFACT: ["Tài liệu bản thảo", "Manuscript artifact"],
    OTHER: ["Sản phẩm khác", "Other artifact"],
  };
  return map[kind][isVi ? 0 : 1];
}

function attemptStatusLabel(status: PublicationAttemptStatus, isVi: boolean): string {
  const map: Record<PublicationAttemptStatus, [string, string]> = {
    NOT_SUBMITTED: ["Chưa gửi", "Not submitted"],
    SUBMITTED: ["Đã gửi", "Submitted"],
    UNDER_REVIEW: ["Đang phản biện", "Under review"],
    REVISION_REQUESTED: ["Yêu cầu chỉnh sửa", "Revision requested"],
    RESUBMITTED: ["Đã gửi lại", "Resubmitted"],
    ACCEPTED: ["Được chấp nhận", "Accepted"],
    REJECTED: ["Bị từ chối", "Rejected"],
    WITHDRAWN: ["Đã rút bài", "Withdrawn"],
    PUBLISHED: ["Đã công bố", "Published"],
  };
  return map[status][isVi ? 0 : 1];
}

function outcomeLabel(outcome: ResearchCompletionOutcome, isVi: boolean): string {
  const map: Record<ResearchCompletionOutcome, [string, string]> = {
    COMPLETED_PUBLISHED: ["Hoàn thành nghiên cứu và đã công bố", "Completed & published"],
    COMPLETED_UNDER_REVIEW: ["Hoàn thành nghiên cứu, đang chờ phản biện", "Completed, publication under review"],
    COMPLETED_UNPUBLISHED: ["Hoàn thành nghiên cứu, chưa gửi bài", "Completed without publication"],
    COMPLETED_INTERNAL_OUTPUT: ["Hoàn thành sản phẩm nghiên cứu nội bộ", "Completed internal research output"],
    PAUSED: ["Tạm dừng nghiên cứu", "Paused"],
    ENDED_INCOMPLETE: ["Kết thúc khi chưa đạt toàn bộ mục tiêu", "Ended early / incomplete"],
  };
  return map[outcome][isVi ? 0 : 1];
}

const selectClass =
  "rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ProjectOutcomesWorkspace({ projectId, canEdit, isOwner }: Props) {
  const { language } = useI18n();
  const isVi = language === "vi";
  const qc = useQueryClient();

  const [subview, setSubview] = useState<Subview>("outputs");

  // Outputs state
  const [outputSearch, setOutputSearch] = useState("");
  const [outputKindFilter, setOutputKindFilter] = useState<string>("ALL");
  const [addOutputOpen, setAddOutputOpen] = useState(false);
  const [newOutputTitle, setNewOutputTitle] = useState("");
  const [newOutputKind, setNewOutputKind] = useState<ResearchOutputKind>("DATASET");
  const [newOutputUrl, setNewOutputUrl] = useState("");
  const [newOutputDoi, setNewOutputDoi] = useState("");
  const [newOutputVersion, setNewOutputVersion] = useState("v1");
  const [newOutputDesc, setNewOutputDesc] = useState("");
  const [versionTargetId, setVersionTargetId] = useState<string | null>(null);
  const [nextVersionLabel, setNextVersionLabel] = useState("v2");
  const [nextVersionUrl, setNextVersionUrl] = useState("");
  const [nextVersionNote, setNextVersionNote] = useState("");

  // Publications state
  const [addAttemptOpen, setAddAttemptOpen] = useState(false);
  const [venueName, setVenueName] = useState("");
  const [venueType, setVenueType] = useState<"CONFERENCE" | "JOURNAL" | "PREPRINT" | "WORKSHOP" | "OTHER">("CONFERENCE");
  const [attemptStatus, setAttemptStatus] = useState<PublicationAttemptStatus>("SUBMITTED");
  const [attemptDoi, setAttemptDoi] = useState("");
  const [attemptUrl, setAttemptUrl] = useState("");
  const [attemptPublishedTitle, setAttemptPublishedTitle] = useState("");
  const [attemptPublishedAuthors, setAttemptPublishedAuthors] = useState("");
  const [attemptVerification, setAttemptVerification] = useState<"SELF_DECLARED" | "EXTERNAL_METADATA">("SELF_DECLARED");
  const [attemptSource, setAttemptSource] = useState<"USER" | "CROSSREF">("USER");

  // Closeout state
  const [completionOutcome, setCompletionOutcome] = useState<ResearchCompletionOutcome>("COMPLETED_UNPUBLISHED");
  const [completionSummary, setCompletionSummary] = useState("");
  const [archiveImmediately, setArchiveImmediately] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  const outputsQuery = useQuery({
    queryKey: ["project-research-outputs", projectId, outputKindFilter, outputSearch],
    queryFn: () =>
      researchOutcomesApi.listOutputs(projectId, {
        kind: outputKindFilter === "ALL" ? undefined : outputKindFilter,
        search: outputSearch.trim() || undefined,
      }),
    enabled: subview === "outputs",
  });

  const attemptsQuery = useQuery({
    queryKey: ["project-publication-attempts", projectId],
    queryFn: () => researchOutcomesApi.listAttempts(projectId),
    enabled: subview === "publications",
  });

  const readinessQuery = useQuery({
    queryKey: ["project-completion-readiness", projectId],
    queryFn: () => researchOutcomesApi.getCompletionReadiness(projectId),
    enabled: subview === "closeout",
  });

  const createOutputMutation = useMutation({
    mutationFn: () =>
      researchOutcomesApi.createOutput(projectId, {
        title: newOutputTitle.trim(),
        kind: newOutputKind,
        externalUrl: newOutputUrl.trim() || undefined,
        doi: newOutputDoi.trim() || undefined,
        versionLabel: newOutputVersion.trim() || "v1",
        description: newOutputDesc.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã thêm sản phẩm nghiên cứu." : "Research output added.");
      setAddOutputOpen(false);
      setNewOutputTitle("");
      setNewOutputUrl("");
      setNewOutputDoi("");
      setNewOutputDesc("");
      await qc.invalidateQueries({ queryKey: ["project-research-outputs", projectId] });
      await qc.invalidateQueries({ queryKey: ["project-completion-readiness", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to add output"),
  });

  const addVersionMutation = useMutation({
    mutationFn: () =>
      researchOutcomesApi.addOutputVersion(projectId, versionTargetId!, {
        versionLabel: nextVersionLabel.trim(),
        externalUrl: nextVersionUrl.trim() || undefined,
        changeNote: nextVersionNote.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã lưu phiên bản mới (giữ nguyên phiên bản cũ)." : "New version added.");
      setVersionTargetId(null);
      setNextVersionUrl("");
      setNextVersionNote("");
      await qc.invalidateQueries({ queryKey: ["project-research-outputs", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to add version"),
  });

  const lookupDoiMutation = useMutation({
    mutationFn: (doi: string) => researchOutcomesApi.lookupDoi(projectId, doi),
    onSuccess: meta => {
      if (meta.venue) setVenueName(meta.venue);
      if (meta.url) setAttemptUrl(meta.url);
      if (meta.title) setAttemptPublishedTitle(meta.title);
      if (meta.authors.length > 0) setAttemptPublishedAuthors(meta.authors.join(", "));
      setAttemptStatus("PUBLISHED");
      setAttemptVerification("EXTERNAL_METADATA");
      setAttemptSource("CROSSREF");
      toast.success(isVi ? "Đã tra cứu metadata từ Crossref." : "Retrieved metadata from Crossref.");
    },
    onError: err => toast.error(err instanceof Error ? err.message : "DOI lookup failed"),
  });

  const createAttemptMutation = useMutation({
    mutationFn: () =>
      researchOutcomesApi.createAttempt(projectId, {
        venueName: venueName.trim(),
        venueType,
        status: attemptStatus,
        doi: attemptDoi.trim() || undefined,
        externalUrl: attemptUrl.trim() || undefined,
        publishedTitle: attemptPublishedTitle.trim() || undefined,
        publishedAuthors: attemptPublishedAuthors
          .split(",")
          .map(s => s.trim())
          .filter(Boolean),
        verificationState: attemptVerification,
        metadataSource: attemptSource,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã ghi nhận lần gửi / công bố." : "Publication record saved.");
      setAddAttemptOpen(false);
      setVenueName("");
      setAttemptDoi("");
      setAttemptUrl("");
      setAttemptPublishedTitle("");
      setAttemptPublishedAuthors("");
      await qc.invalidateQueries({ queryKey: ["project-publication-attempts", projectId] });
      await qc.invalidateQueries({ queryKey: ["project-completion-readiness", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to save publication record"),
  });

  const updateAttemptStatusMutation = useMutation({
    mutationFn: ({ attemptId, status }: { attemptId: string; status: PublicationAttemptStatus }) =>
      researchOutcomesApi.updateAttempt(projectId, attemptId, { status }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã cập nhật trạng thái công bố." : "Publication status updated.");
      await qc.invalidateQueries({ queryKey: ["project-publication-attempts", projectId] });
      await qc.invalidateQueries({ queryKey: ["project-completion-readiness", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to update status"),
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      researchOutcomesApi.completeProject(projectId, {
        outcome: completionOutcome,
        summary: completionSummary.trim(),
        archiveImmediately,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã lưu Hồ sơ hoàn tất nghiên cứu." : "Research Completion Record saved.");
      setCompletionSummary("");
      await qc.invalidateQueries({ queryKey: ["project-completion-readiness", projectId] });
      await qc.invalidateQueries({ queryKey: ["project", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to complete project"),
  });

  const reopenMutation = useMutation({
    mutationFn: () => researchOutcomesApi.reopenProject(projectId, reopenReason.trim()),
    onSuccess: async () => {
      toast.success(isVi ? "Đã mở lại dự án (giữ nguyên lịch sử hoàn tất cũ)." : "Project reopened.");
      setReopenReason("");
      await qc.invalidateQueries({ queryKey: ["project-completion-readiness", projectId] });
      await qc.invalidateQueries({ queryKey: ["project", projectId] });
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to reopen project"),
  });

  const readiness = readinessQuery.data;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {isVi ? "Kết quả nghiên cứu" : "Research Outcomes"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {isVi
              ? "Quản lý sản phẩm nghiên cứu, theo dõi công bố và hoàn tất dự án."
              : "Manage research outputs, publication tracking, and research closeout."}
          </p>
        </div>
        <nav className="flex flex-wrap gap-1.5" aria-label={isVi ? "Mục con kết quả nghiên cứu" : "Research outcome sections"}>
          {(
            [
              ["outputs", isVi ? "Sản phẩm" : "Outputs"],
              ["publications", isVi ? "Công bố" : "Publications"],
              ["closeout", isVi ? "Hoàn tất" : "Closeout"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={subview === key ? "secondary" : "ghost"}
              onClick={() => setSubview(key)}
            >
              {label}
            </Button>
          ))}
        </nav>
      </header>

      {/* SUBVIEW 1: RESEARCH OUTPUTS */}
      {subview === "outputs" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-52 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder={isVi ? "Tìm tên sản phẩm hoặc DOI…" : "Search output or DOI…"}
                value={outputSearch}
                onChange={e => setOutputSearch(e.target.value)}
              />
            </div>
            <select
              className={selectClass}
              value={outputKindFilter}
              onChange={e => setOutputKindFilter(e.target.value)}
            >
              <option value="ALL">{isVi ? "Tất cả loại sản phẩm" : "All output types"}</option>
              {OUTPUT_KINDS.map(k => (
                <option key={k} value={k}>
                  {outputKindLabel(k, isVi)}
                </option>
              ))}
            </select>
            {canEdit ? (
              <Button size="sm" className="ml-auto" onClick={() => setAddOutputOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                {isVi ? "Thêm sản phẩm" : "Add output"}
              </Button>
            ) : null}
          </div>

          {outputsQuery.isPending ? (
            <p className="text-sm text-muted-foreground">{isVi ? "Đang tải sản phẩm…" : "Loading outputs…"}</p>
          ) : (outputsQuery.data?.length ?? 0) === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              {isVi
                ? "Chưa có sản phẩm nghiên cứu nào (dataset, mã nguồn, kết quả thực nghiệm…). Bạn có thể liên kết GitHub, Zenodo hoặc DOI mà không cần tải file lớn."
                : "No research outputs registered yet. Link GitHub repositories, Zenodo datasets, or experiment results."}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-[hsl(var(--content-bg))]">
              {outputsQuery.data!.map(item => (
                <div key={item.id} className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm text-foreground">{item.title}</span>
                        <Badge variant="outline">{outputKindLabel(item.kind, isVi)}</Badge>
                        <Badge variant="secondary">{item.currentVersion.versionLabel}</Badge>
                        {item.currentVersion.isImmutableRef ? (
                          <Badge variant="outline">{isVi ? "Phiên bản cố định" : "Immutable ref"}</Badge>
                        ) : (
                          <Badge variant="outline">{isVi ? "Liên kết động" : "Mutable link"}</Badge>
                        )}
                      </div>
                      {item.description ? (
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {isVi ? "Người bổ sung:" : "Added by:"} {item.addedBy.name} ·{" "}
                        {item.versions.length} {isVi ? "phiên bản" : "version(s)"} ·{" "}
                        {new Date(item.updatedAt).toLocaleDateString()}
                        {item.currentVersion.doi ? ` · DOI: ${item.currentVersion.doi}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {item.currentVersion.externalUrl ? (
                        <Button asChild size="sm" variant="outline">
                          <a href={item.currentVersion.externalUrl} target="_blank" rel="noreferrer">
                            <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Mở nguồn" : "Open"}
                          </a>
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setVersionTargetId(item.id);
                            setNextVersionLabel(`v${item.versions.length + 1}`);
                          }}
                        >
                          <GitBranch className="mr-1.5 h-3.5 w-3.5" />
                          {isVi ? "Thêm phiên bản" : "Add version"}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {item.versions.length > 1 ? (
                    <details className="rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-xs" open>
                      <summary className="cursor-pointer font-medium text-foreground">
                        {isVi
                          ? `Lịch sử phiên bản (${item.versions.length} — giữ nguyên các bản cũ)`
                          : `Version history (${item.versions.length} — prior versions preserved)`}
                      </summary>
                      <ul className="mt-2 divide-y divide-border/60">
                        {[...item.versions].reverse().map(ver => {
                          const isCurrent = ver.versionNumber === item.currentVersion.versionNumber;
                          return (
                            <li key={ver.versionNumber} className="flex flex-wrap items-center justify-between gap-2 py-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant={isCurrent ? "secondary" : "outline"} className="text-[11px]">
                                    {ver.versionLabel}
                                  </Badge>
                                  {isCurrent ? (
                                    <span className="text-[11px] font-medium text-primary">
                                      {isVi ? "Hiện tại" : "Current"}
                                    </span>
                                  ) : null}
                                  <span className="text-muted-foreground">
                                    {ver.addedBy.name} · {new Date(ver.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                {ver.changeNote ? (
                                  <p className="text-muted-foreground">{ver.changeNote}</p>
                                ) : null}
                              </div>
                              {ver.externalUrl ? (
                                <a
                                  href={ver.externalUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-primary underline shrink-0"
                                >
                                  {isVi ? "Mở nguồn" : "Open"}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* SUBVIEW 2: PUBLICATION TRACKING & DOI VERIFICATION */}
      {subview === "publications" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {isVi
                ? "Theo dõi nhiều vòng gửi hội nghị/tạp chí mà không ghi đè lịch sử cũ. Có thể cập nhật ngay cả sau khi dự án đã hoàn tất hoặc lưu trữ."
                : "Track multiple conference/journal attempts without overwriting history. Updates remain available after project completion or archive."}
            </p>
            <Button size="sm" onClick={() => setAddAttemptOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              {isVi ? "Ghi nhận lần gửi / công bố" : "Record submission / publication"}
            </Button>
          </div>

          {attemptsQuery.isPending ? (
            <p className="text-sm text-muted-foreground">{isVi ? "Đang tải lịch sử gửi bài…" : "Loading attempts…"}</p>
          ) : (attemptsQuery.data?.length ?? 0) === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              {isVi
                ? "Chưa có lần gửi hội nghị hoặc tạp chí nào được ghi nhận."
                : "No external conference or journal submission attempts recorded yet."}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-[hsl(var(--content-bg))]">
              {attemptsQuery.data!.map(attempt => (
                <div key={attempt.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm text-foreground">{attempt.venueName}</span>
                        <Badge variant="outline">{attemptStatusLabel(attempt.status, isVi)}</Badge>
                        <Badge variant="secondary">
                          {attempt.verificationState === "EXTERNAL_METADATA"
                            ? "Crossref metadata"
                            : attempt.verificationState === "VERIFIED"
                              ? isVi
                                ? "Đã xác minh"
                                : "Verified"
                              : isVi
                                ? "Nhóm tự khai báo"
                                : "Self-declared"}
                        </Badge>
                      </div>
                      {attempt.publishedTitle ? (
                        <p className="text-xs text-foreground">{attempt.publishedTitle}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {isVi ? "Gửi ngày:" : "Submitted:"} {new Date(attempt.submittedAt).toLocaleDateString()}
                        {attempt.doi ? ` · DOI: ${attempt.doi}` : ""}
                      </p>
                    </div>
                    <select
                      className={`${selectClass} text-xs`}
                      value={attempt.status}
                      disabled={updateAttemptStatusMutation.isPending}
                      onChange={e =>
                        updateAttemptStatusMutation.mutate({
                          attemptId: attempt.id,
                          status: e.target.value as PublicationAttemptStatus,
                        })
                      }
                    >
                      {ATTEMPT_STATUSES.map(st => (
                        <option key={st} value={st}>
                          {attemptStatusLabel(st, isVi)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {attempt.authorshipComparison?.status === "MISMATCH" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{attempt.authorshipComparison.summary}</span>
                      </div>
                      <Link
                        className="font-medium underline"
                        to={projectSectionHref(projectId, "contributions")}
                      >
                        {isVi ? "Xem Liêm chính & Đóng góp" : "Review Integrity"}
                      </Link>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* SUBVIEW 4: RESEARCH CLOSEOUT & COMPLETION RECORD */}
      {subview === "closeout" ? (
        <section className="space-y-4">
          {readinessQuery.isPending || !readiness ? (
            <p className="text-sm text-muted-foreground">{isVi ? "Đang tổng hợp trạng thái…" : "Loading readiness…"}</p>
          ) : (
            <>
              <div className="rounded-lg border border-border bg-[hsl(var(--content-bg))] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {isVi ? "Tổng hợp sẵn sàng hoàn tất nghiên cứu" : "Research Completion Readiness"}
                  </h3>
                  <Badge variant="outline">{readiness.projectStatus}</Badge>
                </div>

                <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded border border-border p-3">
                    <span className="text-muted-foreground">{isVi ? "Sản phẩm nghiên cứu" : "Research outputs"}</span>
                    <p className="mt-1 text-base font-semibold text-foreground">{readiness.outputCount}</p>
                  </div>
                  <div className="rounded border border-border p-3">
                    <span className="text-muted-foreground">{isVi ? "Hồ sơ đóng góp" : "Contributions"}</span>
                    <p className="mt-1 text-base font-semibold text-foreground">
                      {readiness.contributionCount}
                      {readiness.pendingContributionCount > 0 ? ` (${readiness.pendingContributionCount} pending)` : ""}
                    </p>
                  </div>
                  <div className="rounded border border-border p-3">
                    <span className="text-muted-foreground">{isVi ? "Công bố / Lần gửi" : "Publications / Attempts"}</span>
                    <p className="mt-1 text-base font-semibold text-foreground">
                      {readiness.publishedCount} / {readiness.publicationAttemptCount}
                    </p>
                  </div>
                  <div className="rounded border border-border p-3">
                    <span className="text-muted-foreground">{isVi ? "Vụ việc liêm chính đang mở" : "Open integrity cases"}</span>
                    <p className="mt-1 text-base font-semibold text-foreground">{readiness.openIntegrityCaseCount}</p>
                  </div>
                </div>

                {readiness.notices.length > 0 ? (
                  <ul className="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    {readiness.notices.map((n, idx) => (
                      <li key={idx}>• {n}</li>
                    ))}
                  </ul>
                ) : null}

                {readiness.latestCompletionRecord ? (
                  <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      {isVi ? "Hồ sơ hoàn tất gần nhất:" : "Latest Research Completion Record:"}{" "}
                      {outcomeLabel(readiness.latestCompletionRecord.outcome, isVi)}
                    </div>
                    <p className="text-muted-foreground">{readiness.latestCompletionRecord.summary}</p>
                    <p className="text-muted-foreground">
                      {readiness.latestCompletionRecord.recordedBy.name} ·{" "}
                      {new Date(readiness.latestCompletionRecord.recordedAt).toLocaleString()}
                    </p>
                  </div>
                ) : null}
              </div>

              {isOwner ? (
                ["COMPLETED", "ARCHIVED", "ON_HOLD"].includes(readiness.projectStatus) ? (
                  <div className="rounded-lg border border-border bg-[hsl(var(--content-bg))] p-5 space-y-3">
                    <h4 className="text-sm font-semibold text-foreground">
                      {isVi ? "Mở lại hoạt động nghiên cứu" : "Reopen Research Project"}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {isVi
                        ? "Mở lại dự án giữ nguyên toàn bộ Hồ sơ hoàn tất cũ, snapshot chính thức và thông tin công bố."
                        : "Reopening preserves all prior completion records, official snapshots, and publication history."}
                    </p>
                    <Input
                      placeholder={isVi ? "Lý do mở lại dự án (VD: bổ sung thực nghiệm cho vòng phản biện)…" : "Reason for reopening…"}
                      value={reopenReason}
                      onChange={e => setReopenReason(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reopenMutation.isPending || reopenReason.trim().length < 5}
                      onClick={() => reopenMutation.mutate()}
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" />
                      {isVi ? "Mở lại dự án" : "Reopen project"}
                    </Button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-border bg-[hsl(var(--content-bg))] p-5 space-y-3">
                    <h4 className="text-sm font-semibold text-foreground">
                      {isVi ? "Hoàn tất dự án nghiên cứu" : "Complete Research Project"}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {isVi
                        ? "Dự án có thể hoàn tất ngay cả khi chưa công bố bài báo. Hồ sơ đóng góp và vụ việc liêm chính (nếu có) vẫn luôn được bảo toàn."
                        : "A project can be completed without publication. All contribution history and open integrity cases remain preserved."}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-foreground">{isVi ? "Kết quả hoàn tất" : "Completion outcome"}</span>
                        <select
                          className={`${selectClass} w-full`}
                          value={completionOutcome}
                          onChange={e => setCompletionOutcome(e.target.value as ResearchCompletionOutcome)}
                        >
                          {COMPLETION_OUTCOMES.map(o => (
                            <option key={o} value={o}>
                              {outcomeLabel(o, isVi)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 pt-5 text-xs">
                        <input
                          type="checkbox"
                          checked={archiveImmediately}
                          onChange={e => setArchiveImmediately(e.target.checked)}
                        />
                        {isVi ? "Chuyển sang Lưu trữ (Archive) ngay sau khi hoàn tất" : "Archive project immediately"}
                      </label>
                    </div>
                    <textarea
                      className={`${selectClass} w-full`}
                      rows={3}
                      placeholder={isVi ? "Tóm tắt kết quả nghiên cứu và trạng thái bàn giao…" : "Summarize research results and handoff status…"}
                      value={completionSummary}
                      onChange={e => setCompletionSummary(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={completeMutation.isPending || completionSummary.trim().length < 5}
                      onClick={() => completeMutation.mutate()}
                    >
                      {isVi ? "Xác nhận hoàn tất dự án" : "Record project completion"}
                    </Button>
                  </div>
                )
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* Dialog: Add Research Output (Minimal form) */}
      <Dialog open={addOutputOpen} onOpenChange={setAddOutputOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isVi ? "Thêm sản phẩm nghiên cứu" : "Add Research Output"}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Liên kết dataset, mã nguồn GitHub, kết quả thực nghiệm hoặc DOI. Nên dùng commit SHA hoặc release để giữ phiên bản cố định."
                : "Register a dataset, GitHub repository, experiment result, or DOI."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{isVi ? "Tên sản phẩm" : "Output title"}</Label>
              <Input value={newOutputTitle} onChange={e => setNewOutputTitle(e.target.value)} placeholder="e.g., Benchmark Dataset v1" />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>{isVi ? "Loại sản phẩm" : "Type"}</Label>
                <select
                  className={`${selectClass} w-full`}
                  value={newOutputKind}
                  onChange={e => setNewOutputKind(e.target.value as ResearchOutputKind)}
                >
                  {OUTPUT_KINDS.map(k => (
                    <option key={k} value={k}>
                      {outputKindLabel(k, isVi)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>{isVi ? "Phiên bản" : "Version"}</Label>
                <Input value={newOutputVersion} onChange={e => setNewOutputVersion(e.target.value)} placeholder="v1" />
              </div>
            </div>
            <div className="space-y-1">
              <Label>{isVi ? "URL nguồn (GitHub, Zenodo, Drive…)" : "External URL"}</Label>
              <Input value={newOutputUrl} onChange={e => setNewOutputUrl(e.target.value)} placeholder="https://github.com/org/repo/commit/..." />
            </div>
            <details className="rounded border border-border p-2.5 text-xs space-y-2">
              <summary className="cursor-pointer font-medium text-foreground">
                {isVi ? "Thông tin bổ sung (DOI, mô tả ngắn)" : "Optional metadata (DOI, description)"}
              </summary>
              <div className="space-y-2 pt-2">
                <Input value={newOutputDoi} onChange={e => setNewOutputDoi(e.target.value)} placeholder="DOI (e.g., 10.5281/zenodo.12345)" />
                <Input value={newOutputDesc} onChange={e => setNewOutputDesc(e.target.value)} placeholder={isVi ? "Mô tả ngắn…" : "Short description…"} />
              </div>
            </details>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOutputOpen(false)}>
              {isVi ? "Hủy" : "Cancel"}
            </Button>
            <Button
              disabled={createOutputMutation.isPending || newOutputTitle.trim().length < 2 || (!newOutputUrl.trim() && !newOutputDoi.trim())}
              onClick={() => createOutputMutation.mutate()}
            >
              {isVi ? "Lưu sản phẩm" : "Save output"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Add Output Version */}
      <Dialog open={Boolean(versionTargetId)} onOpenChange={open => !open && setVersionTargetId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isVi ? "Thêm phiên bản mới" : "Add New Output Version"}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Phiên bản cũ vẫn được giữ nguyên để bảo toàn khả năng truy xuất của các bản thảo trước đó."
                : "Previous versions remain preserved for reproducibility."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={nextVersionLabel} onChange={e => setNextVersionLabel(e.target.value)} placeholder="v2" />
            <Input value={nextVersionUrl} onChange={e => setNextVersionUrl(e.target.value)} placeholder="https://..." />
            <Input value={nextVersionNote} onChange={e => setNextVersionNote(e.target.value)} placeholder={isVi ? "Ghi chú thay đổi…" : "Change note…"} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setVersionTargetId(null)}>
              {isVi ? "Hủy" : "Cancel"}
            </Button>
            <Button
              disabled={addVersionMutation.isPending || !nextVersionLabel.trim() || !nextVersionUrl.trim()}
              onClick={() => addVersionMutation.mutate()}
            >
              {isVi ? "Lưu phiên bản" : "Save version"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Record Submission Attempt / Publication with DOI Lookup */}
      <Dialog open={addAttemptOpen} onOpenChange={setAddAttemptOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{isVi ? "Ghi nhận lần gửi / công bố" : "Record Submission or Publication"}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Nhập tên hội nghị/tạp chí hoặc tra cứu nhanh từ DOI qua Crossref."
                : "Enter venue details or retrieve metadata via DOI lookup."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input
                placeholder="DOI (e.g., 10.1145/3580305.3599829)"
                value={attemptDoi}
                onChange={e => setAttemptDoi(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={lookupDoiMutation.isPending || attemptDoi.trim().length < 5}
                onClick={() => lookupDoiMutation.mutate(attemptDoi.trim())}
              >
                {isVi ? "Tra cứu DOI" : "Lookup DOI"}
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                placeholder={isVi ? "Tên hội nghị / tạp chí *" : "Conference or journal name *"}
                value={venueName}
                onChange={e => setVenueName(e.target.value)}
              />
              <select
                className={selectClass}
                value={venueType}
                onChange={e => setVenueType(e.target.value as typeof venueType)}
              >
                <option value="CONFERENCE">{isVi ? "Hội nghị" : "Conference"}</option>
                <option value="JOURNAL">{isVi ? "Tạp chí" : "Journal"}</option>
                <option value="PREPRINT">Preprint</option>
                <option value="WORKSHOP">Workshop</option>
                <option value="OTHER">{isVi ? "Khác" : "Other"}</option>
              </select>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                className={selectClass}
                value={attemptStatus}
                onChange={e => setAttemptStatus(e.target.value as PublicationAttemptStatus)}
              >
                {ATTEMPT_STATUSES.map(st => (
                  <option key={st} value={st}>
                    {attemptStatusLabel(st, isVi)}
                  </option>
                ))}
              </select>
              <Input
                placeholder={isVi ? "Link bài báo / cổng nộp" : "Publication or submission URL"}
                value={attemptUrl}
                onChange={e => setAttemptUrl(e.target.value)}
              />
            </div>
            <Input
              placeholder={isVi ? "Tiêu đề công bố (nếu khác tên dự án)" : "Published title (optional)"}
              value={attemptPublishedTitle}
              onChange={e => setAttemptPublishedTitle(e.target.value)}
            />
            <Input
              placeholder={isVi ? "Danh sách tác giả công bố (phân tách bằng dấu phẩy)" : "Published authors (comma-separated)"}
              value={attemptPublishedAuthors}
              onChange={e => setAttemptPublishedAuthors(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddAttemptOpen(false)}>
              {isVi ? "Hủy" : "Cancel"}
            </Button>
            <Button
              disabled={createAttemptMutation.isPending || venueName.trim().length < 2}
              onClick={() => createAttemptMutation.mutate()}
            >
              {isVi ? "Lưu thông tin" : "Save record"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
