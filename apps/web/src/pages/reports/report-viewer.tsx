import { useLatest } from "@/hooks/use-latest";
import { confirmAction } from "@/services/confirmation";
import React, { useState, useEffect, type ReactNode } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { Compass, Download, CheckCircle2, Sparkles, Loader2, XCircle, Star, Trash2, Bookmark as BookmarkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { PageHeader } from "@/components/page-header";
import { useReport } from "@/features/reports/hooks/use-reports";
import { useBookmarkStatus, useCreateBookmark, useDeleteBookmark } from "@/features/bookmarks";
import ReactMarkdown from "react-markdown";
import { withoutSourceLocators } from "@/utils/source-locators";
import remarkGfm from "remark-gfm";
import { api } from "@/services/api-client";
import { toast } from "sonner";
import { AiEvaluation } from "@/components/ai-evaluation";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { useQueryClient } from "@tanstack/react-query";
import { isAdminSystemRole, type PaperRef } from "@trend/shared-types";

const CITATION_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

function linkReportCitations(markdown: string, groundingPapers: PaperRef[] = []): string {
  if (groundingPapers.length === 0) return markdown;

  return markdown.replace(CITATION_PATTERN, (match, rawNumbers: string, offset: number, source: string) => {
    // Keep existing markdown links/reference definitions intact, e.g. [1](url).
    const nextChar = source[offset + match.length];
    if (nextChar === "(" || nextChar === ":") return match;

    const linked = rawNumbers
      .split(",")
      .map((raw) => Number(raw.trim()))
      .filter((n) => Number.isInteger(n))
      .map((n) => {
        const paper = groundingPapers[n - 1];
        if (!paper) return `[${n}]`;
        return `[\\[${n}\\]](/papers/${encodeURIComponent(paper.id)} "${citationTitle(n, paper)}")`;
      });

    return linked.length > 0 ? linked.join(", ") : match;
  });
}

function citationTitle(n: number, paper: PaperRef): string {
  const authors = paper.authors?.map((author) => author.displayName).filter(Boolean) ?? [];
  const authorText = authors.length > 0 ? ` - ${authors.slice(0, 3).join(", ")}${authors.length > 3 ? " et al." : ""}` : "";
  return escapeMarkdownTitle(`Citation [${n}] - ${paper.title} (${paper.publicationYear})${authorText}`);
}

function escapeMarkdownTitle(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/[\r\n]+/g, " ");
}

function isGroundingCitationLink(href?: string, title?: string): boolean {
  return Boolean(href?.startsWith("/papers/") && title?.startsWith("Citation ["));
}

interface TocEntry {
  id: string;
  text: string;
  level: 2 | 3;
}

function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\u0080-\uffff]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (React.isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

/** H2/H3 headings of the markdown body (outside code fences), for the table of contents. */
function extractToc(markdown: string): TocEntry[] {
  const entries: TocEntry[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const text = (match[2] ?? "").replace(/[*_`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    entries.push({ id: headingSlug(text), text, level: (match[1] ?? "").length === 2 ? 2 : 3 });
  }
  return entries;
}

const READING_COLUMN =
  "text-[15.5px] leading-[1.75] text-foreground-2 [&_p]:my-4 [&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1.5 " +
  "[&_h2]:mb-3 [&_h2]:mt-10 [&_h2]:scroll-mt-24 [&_h2]:font-display [&_h2]:text-[1.375rem] [&_h2]:font-semibold [&_h2]:leading-tight [&_h2]:tracking-[-0.02em] [&_h2]:text-foreground " +
  "[&_h3]:mb-2 [&_h3]:mt-7 [&_h3]:scroll-mt-24 [&_h3]:font-display [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:tracking-[-0.015em] [&_h3]:text-foreground " +
  "[&_strong]:font-semibold [&_strong]:text-foreground [&_a]:text-primary [&_a]:underline-offset-2 hover:[&_a]:underline " +
  "[&_blockquote]:my-5 [&_blockquote]:border-l-2 [&_blockquote]:border-border-strong [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground " +
  "[&_table]:my-5 [&_table]:w-full [&_table]:text-sm [&_th]:border-b [&_th]:border-border [&_th]:bg-surface-2 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_td]:border-b [&_td]:border-border [&_td]:px-3 [&_td]:py-2 " +
  "[&_code]:rounded [&_code]:bg-surface-3 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[13px] [&_pre]:my-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-surface-3 [&_pre]:p-4";

function ReportToc({ entries }: { entries: TocEntry[] }) {
  const { t } = useI18n();
  if (entries.length === 0) return null;
  return (
    <Panel as="aside" aria-label={t("Table of contents")}>
      <PanelHeader title={t("Contents")} />
      <PanelBody>
        <ol className="space-y-1 border-l border-border text-[13px]">
          {entries.map((entry) => (
            <li key={`${entry.id}-${entry.text}`}>
              <a
                href={`#${entry.id}`}
                className={cn(
                  "-ml-px block border-l border-transparent py-1 text-muted-foreground transition-colors hover:border-foreground hover:text-foreground",
                  entry.level === 2 ? "pl-3" : "pl-6",
                )}
              >
                {entry.text}
              </a>
            </li>
          ))}
        </ol>
      </PanelBody>
    </Panel>
  );
}

