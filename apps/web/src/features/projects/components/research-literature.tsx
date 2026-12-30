import { useState, useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { canLeaveWorkspace } from "./workspace-common";
import { CollaborativeLibrary } from "./collaborative-library";
import { MyWorkView } from "./my-work-view";
import { ScreeningQueueView } from "./screening-queue-view";
import { MyProposalsView } from "./my-proposals-view";
import { ScreeningWorkspace } from "./screening-workspace";
import { ResearchEvidence } from "./research-evidence";
import { LiteratureTopicClustersView } from "./literature-topic-clusters";
import { ReadingPaperModal } from "./reading-paper-modal";
import { Button } from "@/components/ui/button";
import { Briefcase, Layers, UserCheck, BookOpen, FolderOpen, FolderKanban, ArrowLeft } from "lucide-react";
import {
  buildAcceptedPapersParams,
  buildLiteratureViewParams,
  buildPaperAnalysisParams,
  isProjectResearchAnalysisView,
  resolvePrimaryLiteratureTab,
  type PrimaryLiteratureTab,
} from "../utils/literature-navigation";
import "../project-research.css";

const PRIMARY_TABS: Array<{
  id: PrimaryLiteratureTab;
  targetView: string;
  label: string;
  title?: string;
}> = [
  { id: "my-work", targetView: "my-work", label: "Việc của tôi" },
  { id: "queue", targetView: "queue", label: "Hàng đợi đánh giá" },
  { id: "library", targetView: "library", label: "Thư viện" },
  {
    id: "analysis",
    targetView: "clusters",
    label: "Phân tích tài liệu",
    title: "projectLiterature.analysisTitle",
  },
];

const QUEUE_SUBTABS = [
  { view: "queue" as const, label: "Hàng đợi chung" },
  { view: "my-proposals" as const, label: "Tôi đã đề xuất" },
];

export function ResearchLiterature({
  projectId,
  readOnly,
  children,
  onAddPaper,
}: {
  projectId: string;
  readOnly: boolean;
  children: ReactNode;
  onAddPaper?: () => void;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const primaryTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const queueTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Actual subview comes from the `view` URL search param (defaults to "my-work").
  const view = params.get("view") ?? "my-work";
  const primaryTab = resolvePrimaryLiteratureTab(view);
  const [activePaperId, setActivePaperId] = useState<string | null>(params.get("paper"));
  const [paperSequence, setPaperSequence] = useState<Array<{ paperId: string; roundId?: string; section?: string }>>([]);

  useEffect(() => {
    setActivePaperId(params.get("paper"));
  }, [params]);

  const change = async (value: string, extraParams?: Record<string, string>) => {
    if (!(await canLeaveWorkspace())) return;
    setPaperSequence([]);
    const next = buildLiteratureViewParams(params, value);
    if (extraParams) {
      for (const [key, val] of Object.entries(extraParams)) next.set(key, val);
    }
    setParams(next, { replace: true });
  };

  const openAnalysisForPaper = async (paperId: string) => {
    if (!(await canLeaveWorkspace())) return;
    setPaperSequence([]);
    setParams(buildPaperAnalysisParams(params, paperId));
  };

  const openPaper = (
    paperId: string,
    context?: { roundId: string; section: string },
  ) => {
    setActivePaperId(paperId);
    const next = new URLSearchParams(params);
    next.delete("round"); next.delete("section");
    next.delete("automaticTask"); next.delete("taskReturn");
    if (context) { next.set("round", context.roundId); next.set("section", context.section); }
    next.set("paper", paperId);
    setParams(next);
  };

  const selectSequencePaper = (nextPaperId: string) => {
    const matched = paperSequence.find(item => item.paperId === nextPaperId);
    openPaper(
      nextPaperId,
      matched?.roundId ? { roundId: matched.roundId, section: matched.section ?? "review" } : undefined,
    );
  };

  const closePaper = () => {
    setActivePaperId(null);
    const next = new URLSearchParams(params);
    next.delete("paper");
    next.delete("round"); next.delete("section");
    next.delete("automaticTask"); next.delete("taskReturn");
    setParams(next);
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    refs: Array<HTMLButtonElement | null>,
    items: Array<{ targetView: string }>,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % items.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    refs[nextIndex]?.focus();
    void change(items[nextIndex]!.targetView);
  };

  const renderPrimaryIcon = (id: PrimaryLiteratureTab) => {
    if (id === "my-work") return <Briefcase size={15} className="tab-icon" aria-hidden="true" />;
    if (id === "queue") return <Layers size={15} className="tab-icon" aria-hidden="true" />;
    if (id === "library") return <BookOpen size={15} className="tab-icon" aria-hidden="true" />;
    return <FolderKanban size={15} className="tab-icon" aria-hidden="true" />;
  };

  if (isProjectResearchAnalysisView(view)) {
    return <Navigate replace to={{ search: `?${buildLiteratureViewParams(params, view)}` }} />;
  }

  if (view === "paper-analysis") {
    const extractId = params.get("extract");
    if (extractId) {
      return (
        <div className="research-workflow" data-no-i18n>
          <ResearchEvidence key={extractId} projectId={projectId} readOnly={readOnly} />
        </div>
      );
    }
    const analysisPaperId = params.get("paper");
    const next = analysisPaperId
      ? buildPaperAnalysisParams(params, analysisPaperId)
      : buildAcceptedPapersParams(params);
    return <Navigate replace to={{ search: `?${next}` }} />;
  }

  const activePrimaryTabButtonId = `literature-primary-tab-${primaryTab}`;
  const isFocusedEvidenceReader =
    view === "evidence" && Boolean(params.get("extract") || params.get("paper"));

  return (
    <div className="research-workflow" data-no-i18n>
      {/* Unified 4-Tab Primary Navigation (hidden in focused single-paper reading/extraction shell) */}
      {!isFocusedEvidenceReader && (
      <div className="papers-workspace-nav-bar">
        <nav
          className="papers-primary-tabs"
          role="tablist"
          aria-label="Không gian làm việc tài liệu nghiên cứu"
        >
          {PRIMARY_TABS.map((tab, index) => {
            const active = primaryTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => { primaryTabRefs.current[index] = el; }}
                id={`literature-primary-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="research-literature-tabpanel"
                tabIndex={active ? 0 : -1}
                className={`papers-nav-tab ${active ? "active" : ""}`}
                title={tab.title}
                onClick={() => void change(tab.targetView)}
                onKeyDown={(e) =>
                  handleTabKeyDown(
                    e,
                    index,
                    primaryTabRefs.current,
                    PRIMARY_TABS.map((item) => ({ targetView: item.targetView })),
                  )
                }
              >
                {renderPrimaryIcon(tab.id)}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Preserve hidden legacy Notes & Sources entry for compatibility */}
        <Button
          variant={view === "organize" ? "default" : "ghost"}
          size="sm"
          className="sr-only"
          tabIndex={-1}
          onClick={() => void change("organize")}
        >
          <FolderOpen size={13} className="mr-1.5" aria-hidden="true" />
          {t("Notes & Sources")}
        </Button>
      </div>
      )}

      {/* Queue Secondary Navigation */}
      {primaryTab === "queue" && (
        <div className="papers-subnav-bar" aria-label="Điều hướng hàng đợi đánh giá">
          <div
            className="papers-subnav-tabs"
            role="tablist"
            aria-label="Phân loại hàng đợi đánh giá"
          >
            {QUEUE_SUBTABS.map((sub, index) => {
              const active = view === sub.view;
              return (
                <button
                  key={sub.view}
                  ref={(el) => { queueTabRefs.current[index] = el; }}
                  id={`literature-queue-tab-${sub.view}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="research-literature-tabpanel"
                  tabIndex={active || (view === "screening" && index === 0) ? 0 : -1}
                  className={`papers-subnav-tab ${active ? "active" : ""}`}
                  onClick={() => void change(sub.view)}
                  onKeyDown={(e) =>
                    handleTabKeyDown(
                      e,
                      index,
                      queueTabRefs.current,
                      QUEUE_SUBTABS.map((item) => ({ targetView: item.view })),
                    )
                  }
                >
                  {sub.view === "queue" ? (
                    <Layers size={14} className="tab-icon" aria-hidden="true" />
                  ) : (
                    <UserCheck size={14} className="tab-icon" aria-hidden="true" />
                  )}
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === "evidence" && !params.get("extract") && !params.get("paper") && (() => {
        const fromView = params.get("from");
        if (fromView && params.has("evidence") && isProjectResearchAnalysisView(fromView)) return null;
        const returnTarget = fromView && ["my-work", "library", "clusters", "matrix", "limitations", "queue"].includes(fromView) ? fromView : "my-work";
        const returnLabel =
          returnTarget === "library"
            ? "Quay lại Thư viện"
            : returnTarget === "matrix"
            ? "Quay lại Ma trận tài liệu"
            : returnTarget === "limitations"
            ? "Quay lại Hạn chế"
            : returnTarget === "clusters"
            ? "Quay lại Phân tích tài liệu"
            : returnTarget === "queue"
            ? "Quay lại Hàng đợi"
            : "Quay lại Việc của tôi";
        return (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mb-4"
            onClick={() => void change(returnTarget)}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {returnLabel}
          </Button>
        );
      })()}

      {/* Main View Renderer */}
      <div
        id="research-literature-tabpanel"
        role="tabpanel"
        aria-labelledby={activePrimaryTabButtonId}
        className="min-w-0"
      >
        {view === "my-work" ? (
          <MyWorkView
            key={`my-work-${projectId}`}
            projectId={projectId}
            readOnly={readOnly}
            onOpenPaper={openPaper}
            onOpenAnalysis={openAnalysisForPaper}
            onSequenceChange={setPaperSequence}
            onSwitchView={(nextView, extra) => void change(nextView, extra)}
            onAddPaper={onAddPaper}
          />
        ) : view === "queue" ? (
          <ScreeningQueueView
            key={`queue-${projectId}`}
            projectId={projectId}
            readOnly={readOnly}
            onOpenPaper={openPaper}
            onSequenceChange={setPaperSequence}
            onAddPaper={onAddPaper}
          />
        ) : view === "my-proposals" ? (
          <MyProposalsView
            key={`my-proposals-${projectId}`}
            projectId={projectId}
            readOnly={readOnly}
            onOpenPaper={openPaper}
            onAddPaper={onAddPaper}
          />
        ) : view === "library" ? (
          <CollaborativeLibrary
            key={`library-${projectId}`}
            projectId={projectId}
            readOnly={readOnly}
            onAdd={onAddPaper}
            onOpenAnalysis={openAnalysisForPaper}
          />
        ) : view === "screening" ? (
          <ScreeningWorkspace key={`screening-${projectId}`} projectId={projectId} readOnly={readOnly} />
        ) : view === "evidence" ? (
          <ResearchEvidence projectId={projectId} readOnly={readOnly} />
        ) : view === "clusters" ? (
          <section aria-labelledby="literature-clusters-heading">
            <h2 id="literature-clusters-heading" className="mb-3 text-base font-semibold">{t("projectLiterature.compareClusters")}</h2>
            <LiteratureTopicClustersView
              key={`clusters-${projectId}`}
              projectId={projectId}
              readOnly={readOnly}
              onOpenPaper={openPaper}
            />
          </section>
        ) : (
          children
        )}
      </div>

      {/* Shared Reading & Assessment Dialog for any view outside library & dedicated evidence reading workspace */}
      {activePaperId && view !== "library" && view !== "evidence" && view !== "paper-analysis" && (
        <ReadingPaperModal
          projectId={projectId}
          paperId={activePaperId}
          readOnly={readOnly}
          onClose={closePaper}
          onOpenAnalysis={openAnalysisForPaper}
          backLabel={view === "queue" ? "Quay lại hàng đợi" : "Quay lại danh sách"}
          fromView={view}
          paperIds={paperSequence.length > 1 ? paperSequence.map(item => item.paperId) : undefined}
          onSelectPaper={paperSequence.length > 1 ? selectSequencePaper : undefined}
        />
      )}
    </div>
  );
}
