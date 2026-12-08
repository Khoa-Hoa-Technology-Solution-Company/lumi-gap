import { withoutSourceLocators } from "@/utils/source-locators";
import type { ElementType, ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  GitBranch,
  Lightbulb,
  Loader2,
  MessageSquare,
  Search,
  TrendingUp,
  Undo2,
  Users,
  XCircle,
  Zap,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { GapStatus, ResearchGapItem } from "@trend/shared-types";
import { AiEvaluation } from "@/components/ai-evaluation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/panel";
import { ClosureStatusBadge, GapClosurePanel } from "@/features/gap-closure";
import { forumGapCopy } from "@/features/forum/forum-gap-copy";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { GapDirectionsPanel } from "./gap-directions";
import { GapScopeNote, GapSignalNote } from "./gap-evidence-summary";
import { GapExpertValidationPanel, PersonalGapRevision } from "./gap-expert-validation";
import { GapNextStep } from "./gap-next-step";
import { GapOrigin } from "./gap-origin";
import { GapRefinementNote } from "./gap-refinement-note";
import { gapStrength } from "../gap-presentation";
import { useGapCommunityDiscussions, usePatchGapStatus } from "../hooks/use-gaps";

interface GapDetailContentProps {
  gap: ResearchGapItem;
  /** Called after a status change succeeds (close the drawer / clear the selection). */
  onStatusChanged: () => void;
  onProjectAction?: (gap: ResearchGapItem, mode: "select" | "create") => void;
  /** When set (project context), shows a button that turns this gap into a research proposal draft. */
  onDraftProposal?: (gap: ResearchGapItem) => void;
  /** Rendered at the right of the eyebrow row (close button). */
  headerAction?: ReactNode;
  /** Element used for the gap title; the drawer passes the dialog title. */
  TitleTag?: ElementType;
  /** Element used for the screen-reader description; the drawer passes the dialog description. */
  DescriptionTag?: ElementType;
}

function Section({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel className="uppercase tracking-wider">{title}</SectionLabel>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Full detail of one research gap. Shared by the slide-over drawer (small screens) and the sticky panel (wide screens). */
export function GapDetailContent({
  gap,
  onStatusChanged,
  onProjectAction,
  onDraftProposal,
  headerAction,
  TitleTag = "h2",
  DescriptionTag = "p",
}: GapDetailContentProps) {
  const { t, language } = useI18n();
  const community = useGapCommunityDiscussions(gap.id);
  const { mutateAsync: patchStatus, isPending: isPatching } = usePatchGapStatus();
  const supportingPaperIds = new Set(gap.supportingPaperIds);
  const strength = gapStrength(gap.evidenceStatus);

  const handleUpdateStatus = async (status: GapStatus) => {
    try {
      await patchStatus({ id: gap.id, status });
      toast.success(t("Opportunity marked as {{status}}", { status: t(status) }));
      onStatusChanged();
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || t("Failed to update opportunity status."));
    }
  };

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t("Research Opportunity Detail")}</span>
          {headerAction}
        </div>
        <TitleTag className="flex items-start gap-2 font-display text-lg font-semibold leading-tight tracking-[-0.02em] text-foreground">
          <Lightbulb className="mt-1 size-5 shrink-0 text-teal" aria-hidden="true" />
          <span className="min-w-0 break-words">{gap.title}</span>
        </TitleTag>
        <DescriptionTag className="sr-only">
          {t("Research opportunity detail showing source, corpus evidence, reviewed papers, AI directions, and evaluation.")}
        </DescriptionTag>

        <div className="border-b border-border pb-3">
          {gap.analysisMode === "DRAFT" && <Badge variant="outline">Nháp · kết quả sơ bộ</Badge>}
          <GapOrigin source={gap.source} sourceReportId={gap.sourceReportId} topic={gap.topic} analysisId={gap.analysisId} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onProjectAction && !gap.projectId && (
            <div className="flex flex-wrap gap-2" data-no-i18n>
              <Button size="sm" variant="outline" disabled={gap.status !== "active" || gap.closureStatus === "CLOSED"} onClick={() => onProjectAction(gap, "select")}>{language === "vi" ? "Thêm vào dự án" : "Add to project"}</Button>
              <Button size="sm" variant="ghost" disabled={gap.status !== "active" || gap.closureStatus === "CLOSED"} onClick={() => onProjectAction(gap, "create")}>{language === "vi" ? "Tạo dự án từ ý tưởng" : "Create project from idea"}</Button>
            </div>
          )}
          {onProjectAction && gap.projectId && (
            <Link className="text-sm text-primary underline" to={`/projects/${encodeURIComponent(gap.projectId)}?tab=gaps&gap=${encodeURIComponent(gap.id)}`}>{language === "vi" ? "Mở trong dự án" : "Open in project"}</Link>
          )}
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <Link to={`/home?q=${encodeURIComponent(gap.probe ? `${gap.probe.topicA} ${gap.probe.topicB}` : gap.title)}`}>
              <Search className="h-3.5 w-3.5" />
              {t("Search papers")}
            </Link>
          </Button>
          <Badge variant={strength.variant}>{t(strength.label)}</Badge>
          <ClosureStatusBadge status={gap.closureStatus} bound={gap.latestClosureCheck?.bound} className="px-2.5" />
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{t(strength.tooltip)}</p>
        {gap.probe && <GapScopeNote evidenceScopeSize={gap.evidenceScopeSize} />}

        <div className="flex flex-wrap items-center gap-2">
          {onDraftProposal && (
            <Button size="sm" disabled={isPatching} onClick={() => onDraftProposal(gap)} className="gap-1.5">
              <FilePlus2 className="h-3.5 w-3.5" />
              {t("Draft research proposal")}
            </Button>
          )}
          {/* Only the creator or the project owner may change the status; older payloads omit canManage. */}
          {gap.canManage === false ? null : gap.status === "active" ? (
            <>
              <Button size="sm" variant="outline" disabled={isPatching} onClick={() => handleUpdateStatus("resolved")} className="gap-1.5">
                {isPatching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                {t("Mark as Resolved")}
              </Button>
              <Button size="sm" variant="outline" disabled={isPatching} onClick={() => handleUpdateStatus("dismissed")} className="gap-1.5">
                {isPatching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5 text-destructive" />}
                {t("Dismiss opportunity")}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={isPatching} onClick={() => handleUpdateStatus("active")} className="gap-1.5">
              {isPatching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5 text-primary" />}
              {t("Restore to Active")}
            </Button>
          )}
        </div>
      </header>

      <GapRefinementNote refinement={gap.refinement} papers={gap.possibleCounterPapers} />
      <GapNextStep step={gap.nextStep} />

      <Section title={t("Why this gap exists")}>
        <p className="rounded-xl bg-surface-2 p-4 text-sm leading-relaxed text-foreground-2">{withoutSourceLocators(gap.description)}</p>
        {gap.rationale && (
          <div className="rounded-xl bg-apricot-soft p-4">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Zap className="size-3.5 text-apricot" aria-hidden="true" /> {t("Rationale")}
            </span>
            <p className="text-xs italic leading-relaxed text-foreground-2">{withoutSourceLocators(gap.rationale)}</p>
          </div>
        )}
      </Section>

      <Section title={t("Corpus Evidence")}>
        {gap.probe ? (
          <div className="space-y-4 rounded-xl bg-surface-2 p-4">
            {gap.lowSample && (
              <div className="flex gap-2 rounded-lg bg-apricot-soft p-3 text-xs leading-relaxed text-foreground-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-apricot" />
                <span>
                  <strong>{t("Low sample")}.</strong> {t("A probe topic has too few matching corpus papers, so treat this evidence score with caution.")}
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              {([[t("Topic Concept A"), gap.probe.topicA], [t("Topic Concept B"), gap.probe.topicB]] as const).map(([label, value]) => (
                <div key={label} className="min-w-0 space-y-1">
                  <span className="block text-[11px] font-medium uppercase text-muted-foreground">{label}</span>
                  <span className="block truncate rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">{value}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-border pt-3">
              <div className="rounded-lg bg-card p-2 text-center">
                <span className="block text-[11px] font-medium uppercase text-muted-foreground">{t("Intersection")}</span>
                <span className="font-mono text-sm font-medium text-foreground">{gap.intersectionCount ?? 0}</span>
                <span className="block text-[11px] text-muted-foreground">{t("papers")}</span>
              </div>
              <div className="rounded-lg bg-card p-2 text-center">
                <span className="block text-[11px] font-medium uppercase text-muted-foreground">{t("Growth Trend")}</span>
                <span className="flex items-center justify-center gap-0.5 font-mono text-sm font-medium text-verdict-rising">
                  <TrendingUp className="size-3.5" />
                  {gap.parentTrend ? `${Math.round(gap.parentTrend.growthRatePct)}%` : "0%"}
                </span>
                <span className="block text-[11px] text-muted-foreground">{gap.parentTrend?.cagrPct != null ? ` ${t("CAGR")}` : t("/year")}</span>
              </div>
            </div>

            <GapSignalNote intersectionCount={gap.intersectionCount} underExplored={gap.underExplored} />
            <div className="space-y-1 rounded-lg bg-card p-3 text-xs leading-relaxed text-foreground-2" title={gap.globalEvidence ? undefined : t("OpenAlex count unavailable")}>
              <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{t("OpenAlex (whole literature)")}</span>
              {gap.globalEvidence ? (
                <>
                  <span className="block">
                    {t("Intersection: {{intersection}} · Topic A: {{a}} · Topic B: {{b}}", {
                      intersection: formatNumber(gap.globalEvidence.intersectionCount),
                      a: formatNumber(gap.globalEvidence.parentCounts.a),
                      b: formatNumber(gap.globalEvidence.parentCounts.b),
                    })}
                  </span>
                  {(gap.globalEvidence.yearFrom !== undefined || gap.globalEvidence.yearTo !== undefined) && (
                    <span className="block text-muted-foreground">{t("Years: {{range}}", { range: `${gap.globalEvidence.yearFrom ?? "…"}–${gap.globalEvidence.yearTo ?? "…"}` })}</span>
                  )}
                </>
              ) : (
                <span className="block italic text-muted-foreground">{t("OpenAlex count unavailable")}</span>
              )}
            </div>

            {gap.parentTrend && gap.parentCounts && (
              <div className="flex items-start gap-2 rounded-lg bg-card p-3 text-xs leading-relaxed text-foreground-2">
                <GitBranch className="mt-0.5 size-4 shrink-0 text-teal" />
                <span>
                  {t("Parent topic")} <code className="rounded bg-surface-3 px-1 py-0.5 font-mono text-[11px]">"{gap.parentTrend.topic}"</code> {t("has")}{" "}
                  <strong>{formatNumber(gap.parentTrend.topic === gap.probe.topicA ? gap.parentCounts.a : gap.parentCounts.b)}</strong>{" "}
                  {t("historical papers in the current corpus.")}
                </span>
              </div>
            )}

            {gap.projectEvidence && (
              <div className="space-y-1 rounded-lg bg-card p-3 text-xs leading-relaxed text-foreground-2">
                <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  {t("In this project's literature ({{count}} papers)", { count: formatNumber(gap.projectEvidence.scopePaperCount) })}
                </span>
                <span className="block">
                  {t("Intersection: {{intersection}} · Topic A: {{a}} · Topic B: {{b}}", {
                    intersection: formatNumber(gap.projectEvidence.intersectionCount),
                    a: formatNumber(gap.projectEvidence.parentCounts.a),
                    b: formatNumber(gap.projectEvidence.parentCounts.b),
                  })}
                </span>
                <span className="block italic text-muted-foreground">
                  {t("Context only. It does not decide the under-explored signal, which always uses the whole corpus.")}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex gap-2.5 rounded-xl bg-surface-2 p-4 text-xs leading-relaxed text-muted-foreground">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{t("This gap is AI-only because no corpus probe was saved. Treat it as a brainstorming candidate until regenerated or backfilled.")}</span>
          </div>
        )}
      </Section>

      <Section title={t("Reviewed evidence set")} aside={<Badge variant="teal">{gap.evidencePapers.length} {t("papers")}</Badge>}>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("These are the papers the AI read to produce this analysis. Papers marked Direct support were cited for this specific opportunity.")}
        </p>
        {gap.evidencePapers.length > 0 ? (
          <ol className="space-y-2.5">
            {gap.evidencePapers.map((paper, index) => {
              const isDirectSupport = supportingPaperIds.has(paper.id);
              return (
                <li key={paper.id} className="flex gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:border-teal/40">
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded-md bg-teal-soft font-mono text-xs font-medium text-teal"
                    aria-label={`${t("Evidence")} ${index + 1}`}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Link
                      to={`/papers/${paper.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex max-w-full items-start gap-1 break-words text-xs font-semibold leading-snug text-foreground hover:text-primary"
                    >
                      <span>{paper.title}</span>
                      <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
                    </Link>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      {paper.publicationYear && <span className="font-mono">{paper.publicationYear}</span>}
                      {paper.journalName && <span>{paper.journalName}</span>}
                      {paper.citationCount !== undefined && <span>{formatNumber(paper.citationCount)} {t("citations")}</span>}
                      {isDirectSupport && <Badge variant="teal" className="px-2 py-0 text-[11px]">{t("Direct support")}</Badge>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="rounded-xl bg-surface-2 p-4 text-xs italic text-muted-foreground">
            {t("No reviewed evidence papers were saved for this legacy opportunity.")}
          </div>
        )}
      </Section>

      {gap.counterPapers?.length ? (
        <Section title={t("Counter-evidence")}>
          <ul className="space-y-2">
            {gap.counterPapers.map((paper) => (
              <li key={paper.id} className="rounded-xl border border-destructive/20 bg-destructive/5 p-2.5 text-xs">
                <Link to={`/papers/${paper.id}`} className="font-semibold text-foreground hover:underline">{paper.title}</Link>
                {paper.publicationYear ? <span className="ml-2 font-mono text-muted-foreground">{paper.publicationYear}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {gap.possibleCounterPapers?.length ? (
        <Section title={t("Possible counter-evidence")}>
          <p className="text-xs leading-relaxed text-foreground-2">
            {t("Found automatically: these corpus papers are close to this gap and may already answer it. Read them before relying on the gap.")}
          </p>
          <ul className="space-y-2">
            {gap.possibleCounterPapers.map((paper) => (
              <li key={paper.id} className="rounded-xl bg-apricot-soft p-2.5 text-xs">
                <Link to={`/papers/${paper.id}`} className="font-semibold text-foreground hover:underline">{paper.title}</Link>
                {paper.publicationYear ? <span className="ml-2 font-mono text-muted-foreground">{paper.publicationYear}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <div className="border-t border-border pt-5">
        <Section
          title={<>{t("Community")} {t("Discussion")}</>}
          aside={
            <Button asChild size="sm" variant="outline">
              <Link to={`/forum/new?type=RESEARCH_GAP_DISCUSSION&gap=${gap.id}`}>
                <MessageSquare className="h-3.5 w-3.5" />
                {t("Start discussion")}
              </Link>
            </Button>
          }
        >
          <p className="text-xs leading-relaxed text-muted-foreground">{forumGapCopy.activityBoundary}</p>
          {community.isLoading ? (
            <div className="h-28 animate-pulse rounded-xl bg-surface-3" />
          ) : community.data ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <CommunityStat icon={MessageSquare} label={t("Discussions")} value={community.data.summary.threadCount} />
                <CommunityStat icon={Users} label={t("Participants")} value={community.data.summary.participantCount} />
                <CommunityStat icon={BookOpen} label={t("Citations")} value={community.data.summary.citationCount} />
              </div>
              {community.data.discussions.length ? (
                <div className="space-y-2">
                  {community.data.discussions.slice(0, 3).map((discussion) => (
                    <Link key={discussion.id} to={`/forum/${discussion.id}`} className="block rounded-xl border border-border bg-card p-3 transition-colors hover:border-teal/40 hover:bg-teal-soft/40">
                      <div className="flex items-start justify-between gap-3">
                        <h4 className="line-clamp-2 text-xs font-semibold leading-5 text-foreground">{discussion.title}</h4>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        {discussion.community?.name ? <span>{discussion.community.name}</span> : null}
                        <span>{discussion.commentCount} {t("responses")}</span>
                        <span>{discussion.voteScore} {t("helpful")}</span>
                        <span>{discussion.references?.length ?? 0} {t("citations")}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border p-4 text-xs leading-relaxed text-muted-foreground">{forumGapCopy.noDiscussions}</div>
              )}
              {community.data.discussions.length ? (
                <Button asChild size="sm" variant="ghost" className="w-full justify-center">
                  <Link to={`/forum?linkedResearchGapId=${gap.id}`}>{t("View")} {t("discussions")}</Link>
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">{forumGapCopy.unavailable}</div>
          )}
        </Section>
      </div>

      <div className="border-t border-border pt-5">
        <Section title={t("Closure check")}>
          <GapClosurePanel gap={gap} />
        </Section>
      </div>

      <PersonalGapRevision gap={gap} />

      <Section title={t("Next research directions")}>
        <GapDirectionsPanel gapId={gap.id} supportingPapers={gap.supportingPapers} variant="flat" autoFetch />
      </Section>

      <div className="border-t border-border pt-5">
        <Section title={t("AI Evaluation")}>
          <AiEvaluation targetKind="gap" targetId={gap.id} variant="flat" />
        </Section>
      </div>

      <GapExpertValidationPanel gap={gap} canRequestReview={gap.projectId ? false : undefined} />
    </div>
  );
}

function CommunityStat({ icon: Icon, label, value }: { icon: typeof MessageSquare; label: string; value: number }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <Icon className="size-3.5 text-teal" />
      <div className="mt-2 font-mono text-sm font-medium text-foreground">{value}</div>
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
    </div>
  );
}
