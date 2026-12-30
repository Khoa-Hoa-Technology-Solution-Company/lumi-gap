import { useQuery } from "@tanstack/react-query";
import type { ProjectPaperAnalysis } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { researchApi } from "../api/project-research.api";

export function usePaperReadingDetail(projectId: string, paperId: string, enabled: boolean) {
  const actorId = useAuthStore(state => state.user?.id);
  const hasApi = typeof researchApi.paperAnalysis === "function";
  return useQuery<ProjectPaperAnalysis | null>({
    queryKey: ["project-research", actorId, projectId, "paper-reading-detail", paperId],
    queryFn: () => hasApi ? researchApi.paperAnalysis(projectId, paperId) : Promise.resolve(null),
    enabled: Boolean(actorId && projectId && paperId && hasApi && enabled),
    staleTime: 60_000,
    retry: false,
    refetchInterval: query =>
      ["queued", "processing"].includes(query.state.data?.knowledge?.status ?? "") ? 2500 : false,
  });
}

export function getPaperReadingScope(detail: ProjectPaperAnalysis | null | undefined) {
  const provenance = detail?.analysisProvenance;
  const knowledgeStatus = provenance?.knowledgeStatus ?? detail?.knowledge?.status ?? (detail?.analysis ? "ready" : "not_indexed");
  const rawKind = provenance?.indexedSourceKind ?? detail?.knowledge?.sourceKind ??
    (detail?.analysis as { sourceKind?: string } | null)?.sourceKind;
  const kind = typeof rawKind === "string" ? rawKind.trim().toLowerCase() : "";
  const analysisScope = provenance?.analysisSourceScope ?? (
    ["uploaded_pdf", "open_access_pdf", "pdf"].includes(kind)
      ? "full_text"
      : ["abstract", "title_abstract"].includes(kind) ? "abstract" : "unknown"
  );
  const pdfIndexed = provenance?.pdfIndexed ?? (knowledgeStatus === "ready" && analysisScope === "full_text");
  return { knowledgeStatus, analysisScope, pdfIndexed };
}
