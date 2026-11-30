import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Link } from "react-router-dom";
import type { ResearchGapItem } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { GapExpertValidationPanel } from "@/features/gaps/components/gap-expert-validation";
import { ResearchGapEvaluation } from "./research-gap-evaluation";
import { ResearchAttribution } from "./research-attribution";
import { canLeaveWorkspace } from "./workspace-common";
import { researchApi } from "../api/project-research.api";
import { useResearchResource } from "../hooks/use-project-research";
import { ProjectMentorAction } from "./project-mentor-action";

export function ResearchGapDrawer({ gap: initialGap, projectId, open, onClose }: { gap: ResearchGapItem; projectId: string; open: boolean; onClose: () => void }) {
  const { t, language } = useI18n();
  const packet = useResearchResource(projectId, ["gap", initialGap.id], () => researchApi.gap(projectId, initialGap.id), open);
  const gap: ResearchGapItem = packet.data ? { ...initialGap, ...packet.data.gap, analysisId: packet.data.gap.analysisId ?? undefined, scope: packet.data.gap.scope ?? undefined, validationStatus: packet.data.gap.validationStatus as ResearchGapItem["validationStatus"], origin: packet.data.gap.origin as ResearchGapItem["origin"] } : initialGap;
  const close = async () => { if ((await canLeaveWorkspace())) onClose(); };
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) close(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
    <Dialog.Content className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl overflow-y-auto border-l bg-background text-foreground px-5 py-6 sm:px-8" data-no-i18n>
      <header className="flex items-start justify-between gap-5"><div><p className="text-xs text-muted-foreground">{t(gap.origin === "HUMAN" ? "Human proposal" : "AI-suggested candidate")}</p><Dialog.Title className="mt-2 text-xl font-semibold leading-snug">{gap.title}</Dialog.Title><Dialog.Description className="sr-only">{t("Candidate claim, evidence, team assessment and revision history")}</Dialog.Description></div><Button variant="ghost" size="icon" aria-label={t("Close details")} onClick={close}><X size={18} /></Button></header>
      <ProjectMentorAction projectId={projectId} artifact={{ kind: "GAP", id: gap.id }} />
      {gap.analysisMode === "DRAFT" && <p className="screening-notice mt-4">Kết quả sơ bộ từ bộ bài nháp. Cần kiểm chứng nguồn và quyết định chọn bài trước khi sử dụng.</p>}
      {packet.data?.importedFrom && <section className="mt-5 space-y-2 border-y py-4 text-sm leading-6" aria-label={language === "vi" ? "Nguồn ý tưởng" : "Opportunity provenance"}>
        <h3 className="font-semibold">{language === "vi" ? "Ý tưởng từ khám phá nghiên cứu" : "Imported research opportunity"}</h3>
        <p>{packet.data.importedFrom.title !== gap.title ? `${packet.data.importedFrom.title} · ` : ""}{packet.data.importedFrom.topic} · v{packet.data.importedFrom.version}</p>
        <p className="text-muted-foreground">{language === "vi" ? "Nguồn được giữ tại thời điểm nhập. Nhóm cần chọn tài liệu, rà soát và liên kết trích xuất trong dự án; gợi ý này chưa xác nhận tính mới." : "The original context is frozen at import. Screen papers, review and link project extractions; this suggestion does not establish novelty."}</p>
        {packet.data.importSourceChanged && <p role="status" className="text-amber-700 dark:text-amber-400">{language === "vi" ? "Gap gốc hoặc tài liệu tham chiếu đã thay đổi. Kiểm tra lại nguồn trước khi sử dụng; bản nhập không tự ghi đè." : "The original opportunity or referenced papers changed. Recheck sources before use; the imported snapshot is not overwritten."}</p>}
        {packet.data.canOpenImportSource && <Link className="text-primary underline" to={`/research-gaps?gap=${encodeURIComponent(packet.data.importedFrom.gapId)}`}>{language === "vi" ? "Xem ý tưởng gốc" : "View original opportunity"}</Link>}
        {!!packet.data.importedFrom.paperReferences.length && <ul className="space-y-1">{Array.from(new Map(packet.data.importedFrom.paperReferences.map(ref => [ref.paperId, ref])).values()).map(ref => <li key={ref.paperId}><Link className="text-primary underline" to={`/papers/${encodeURIComponent(ref.paperId)}`}>{ref.title}</Link></li>)}</ul>}
        <Link className="inline-block text-primary underline" to={`/projects/${encodeURIComponent(projectId)}?tab=papers`}>{language === "vi" ? "Rà soát tài liệu trong dự án" : "Review project literature"}</Link>
      </section>}
      <div className="mt-6 space-y-4 text-sm leading-7"><div><h3 className="font-semibold">{t("Gap claim")}</h3><p className="whitespace-pre-wrap">{gap.description}</p></div><div><h3 className="font-semibold">{t("Why the gap might exist")}</h3><p className="whitespace-pre-wrap text-muted-foreground">{gap.rationale}</p></div></div>
      <div className="mt-6"><ResearchGapEvaluation key={gap.id} projectId={projectId} gapId={gap.id} /></div>
      <ResearchAttribution projectId={projectId} kind="GAP" resourceId={gap.id} />
      <details className="mt-6"><summary className="cursor-pointer text-sm font-medium">{t("External expert opinions")}</summary><p className="my-3 text-sm leading-6 text-muted-foreground">{t("Expert opinions apply to the reviewed revision. They are optional and do not establish scientific proof.")}</p><GapExpertValidationPanel gap={gap} canRequestReview={Boolean(packet.data?.canRequestExpertReview)} /></details>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