function ReportSources({ papers }: { papers: PaperRef[] }) {
  const { t } = useI18n();
  if (papers.length === 0) return null;
  return (
    <Panel as="aside" aria-label={t("Sources")}>
      <PanelHeader title={t("Sources")} actions={<span className="font-mono text-xs text-muted-foreground">{papers.length}</span>} />
      <PanelBody>
        <ol className="space-y-3">
          {papers.map((paper, index) => (
            <li key={paper.id} className="flex gap-2.5">
              <span className="mt-0.5 inline-flex h-5 min-w-[1.5rem] shrink-0 items-center justify-center rounded-md bg-teal-soft px-1 font-mono text-[11px] font-medium text-teal">
                {index + 1}
              </span>
              <div className="min-w-0">
                <Link to={`/papers/${paper.id}`} className="line-clamp-3 text-[13px] font-medium leading-snug text-foreground hover:text-primary">
                  {paper.title}
                </Link>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {paper.authors?.[0]?.displayName ?? ""}
                  {paper.authors && paper.authors.length > 1 ? " et al." : ""}
                  {paper.publicationYear ? <span className="font-mono"> · {paper.publicationYear}</span> : null}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </PanelBody>
    </Panel>
  );
}

function ReportStatePage({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center py-24 text-center">
      <div className="mb-5">{icon}</div>
      <h2 className="mb-3 font-display text-2xl font-semibold tracking-[-0.02em] text-foreground">{title}</h2>
      {children}
    </main>
  );
}

export function ReportViewerPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();
  const currentUser = useAuthStore((s) => s.user);
  const isAdmin = isAdminSystemRole(currentUser?.systemRole);
  const { data: report, isLoading, isError } = useReport(id || "");
  const bookmarkStatus = useBookmarkStatus("report", id);
  const createBookmark = useCreateBookmark();
  const deleteBookmark = useDeleteBookmark();
  const isBookmarked = bookmarkStatus.data?.bookmarked ?? false;
  const bookmarkBusy = createBookmark.isPending || deleteBookmark.isPending;

  const handleToggleBookmark = () => {
    if (!id) return;

    if (isBookmarked && bookmarkStatus.data?.bookmarkId) {
      deleteBookmark.mutate(
        { id: bookmarkStatus.data.bookmarkId, targetKind: "report", targetId: id },
        {
          onSuccess: () => toast.success("Report removed from bookmarks."),
          onError: (error: any) => {
            toast.error(error?.response?.data?.error?.message || "Failed to remove report bookmark.");
          },
        },
      );
      return;
    }

    createBookmark.mutate(
      { targetKind: "report", targetId: id },
      {
        onSuccess: () => toast.success("Report saved to bookmarks."),
        onError: (error: any) => {
          if (error?.response?.status === 409) {
            toast.info("Report is already in your bookmarks.");
            return;
          }
          toast.error(error?.response?.data?.error?.message || "Failed to save report bookmark.");
        },
      },
    );
  };

  if (isLoading || report?.status === "generating" || report?.status === "queued") {
    return (
      <ReportStatePage icon={<Loader2 className="size-10 animate-spin text-primary" />} title={t("AI is generating your report...")}>
        <p className="mx-auto max-w-md text-muted-foreground">
          {t("We are analyzing over 12,000 papers, extracting insights, and writing a comprehensive summary. This usually takes a few seconds.")}
        </p>
      </ReportStatePage>
    );
  }

  if (report?.status === "failed" || isError) {
    return (
      <ReportStatePage icon={<XCircle className="size-10 text-destructive" />} title={t("Report Generation Failed")}>
        <p className="mx-auto mb-6 max-w-md text-muted-foreground">
          {report?.errorMessage || t("An unexpected error occurred while generating this report.")}
        </p>
        <Button onClick={() => navigate("/reports")} variant="outline">
          {t("Back to Reports")}
        </Button>
      </ReportStatePage>
    );
  }

  const reportTitle = report?.topic || report?.query || t("AI Analytical Report");
  const markdownWithCitations = report?.markdown
    ? linkReportCitations(withoutSourceLocators(report.markdown), report.groundingPapers ?? [])
    : "";
  const toc = report?.markdown ? extractToc(report.markdown) : [];
  const gapsHref = `/research-gaps?source=report&topic=${encodeURIComponent(report?.topic || report?.query || "")}`;
  const headingComponent = (Tag: "h2" | "h3") => ({ children }: { children?: ReactNode }) => (
    <Tag id={headingSlug(nodeText(children))}>{children}</Tag>
  );

  return (
    <main className="pb-12">
      <nav aria-label={t("Breadcrumb")} className="mb-4 flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground print:hidden">
        <Link to="/reports" className="hover:text-foreground">{t("Reports")}</Link>
        <span aria-hidden="true">/</span>
        <span className="truncate text-foreground-2">{reportTitle}</span>
      </nav>

      <PageHeader
        title={reportTitle}
        eyebrow={
          <>
            <Badge variant="teal" className="gap-1"><CheckCircle2 className="size-3" /> {t("AI-Verified Report")}</Badge>
            <span>
              {t("Generated")}{" "}
              <span className="font-mono">{report?.completedAt ? new Date(report.completedAt).toLocaleDateString() : t("Recently")}</span>
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button
              onClick={handleToggleBookmark}
              disabled={!id || bookmarkBusy}
              variant={isBookmarked ? "default" : "outline"}
              className="h-9 gap-2"
            >
              {bookmarkBusy ? <Loader2 className="size-4 animate-spin" /> : <BookmarkIcon className={cn("size-4", isBookmarked && "fill-current")} />}
              {isBookmarked ? t("Saved") : t("Save")}
            </Button>
            <Button onClick={() => window.print()} variant="outline" className="h-9 gap-2">
              <Download className="size-4" /> {t("PDF")}
            </Button>
          </div>
        }
      />

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12 print:block">
        <article className="min-w-0 max-w-[72ch] font-sans print:max-w-none">
          {!!report?.evidenceSnapshot?.length && (
            <details className="mb-6 rounded-xl border border-border bg-card p-4">
              <summary className="cursor-pointer text-sm font-semibold">{t("Source evidence used for this report")}</summary>
              <p className="mt-2 text-xs text-muted-foreground">{t("These passages were saved when the report was generated and remain available after paper reindexing.")}</p>
              {report.evidenceSnapshot.map((source, position) => (
                <div key={source.id} className="mt-4 space-y-2 border-t border-border pt-3">
                  <Link className="text-sm font-medium underline" to={`/papers/${source.id}`}>[{position + 1}] {source.title}</Link>
                  <p className="text-xs text-muted-foreground">{source.knowledgeEvidence?.sourceKind === "abstract" || !source.knowledgeEvidence ? t("Abstract / metadata only") : t("PDF text")}</p>
                  {source.knowledgeEvidence?.warnings.map((warning) => <p key={warning} className="text-xs text-muted-foreground">{warning}</p>)}
                  {source.knowledgeEvidence?.passages.map((passage) => (
                    <blockquote key={passage.id} className="border-l-2 border-border-strong pl-3 text-sm">
                      <p className="break-all text-xs text-muted-foreground">{passage.pageNumber ? t("PDF page {{n}}", { n: passage.pageNumber }) : t("Abstract")} · {t("chunk")} {passage.id}</p>
                      <p className="mt-1 whitespace-pre-wrap">{passage.text}</p>
                    </blockquote>
                  ))}
                  {!source.knowledgeEvidence && <p className="text-sm">{source.abstractText ?? t("No abstract available")}</p>}
                </div>
              ))}
            </details>
          )}

          {report?.groundingChecks?.unsupportedPercents?.length ? (
            <p className="mb-4 rounded-lg bg-apricot-soft px-3 py-2 text-xs text-foreground-2">
              {t("Some percentages could not be matched to the evidence: {{list}}", { list: report.groundingChecks.unsupportedPercents.join(", ") })}
            </p>
          ) : null}

          {report?.markdown ? (
            <div className={READING_COLUMN}>
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  h2: headingComponent("h2"),
                  h3: headingComponent("h3"),
                  a: ({ href, title, children, ...props }) => {
                    if (isGroundingCitationLink(href, title)) {
                      return (
                        <Link
                          to={href!}
                          title={title}
                          className="mx-0.5 inline-flex -translate-y-px items-center rounded-md bg-teal-soft px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-teal no-underline transition-colors hover:bg-teal/20 hover:no-underline"
                        >
                          {children}
                        </Link>
                      );
                    }

                    return (
                      <a href={href} title={title} {...props}>
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {markdownWithCitations}
              </ReactMarkdown>
            </div>
          ) : (
            <div className={READING_COLUMN}>
              <h2 id="executive-summary">{t("Executive Summary")}</h2>
              <p className="whitespace-pre-wrap">{t("The integration of Large Language Models (LLMs) into educational frameworks has seen an exponential rise between 2020 and 2024. Early adoption focused heavily on automated grading and basic tutoring systems [1].")}</p>
            </div>
          )}

          <section aria-labelledby="research-gaps" className="mt-12 border-t border-border pt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 id="research-gaps" className="font-display text-[1.375rem] font-semibold tracking-[-0.02em] text-foreground">{t("Identified Research Gaps")}</h2>
              <Button onClick={() => navigate(gapsHref)} variant="ai" size="sm" className="print:hidden">
                {t("View in Research Gaps")}
              </Button>
            </div>

            {report?.researchGaps && report.researchGaps.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {report.researchGaps.map((gap, index) => (
                  <Panel as="article" key={index} className="flex h-full flex-col p-5">
                    <h3 className="mb-2 flex items-start gap-2 font-display text-base font-semibold leading-tight tracking-[-0.015em] text-foreground">
                      <Sparkles className="mt-0.5 size-4 shrink-0 text-teal" />
                      {gap.title}
                    </h3>
                    <p className="mb-3 flex-1 text-[13px] leading-relaxed text-foreground-2">{withoutSourceLocators(gap.description)}</p>
                    {gap.rationale && (
                      <p className="mt-auto border-t border-border pt-3 text-xs italic leading-relaxed text-muted-foreground">{withoutSourceLocators(gap.rationale)}</p>
                    )}
                  </Panel>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-surface-2 p-6 text-center">
                <p className="m-0 text-sm text-muted-foreground">{t("No research gaps were explicitly identified in this analysis.")}</p>
              </div>
            )}
          </section>
        </article>

        <div className="space-y-4 lg:sticky lg:top-[calc(var(--app-header-height)+16px)] print:hidden">
          <ReportToc entries={toc} />
          <ReportSources papers={report?.groundingPapers ?? []} />

          <Panel as="aside" className="p-5">
            <h3 className="mb-1.5 flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
              <Compass className="size-4 text-muted-foreground" /> {t("Explore Further")}
            </h3>
            <p className="mb-4 text-[13px] leading-relaxed text-muted-foreground">
              {t("Found something interesting? Dive deeper into the research gaps or explore related topics.")}
            </p>
            <Button onClick={() => navigate(gapsHref)} variant="ai" className="w-full">
              {t("View Research Gaps")}
            </Button>
          </Panel>

          {/* AI quality evaluation: advisory; owner-only on the backend */}
          {!isAdmin && <AiEvaluation targetKind="report" targetId={id || ""} />}

          {!isAdmin && <ReportRatingWidget reportId={id || ""} />}
        </div>
      </div>
    </main>
  );
}

function ReportRatingWidget({ reportId }: { reportId: string }) {
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<{ averageRating: number; totalRatings: number }>({ averageRating: 0, totalRatings: 0 });
  const [allRatings, setAllRatings] = useState<any[]>([]);
  const currentUser = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const fetchRating = async () => {
    try {
      const res = await api.get(`/quality/report/${reportId}`);
      if (res.data.success && res.data.data) {
        const { ratingSummary, allRatings } = res.data.data;
        if (ratingSummary) {
          setSummary({
            averageRating: ratingSummary.avg,
            totalRatings: ratingSummary.count,
          });
        }
        if (allRatings) {
          setAllRatings(allRatings);
        }
      }
    } catch (err) {
      console.error("Failed to fetch rating:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchRatingRef = useLatest(fetchRating);
  useEffect(() => {
    void fetchRatingRef.current();
  }, [reportId, fetchRatingRef]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating === 0) {
      toast.error("Please select a rating");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post("/quality/rate", {
        targetKind: "report",
        targetId: reportId,
        stars: rating,
        comment: comment.trim() || undefined,
      });
      if (res.data.success) {
        toast.success("Feedback submitted! +5 contribution points earned.");
        setRating(0);
        setComment("");

        // Instant points/credits update on UI!
        try {
          const resMe = await api.get("/auth/me");
          if (resMe.data.success) {
            useAuthStore.setState({ user: resMe.data.data.user });
            queryClient.setQueryData(["current-user"], resMe.data.data);
          }
        } catch {
          queryClient.invalidateQueries({ queryKey: ["current-user"] });
        }

        fetchRating();
      }
    } catch (err: any) {
      console.error("Failed to save rating:", err);
      toast.error(err.response?.data?.error?.message || "Failed to submit rating");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteReview = async (ratingId: string) => {
    if (!(await confirmAction({ kind: "delete", description: "Are you sure you want to delete your review?" }))) return;
    try {
      const res = await api.delete(`/quality/rate/${ratingId}`);
      if (res.data.success) {
        toast.success("Review deleted successfully.");

        // Instant points/credits update on UI!
        try {
          const resMe = await api.get("/auth/me");
          if (resMe.data.success) {
            useAuthStore.setState({ user: resMe.data.data.user });
            queryClient.setQueryData(["current-user"], resMe.data.data);
          }
        } catch {
          queryClient.invalidateQueries({ queryKey: ["current-user"] });
        }

        fetchRating();
      }
    } catch (err: any) {
      console.error("Failed to delete review:", err);
      toast.error(err.response?.data?.error?.message || "Failed to delete review");
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_32/0.04)] flex items-center justify-center py-8">
        <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgb(15_23_32/0.04)] space-y-4">
      <div>
        <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
          <Star className="w-4 h-4 text-apricot fill-apricot" />
          Rate this Analytical Report
        </h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
          Reviewing this report helps refine model synthesis and awards you +5 contribution points.
        </p>
      </div>

      {summary.totalRatings > 0 && (
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 bg-slate-50 dark:bg-zinc-900/30 p-2 rounded-lg">
          <span className="text-apricot flex items-center gap-0.5 font-bold">
            <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> {summary.averageRating.toFixed(1)}
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span>{summary.totalRatings} user {summary.totalRatings === 1 ? "rating" : "ratings"}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="flex items-center gap-1.5 py-1">
          {[1, 2, 3, 4, 5].map((star) => {
            const active = hoverRating ? star <= hoverRating : star <= rating;
            return (
              <button
                key={star}
                type="button"
                className="transition-transform active:scale-90"
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => setRating(star)}
                aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                aria-pressed={star <= rating}
              >
                <Star
                  className={`w-7 h-7 cursor-pointer transition-colors ${
                    active
                      ? "text-apricot fill-apricot"
                      : "text-slate-300 dark:text-slate-700"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Add comments or notes about accuracy, completeness... (Optional)"
            className="w-full text-xs bg-slate-50 dark:bg-zinc-900/50 border border-slate-200 dark:border-zinc-800 rounded-xl p-3 h-20 focus:outline-none focus:ring-1 focus:ring-ring resize-none dark:text-white"
            maxLength={1000}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            disabled={submitting}
            className="w-full bg-apricot hover:bg-apricot/90 text-foreground rounded-md h-10 font-bold text-xs gap-1.5"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Submit Feedback (+5 pts)
          </Button>
        </div>
      </form>

      {allRatings.length > 0 && (
        <div className="border-t border-slate-100 dark:border-zinc-800 pt-4 mt-4 space-y-3">
          <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            All Reviews
          </h4>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-[220px] overflow-y-auto pr-1 space-y-2.5">
            {allRatings.map((rating: any, index: number) => {
              const userInit = getUserInitials(rating.user?.fullName);
              const userName = rating.user?.fullName || "Anonymous";
              const isMyReview = rating.user?.id === currentUser?.id;
              return (
                <div key={rating.id || index} className="pt-2.5 first:pt-0">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5">
                      <div className="w-5.5 h-5.5 overflow-hidden rounded-full bg-blue-50 dark:bg-blue-900/30 border border-blue-100 dark:border-blue-800/40 flex items-center justify-center text-[9px] font-bold text-blue-700 dark:text-blue-400">
                        <AvatarImage src={rating.user?.avatarUrl} fallback={userInit} />
                      </div>
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate max-w-[100px]" title={userName}>
                        {userName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-2.5 h-2.5 ${
                              star <= rating.stars ? "text-apricot fill-apricot" : "text-slate-200 dark:text-slate-800"
                            }`}
                          />
                        ))}
                      </div>
                      {isMyReview && (
                        <button
                          type="button"
                          onClick={() => handleDeleteReview(rating.id)}
                          className="text-destructive hover:text-destructive transition-colors p-0.5"
                          title="Delete review"
                          aria-label="Delete review"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  {rating.comment && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 italic bg-slate-50/50 dark:bg-zinc-950/20 p-2 rounded border border-slate-100 dark:border-zinc-800/50 break-words leading-relaxed">
                      "{rating.comment}"
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
