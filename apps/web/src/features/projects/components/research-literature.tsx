import { useState, useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { canLeaveWorkspace } from "./workspace-common";
import { CollaborativeLibrary } from "./collaborative-library";
import { MyWorkView } from "./my-work-view";
import { ScreeningQueueView } from "./screening-queue-view";
import { MyProposalsView } from "./my-proposals-view";
import { ScreeningWorkspace } from "./screening-workspace";
import { ProjectMentorAction } from "./project-mentor-action";
import { LiteratureTopicClustersView } from "./literature-topic-clusters";
import { ReadingPaperModal } from "./reading-paper-modal";
import { Button } from "@/components/ui/button";
import { Briefcase, Layers, UserCheck, BookOpen, FolderOpen, FolderKanban, Sliders } from "lucide-react";
import {
  buildEvidenceParams,
  buildLiteratureViewParams,
  buildPaperEvidenceIntent,
  evidenceRedirectParams,
  isProjectResearchAnalysisView,
  resolvePrimaryLiteratureTab,
  type EvidenceIntentStatus,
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
    title: "Phân cụm theo chủ đề, phương pháp và so sánh bài báo",
  },
];

const QUEUE_SUBTABS = [
  { view: "queue" as const, label: "Hàng đợi chung" },
  { view: "my-proposals" as const, label: "Tôi đã đề xuất" },
];

function revealActiveTab(tab: HTMLButtonElement | null | undefined) {
  const track = tab?.parentElement;
  if (!tab || !track) return;
  const bounds = tab.getBoundingClientRect();
  const viewport = track.getBoundingClientRect();
  if (bounds.left < viewport.left) track.scrollLeft += bounds.left - viewport.left;
  else if (bounds.right > viewport.right) track.scrollLeft += bounds.right - viewport.right;
}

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
    revealActiveTab(primaryTabRefs.current[PRIMARY_TABS.findIndex(tab => tab.id === primaryTab)]);
    revealActiveTab(queueTabRefs.current[QUEUE_SUBTABS.findIndex(tab => tab.view === view)]);
  }, [primaryTab, view, t]);

  useEffect(() => {
    setActivePaperId(params.get("paper"));
  }, [params]);

  // Extraction has one home: Research Gaps → Evidence. Old links to the Literature evidence view land there.
  useEffect(() => {
    if (view === "evidence") setParams(current => evidenceRedirectParams(current), { replace: true });
  }, [view, setParams]);

  const change = async (value: string, extraParams?: Record<string, string>) => {
    if (!(await canLeaveWorkspace())) return;
    setPaperSequence([]);
    const next = buildLiteratureViewParams(params, value);
    if (extraParams) {
      for (const [key, val] of Object.entries(extraParams)) next.set(key, val);
    }
    setParams(next, { replace: true });
  };

  const openEvidenceForPaper = async (paperId: string, status?: EvidenceIntentStatus, from = view) => {
    if (!(await canLeaveWorkspace())) return;
    setPaperSequence([]);
    const next = buildEvidenceParams(params, buildPaperEvidenceIntent(paperId, status, readOnly, from));
    setParams(next);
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

  const activePrimaryTabButtonId = `literature-primary-tab-${primaryTab}`;
  const isFocusedEvidenceReader =
    view === "evidence" && Boolean(params.get("extract") || params.get("paper"));

  const activePanelLabel = view === "screening" ? "literature-queue-workflow"
    : primaryTab === "queue" ? "literature-queue-tab-" + view
      : activePrimaryTabButtonId;

  return (
    <div className="research-workflow" data-no-i18n>
      {!readOnly && !isFocusedEvidenceReader && view !== "my-work" && <ProjectMentorAction projectId={projectId} />}
      {/* Keep navigation out of the focused evidence reader. */}
      {!isFocusedEvidenceReader && (
      <div className="papers-workspace-nav-bar">
        <nav
          className="papers-primary-tabs"
          role="tablist"
          aria-label={t("Không gian làm việc tài liệu nghiên cứu")}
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
                title={tab.title ? t(tab.title) : undefined}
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
                <span>{t(tab.label)}</span>
              </button>
            );
          })}
        </nav>

        <Button variant="ghost" size="sm" className="sr-only" tabIndex={-1} onClick={() => void change("organize")}>
          <FolderOpen size={13} className="mr-1.5" aria-hidden="true" />
          {t("Notes & Sources")}
        </Button>
      </div>
      )}

      {/* Queue Secondary Navigation */}
      {primaryTab === "queue" && (
        <div className="papers-subnav-bar">
          <div
            className="papers-subnav-tabs"
            role="tablist"
            aria-label={t("Phân loại hàng đợi đánh giá")}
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
                  <span>{t(sub.label)}</span>
                </button>
              );
            })}
          </div>

          <Button
            id="literature-queue-workflow"
            type="button"
            variant={view === "screening" ? "secondary" : "outline"}
            size="sm"
            aria-pressed={view === "screening"}
            aria-controls="research-literature-tabpanel"
            className="papers-queue-workflow-btn"
            onClick={() => void change("screening")}
            title={t("Quy trình và kiểm soát sàng lọc nâng cao")}
          >
            <Sliders size={13} aria-hidden="true" />
            {t("Quy trình sàng lọc")}
          </Button>
        </div>
      )}

      {/* Main View Renderer */}
      <div
        id="research-literature-tabpanel"
        role={view === "screening" ? "region" : "tabpanel"}
        aria-labelledby={activePanelLabel}
        className="min-w-0"
      >
        {view === "my-work" ? (
          <MyWorkView
            key={`my-work-${projectId}`}
            projectId={projectId}
            readOnly={readOnly}
            onOpenPaper={openPaper}
            onOpenEvidence={(paperId, status) => void openEvidenceForPaper(paperId, status, "my-work")}
            onSequenceChange={setPaperSequence}
            onSwitchView={(nextView, extra) => void change(nextView, extra)}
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
          />
        ) : view === "screening" ? (
          <ScreeningWorkspace key={`screening-${projectId}`} projectId={projectId} readOnly={readOnly} />
        ) : view === "evidence" ? (
          null
        ) : primaryTab === "analysis" ? (
          <section aria-labelledby="literature-clusters-heading">
            <h2 id="literature-clusters-heading" className="mb-3 text-base font-semibold">{t("Topics and comparison")}</h2>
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
      {activePaperId && view !== "library" && view !== "evidence" && (
        <ReadingPaperModal
          projectId={projectId}
          paperId={activePaperId}
          readOnly={readOnly}
          onClose={closePaper}
          backLabel={view === "queue" ? "Quay lại hàng đợi" : "Quay lại danh sách"}
          fromView={view}
          paperIds={paperSequence.length > 1 ? paperSequence.map(item => item.paperId) : undefined}
          onSelectPaper={paperSequence.length > 1 ? selectSequencePaper : undefined}
        />
      )}
    </div>
  );
}
