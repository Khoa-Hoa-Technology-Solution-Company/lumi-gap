import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IProject, ResearchGapItem } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CreateProjectForm } from "@/features/projects/components/create-project-form";
import { useProjects } from "@/features/projects/hooks/use-projects";
import { researchApi } from "@/features/projects/api/project-research.api";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";

export function GapProjectDialog({ gap, initialMode, onClose }: { gap: ResearchGapItem; initialMode: "select" | "create"; onClose: () => void }) {
  const actor = useAuthStore(state => state.user?.id);
  // A changed account remounts the entire import draft, including a just-created project.
  return <GapProjectEditor key={`${actor}:${gap.id}`} gap={gap} initialMode={initialMode} onClose={onClose} />;
}

function GapProjectEditor({ gap, initialMode, onClose }: { gap: ResearchGapItem; initialMode: "select" | "create"; onClose: () => void }) {
  const { language } = useI18n(), vi = language === "vi";
  const actor = useAuthStore(state => state.user?.id);
  const navigate = useNavigate(), cache = useQueryClient();
  const [mode, setMode] = useState(initialMode), [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false), [created, setCreated] = useState<IProject>();
  const projects = useProjects({ enabled: mode === "select" });
  const choices = [...(created ? [created] : []), ...(projects.data ?? []).filter(project => project._id !== created?._id)]
    .filter(project => project.status !== "ARCHIVED" && !project.isPublicSummary && (project.ownerId === actor || project.accessRole === "OWNER" || project.accessRole === "MEMBER"));
  const command = useMutation({
    mutationFn: (projectId: string) => researchApi.importGap(projectId, { sourceGapId: gap.id, expectedSourceVersion: gap.version ?? 1 }),
    onSuccess: async result => {
      await Promise.all([cache.invalidateQueries({ queryKey: ["gaps"] }), cache.invalidateQueries({ queryKey: ["project-research"] }), cache.invalidateQueries({ queryKey: ["projects"] })]);
      onClose(); navigate(`/projects/${encodeURIComponent(result.projectId)}?tab=gaps&gap=${encodeURIComponent(result.gapId)}${result.status && result.status !== "active" ? `&gapStatus=${encodeURIComponent(result.status)}` : ""}`);
    },
  });
  const busy = creating || command.isPending;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent data-no-i18n className="max-h-[92dvh] overflow-y-auto sm:max-w-[620px]" onInteractOutside={event => { if (busy) event.preventDefault(); }} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
    {mode === "create" ? <CreateProjectForm initialIdea={{ id: gap.id, title: gap.title, description: `${vi ? "Ý tưởng cần kiểm chứng" : "Opportunity to investigate"}: ${gap.description}\n\n${gap.rationale}` }} onBusyChange={setCreating} onClose={() => setMode("select")} onCreated={project => { setMode("select"); setCreated(project); setSelected(project._id); command.mutate(project._id); }} /> : <>
      <DialogHeader className="text-left"><DialogTitle>{vi ? "Thêm vào dự án" : "Add to project"}</DialogTitle><DialogDescription>{vi ? "Chia sẻ gap dưới dạng ứng viên, kèm các trích xuất cá nhân đã gắn. Nhóm sẽ sàng lọc bài và rà soát bằng chứng trong dự án." : "Share the gap as a candidate with its linked personal excerpts. The team can screen papers and review evidence in the project."}</DialogDescription></DialogHeader>
      <p className="text-sm font-semibold leading-6 break-words">{gap.title}</p>
      {created && <p role="status" className="text-sm text-muted-foreground">{vi ? "Đã tạo dự án. Nếu nhập ý tưởng chưa thành công, thử lại vào dự án này." : "Project created. If importing fails, retry into this project."}</p>}
      {projects.isLoading ? <p role="status">{vi ? "Đang tải dự án…" : "Loading projects…"}</p> : projects.isError ? <div role="alert"><p>{vi ? "Chưa tải được dự án." : "Could not load projects."}</p><Button variant="outline" onClick={() => void projects.refetch()}>{vi ? "Thử lại" : "Retry"}</Button></div> : !choices.length && <p className="text-sm text-muted-foreground">{vi ? "Bạn chưa có dự án có thể chỉnh sửa. Có thể tạo dự án từ ý tưởng này." : "You have no editable projects. Create one from this idea."}</p>}
      {(choices.length > 0) && <label className="grid gap-2 text-sm font-medium"><span>{vi ? "Chọn dự án" : "Choose a project"}</span><select className="min-w-0 w-full rounded-md border border-input bg-background p-2 text-foreground" value={selected} disabled={busy} onChange={event => setSelected(event.target.value)}><option value="">{vi ? "Chọn dự án…" : "Choose a project…"}</option>{choices.map(project => <option key={project._id} value={project._id}>{project.title}</option>)}</select></label>}
      {command.isError && <p role="alert" className="text-sm text-destructive">{vi ? "Chưa nhập được ý tưởng. Nguồn có thể đã thay đổi hoặc quyền truy cập không còn hợp lệ. Tải lại nguồn hoặc thử lại; dự án đã tạo được giữ nguyên." : "Import failed. The source may have changed or access may no longer be valid. Reload the source or retry; any created project is retained."}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setMode("create")}>{vi ? "Tạo dự án từ ý tưởng" : "Create project from idea"}</Button><Button disabled={busy || !selected || !choices.some(project => project._id === selected)} onClick={() => command.mutate(selected)}>{command.isPending ? (vi ? "Đang thêm…" : "Adding…") : (vi ? "Thêm ứng viên" : "Add candidate")}</Button></div>
    </>}
  </DialogContent></Dialog>;
}
