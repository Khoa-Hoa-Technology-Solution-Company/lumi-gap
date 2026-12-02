import { useLatest } from "@/hooks/use-latest";
import { useState, useEffect, useMemo } from "react";
import { useParams } from "react-router-dom";
import { PageSkeleton, SectionErrorState } from "@/components/loading";
import { TabPanel, Tabs, type TabItem } from "@/components/ui/tabs";
import { isAdminSystemRole } from "@trend/shared-types";
import {
  usePaper,
  usePaperReferences,
  usePaperRelatedWorks,
  useTranslatePaper,
  usePaperTranslationCapabilities,
} from "@/features/papers";
import { useSearch } from "@/features/search";
import { useBookmarkStatus, useCreateBookmark, useDeleteBookmark } from "@/features/bookmarks";
import { usePaperReportCount } from "@/features/reports/hooks/use-paper-report-count";
import { useAuthStore } from "@/stores/auth-store";
import { api } from "@/services/api-client";
import { toast } from "sonner";
import { CompareDialog } from "@/features/compare";
import type { QualityView } from "@trend/shared-types";
import { getPaperPdfPanelState, shouldShowReadPdfAction } from "./paper-pdf-panel";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";

import { PaperActionBar } from "@/features/papers/components/paper-detail/paper-action-bar";
import { PaperHeader } from "@/features/papers/components/paper-detail/paper-header";
import { PaperReadingSection } from "@/features/papers/components/paper-detail/paper-reading-section";
import { PaperResearchSignalsSection } from "@/features/papers/components/paper-detail/paper-research-signals-section";
import {
  PaperCitedByPanel,
  PaperReferencesPanel,
  PaperRelatedPanel,
} from "@/features/papers/components/paper-detail/paper-relationships-section";
import { PaperMetadataSidebar } from "@/features/papers/components/paper-detail/paper-metadata-sidebar";
import { PaperPdfSection } from "@/features/papers/components/paper-detail/paper-pdf-section";
import { getApiErrorMessage, usePaperPdfActions } from "@/features/papers/components/paper-detail/use-paper-pdf-actions";
import { PaperKnowledgePanel } from "@/features/papers/components/paper-knowledge-panel";

type PaperTab = "overview" | "citations" | "references" | "related";

export function PaperDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const {
    data: paper,
    isLoading,
    isError: isPaperError,
    error: paperError,
    refetch,
  } = usePaper(id);
  const currentUser = useAuthStore((s) => s.user);
  const isAdmin = isAdminSystemRole(currentUser?.systemRole);
  const { data: bookmarkStatus } = useBookmarkStatus("paper", id, {
    enabled: Boolean(currentUser),
  });
  const createBookmark = useCreateBookmark();
  const deleteBookmark = useDeleteBookmark();
  const { data: reportCount, isLoading: isReportCountLoading } = usePaperReportCount(id);

  const {
    data: refResponse,
    isLoading: isRefsLoading,
    isError: isRefsError,
    refetch: refetchReferences,
  } = usePaperReferences(id);
  const references = refResponse?.references;
  const totalReferenced = refResponse?.totalReferenced;

  const {
    data: openAlexRelatedResponse,
    isLoading: isOpenAlexRelatedLoading,
    isError: isOpenAlexRelatedError,
    refetch: refetchOpenAlexRelated,
  } = usePaperRelatedWorks(id);

  const translatePaper = useTranslatePaper(id);
  const { data: translationCapabilities } = usePaperTranslationCapabilities();
  const [translationLanguage, setTranslationLanguage] = useState("vi");
  const [showTranslation, setShowTranslation] = useState(false);

  useEffect(() => {
    const supported = translationCapabilities?.targetLanguages ?? [];
    const firstSupported = supported[0];
    if (firstSupported && !supported.includes(translationLanguage)) {
      setTranslationLanguage(firstSupported);
      setShowTranslation(false);
    }
  }, [translationCapabilities?.targetLanguages, translationLanguage]);

  const {
    data: relatedData,
    isLoading: isRelatedLoading,
    isError: isRelatedError,
    refetch: refetchRelated,
  } = useSearch(
    {
      q: paper?.title || "",
      pageSize: 5,
    },
    { enabled: Boolean(paper?.title) },
  );

  const relatedPapers = useMemo(() => {
    if (!relatedData?.papers) return [];
    return relatedData.papers.filter((candidate) => candidate.id !== id).slice(0, 4);
  }, [relatedData, id]);

  const translation =
    translatePaper.data?.paperId === paper?.id &&
    translatePaper.data?.targetLanguage === translationLanguage
      ? translatePaper.data
      : undefined;

  const [ratingView, setRatingView] = useState<QualityView | null>(null);
  const [ratingLoading, setRatingLoading] = useState(Boolean(currentUser));
  const [ratingError, setRatingError] = useState<string | null>(null);

  const fetchRatingView = async () => {
    setRatingLoading(true);
    setRatingError(null);
    try {
      const res = await api.get(`/quality/paper/${id}`);
      if (res.data.success) {
        setRatingView(res.data.data);
      }
    } catch (err) {
      console.error("Failed to fetch paper rating view:", err);
      setRatingError(getApiErrorMessage(err, t("Ratings are temporarily unavailable.")));
    } finally {
      setRatingLoading(false);
    }
  };

  const pdfActions = usePaperPdfActions(paper, id, refetch);

  const refreshRatingAndCurrentUser = async () => {
    await fetchRatingView();
    await pdfActions.refreshCurrentUser();
  };

  const fetchRatingViewRef = useLatest(fetchRatingView);
  useEffect(() => {
    if (id && currentUser) void fetchRatingViewRef.current();
    else setRatingLoading(false);
  }, [id, currentUser, fetchRatingViewRef]);

  const [compareOpen, setCompareOpen] = useState(false);
  const [tab, setTab] = useState<PaperTab>("overview");

  if (isLoading) {
    return <PageSkeleton variant="paper-detail" label={t("loading.paperDetail")} />;
  }

  if (isPaperError) {
    const message = (paperError as {
      response?: { status?: number; data?: { error?: { message?: string } } };
      message?: string;
    })?.response;
    return (
      <main className="container mx-auto max-w-2xl px-4 py-16">
        <SectionErrorState
          error={paperError}
          description={message?.data?.error?.message}
          onRetry={() => void refetch()}
        />
      </main>
    );
  }

  if (!paper) {
    return (
      <main className="container mx-auto max-w-2xl px-4 py-16">
        <SectionErrorState error={{ response: { status: 404 } }} />
      </main>
    );
  }

  const isBookmarked = !!bookmarkStatus?.bookmarked;
  const bookmarkId = bookmarkStatus?.bookmarkId;

  const pdfPanel = getPaperPdfPanelState({ paper, currentUser });
  const showReadPdfAction = shouldShowReadPdfAction(paper, pdfPanel.canDownloadPdf);
  const displayPaperStatus =
    paper.paperStatus ?? (paper.pdfPath || pdfPanel.isExternalPdf ? "downloaded" : "not-downloaded");

  const displayTitle = showTranslation && translation ? translation.translatedTitle : paper.title;
  const displayAbstract = showTranslation && translation
    ? translation.translatedAbstract
    : paper.abstractText;

  const handleTranslate = () => {
    translatePaper.mutate(translationLanguage, {
      onSuccess: () => setShowTranslation(true),
      onError: (error) => {
        toast.error(getApiErrorMessage(error, t("Paper translation failed. Please try again.")));
      },
    });
  };

  const handleBookmarkToggle = () => {
    if (!currentUser) {
      toast.error(t("Sign in to save papers."));
      return;
    }
    if (isBookmarked && bookmarkId) {
      deleteBookmark.mutate({ id: bookmarkId, targetKind: "paper", targetId: id! });
    } else {
      createBookmark.mutate({ targetKind: "paper", targetId: id! });
    }
  };

  const referenceCount = totalReferenced ?? references?.length;
  const relatedCount = (openAlexRelatedResponse?.totalRelated ?? openAlexRelatedResponse?.relatedWorks?.length ?? 0) + relatedPapers.length;
  const tabItems: TabItem<PaperTab>[] = [
    { value: "overview", label: t("Overview") },
    { value: "citations", label: t("Cited by"), count: formatNumber(paper.citationCount) },
    { value: "references", label: t("References"), count: referenceCount === undefined ? undefined : formatNumber(referenceCount) },
    { value: "related", label: t("Related"), count: formatNumber(relatedCount) },
  ];

  return (
    <main
      className="mx-auto w-full max-w-[1320px] space-y-6"
      data-testid="paper-detail-page"
    >
      <div className="flex flex-col gap-7 lg:flex-row lg:items-start">
        <article className="min-w-0 flex-1 space-y-6">
          <PaperHeader
            paper={paper}
            title={displayTitle}
            paperStatus={displayPaperStatus}
            totalReferenced={totalReferenced}
          />

          <PaperActionBar
            paper={paper}
            isSignedIn={Boolean(currentUser)}
            showReadPdf={showReadPdfAction}
            isDownloading={pdfActions.downloading}
            onReadPdf={pdfActions.read}
            isBookmarked={isBookmarked}
            isBookmarkPending={createBookmark.isPending || deleteBookmark.isPending}
            onToggleBookmark={handleBookmarkToggle}
            onCompare={() => setCompareOpen(true)}
            translate={{
              isSignedIn: Boolean(currentUser),
              capabilities: translationCapabilities,
              language: translationLanguage,
              onLanguageChange: (language) => {
                setTranslationLanguage(language);
                setShowTranslation(false);
              },
              showTranslation,
              hasTranslation: Boolean(translation),
              isPending: translatePaper.isPending,
              onTranslate: handleTranslate,
              onToggleTranslation: () => setShowTranslation((current) => !current),
            }}
          />

          <Tabs items={tabItems} value={tab} onValueChange={setTab} label={t("Paper content")} idBase="paper-detail" />

          <TabPanel idBase="paper-detail" value={tab} className="space-y-5">
            {tab === "overview" && (
              <>
                <PaperReadingSection
                  paper={paper}
                  displayAbstract={displayAbstract}
                  showTranslation={showTranslation}
                  translationLanguage={translationLanguage}
                  translationSourceLanguage={translation?.sourceLanguage ?? paper.language}
                  translationProvider={translation?.provider || "AI Translator"}
                  onToggleTranslation={() => setShowTranslation((current) => !current)}
                />
                <PaperResearchSignalsSection paper={paper} currentUser={currentUser} />
                {paper.dataStatus === "active" && <PaperKnowledgePanel paperId={paper.id} />}
                {pdfPanel.shouldShowPanel && (
                  <PaperPdfSection paper={paper} panel={pdfPanel} isAdmin={isAdmin} actions={pdfActions} />
                )}
              </>
            )}
            {tab === "citations" && <PaperCitedByPanel paper={paper} />}
            {tab === "references" && (
              <PaperReferencesPanel
                references={references}
                totalReferenced={totalReferenced}
                inCorpus={refResponse?.inCorpus}
                isLoading={isRefsLoading}
                isError={isRefsError}
                onRetry={() => void refetchReferences()}
              />
            )}
            {tab === "related" && (
              <PaperRelatedPanel
                openAlexRelatedResponse={openAlexRelatedResponse}
                isOpenAlexRelatedLoading={isOpenAlexRelatedLoading}
                isOpenAlexRelatedError={isOpenAlexRelatedError}
                onRetryOpenAlexRelated={() => void refetchOpenAlexRelated()}
                relatedPapers={relatedPapers}
                isRelatedLoading={isRelatedLoading}
                isRelatedError={isRelatedError}
                onRetryRelated={() => void refetchRelated()}
              />
            )}
          </TabPanel>
        </article>

        <PaperMetadataSidebar
          paper={paper}
          reportCount={reportCount}
          isReportCountLoading={isReportCountLoading}
          currentUser={currentUser}
          ratingView={ratingView}
          ratingLoading={ratingLoading}
          ratingError={ratingError}
          onRefreshRatingView={refreshRatingAndCurrentUser}
        />
      </div>

      {currentUser && (
        <CompareDialog open={compareOpen} onOpenChange={setCompareOpen} currentPaper={paper} />
      )}
    </main>
  );
}
