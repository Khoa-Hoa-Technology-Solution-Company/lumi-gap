import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import { CheckCircle2, ExternalLink, EyeOff, History, RotateCcw, ShieldAlert, ShieldCheck, UserX, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useForumModerationActions, useForumReports, type ForumReportView } from "@/features/forum";
import { forumApi } from "../api/forum.api";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { forumPostHref } from "../utils/forum-helpers";

export function ForumModerationQueue({ communityId }: { communityId?: string }) {
  const { t } = useI18n(); const [view, setView] = useState<"reports" | "history">("reports");
  const reportsQuery = useForumReports(communityId, "all", view === "reports"); const history = useForumModerationActions(communityId, view === "history");
  const reports = { ...reportsQuery, data: reportsQuery.data?.filter((report) => ["open", "claimed", "under_review"].includes(report.status) && !report.requiresAdminReview && report.reason !== "COPYRIGHT_CONCERN") };
  const client = useQueryClient();
  const decision = useMutation({ mutationFn: async ({ report, action, durationDays }: { report: ForumReportView; action: "DISMISS_REPORT" | "HIDE_CONTENT" | "RESTORE_CONTENT" | "KEEP_HIDDEN" | "ESCALATE_REPORT" | "RESTRICT_USER"; durationDays?: 1 | 7 | 30 }) => {
    const claim = await forumApi.claimReport(report.id, report.version);
    await forumApi.reportAction(report.id, action, { expectedVersion: claim.version, reason: notes[report.id]?.trim() || report.reason, ...(durationDays ? { durationDays } : {}) });
  }, onSettled: async () => { await Promise.all([client.invalidateQueries({ queryKey: ["forum"] }), client.invalidateQueries({ queryKey: ["communities"] }), client.invalidateQueries({ queryKey: ["community"] })]); } });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [restrictTarget, setRestrictTarget] = useState<ForumReportView>();
  const [days, setDays] = useState<1 | 7 | 30>(7);

  /** The API says why an action was refused (own content, peer moderator, expired claim); show that, not a generic line. */
  const failure = (error: unknown, fallback: string) => (isAxiosError(error) ? error.response?.data?.error?.message : undefined) ?? t(fallback);

  async function decide(report: ForumReportView, action: "DISMISS_REPORT" | "HIDE_CONTENT" | "RESTORE_CONTENT" | "KEEP_HIDDEN" | "ESCALATE_REPORT", success: string) {
    const fallback = action === "DISMISS_REPORT" || action === "ESCALATE_REPORT" ? "Could not update this report." : "Could not complete the moderation action.";
    try { await decision.mutateAsync({ report, action }); toast.success(t(success)); }
    catch (error) { toast.error(failure(error, fallback)); }
  }

  /** A moderator restricts the author in this community only, for a fixed number of days (the API requires the duration). */
  async function restrictAuthor(report: ForumReportView) {
    try { await decision.mutateAsync({ report, action: "RESTRICT_USER", durationDays: days }); toast.success(t("Author restricted and report resolved")); setRestrictTarget(undefined); }
    catch (error) { toast.error(failure(error, "Could not complete the moderation action.")); }
  }

  return <section><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-blue-700" /><h2 className="text-lg font-semibold">{t("Forum moderation")}</h2></div><p className="mt-1 text-sm text-muted-foreground">{t("Review policy and community-rule reports. Academic disagreement alone is not a moderation issue.")}</p></div><div className="inline-flex rounded-lg bg-muted p-1"><button type="button" onClick={() => setView("reports")} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", view === "reports" ? "bg-background shadow-sm" : "text-muted-foreground")}>{t("Open reports")}</button><button type="button" onClick={() => setView("history")} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", view === "history" ? "bg-background shadow-sm" : "text-muted-foreground")}>{t("Audit history")}</button></div></div>
    {view === "reports" ? reports.isLoading ? <Loading /> : reports.error ? <ErrorState text={t("Could not load moderation reports.")} /> : reports.data?.length ? <div className="mt-5 space-y-4">{reports.data.map((report) => <article key={report.id} className="rounded-xl border bg-[hsl(var(--content-bg))] p-5 shadow-glass"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{t(report.reason)}</Badge><Badge variant="secondary">{t(report.targetType === "post" ? "Thread" : "Response")}</Badge>{report.community ? <span className="text-xs text-muted-foreground">{report.community.name}</span> : null}</div><h3 className="mt-3 font-semibold">{report.target.title || t("Reported response")}</h3><p className="mt-1 line-clamp-3 text-sm leading-6 text-muted-foreground">{report.target.excerpt || t("No preview is available.")}</p></div><Button asChild size="sm" variant="outline"><Link to={forumPostHref({ id: report.postId }) + (report.targetType === "comment" ? "#comment-" + encodeURIComponent(report.targetId) : "")}><ExternalLink className="h-3.5 w-3.5" />{t("Open discussion")}</Link></Button></div>
          <dl className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2"><div><dt className="font-medium text-foreground">{t("Reported by")}</dt><dd>{report.reporter.fullName}</dd></div><div><dt className="font-medium text-foreground">{t("Submitted")}</dt><dd>{new Date(report.createdAt).toLocaleString()}</dd></div></dl>{report.description ? <div className="mt-4 rounded-lg bg-muted/40 p-3 text-sm leading-6"><span className="font-medium">{t("Reporter context")}:</span> {report.description}</div> : null}
          <label className="mt-4 block space-y-2"><span className="text-xs font-medium">{t("Moderator note")}</span><textarea rows={2} maxLength={2000} value={notes[report.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))} className="w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder={t("Explain the decision for the audit history")} /></label>
          <div className="mt-4 flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={decision.isPending} onClick={() => decide(report, "ESCALATE_REPORT", "Report forwarded for Admin review")}><ShieldAlert className="h-4 w-4" />{t("Escalate to Admin")}</Button><Button size="sm" variant="outline" className="min-h-11 text-destructive sm:min-h-8" disabled={decision.isPending} onClick={() => setRestrictTarget(report)}><UserX className="h-4 w-4" />{t("Restrict author")}</Button>
            {/* Hidden content (usually hidden automatically after reports) is either restored or kept hidden; dismissing would leave it hidden with the report marked wrong. */}
            {report.target.status === "hidden" ? <>
              <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={decision.isPending} onClick={() => decide(report, "RESTORE_CONTENT", "Content restored and report resolved")}><RotateCcw className="h-4 w-4" />{t("Restore and resolve")}</Button>
              <Button size="sm" className="min-h-11 sm:min-h-8" disabled={decision.isPending} onClick={() => decide(report, "KEEP_HIDDEN", "Content kept hidden and report resolved")}><ShieldCheck className="h-4 w-4" />{t("Keep hidden and resolve")}</Button>
            </> : <>
              <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-8" disabled={decision.isPending} onClick={() => decide(report, "DISMISS_REPORT", "Report dismissed")}><XCircle className="h-4 w-4" />{t("Dismiss report")}</Button>
              <Button size="sm" className="min-h-11 sm:min-h-8" disabled={decision.isPending} onClick={() => decide(report, "HIDE_CONTENT", "Content hidden and report resolved")}><EyeOff className="h-4 w-4" />{t("Hide and resolve")}</Button>
            </>}</div>
          {report.target.status === "hidden" ? <p className="mt-2 text-right text-xs text-muted-foreground">{t("This content is hidden. Restore it if the report was wrong, or keep it hidden.")}</p> : null}
        </article>)}</div> : <Empty icon={CheckCircle2} title={t("Moderation queue is clear")} detail={t("There are no open reports in this scope.")} />
      : history.isLoading ? <Loading /> : history.error ? <ErrorState text={t("Could not load moderation history.")} /> : history.data?.length ? <div className="mt-5 divide-y overflow-hidden rounded-xl border bg-[hsl(var(--content-bg))] shadow-glass">{history.data.map((action) => <div key={action.id} className="p-4"><div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{actionLabel(t, action.action)}</Badge>{action.community ? <span className="text-xs text-muted-foreground">{action.community.name}</span> : null}<time className="ml-auto text-xs text-muted-foreground">{new Date(action.createdAt).toLocaleString()}</time></div><p className="mt-2 text-sm"><span className="font-medium">{action.actor.system ? t("System") : action.actor.fullName}</span>{action.reason ? ` · ${action.reason}` : ""}</p></div>)}</div> : <Empty icon={History} title={t("No moderation actions yet")} detail={t("Completed actions will appear here for auditability.")} />}
    <Dialog open={Boolean(restrictTarget)} onOpenChange={(open) => { if (!open) setRestrictTarget(undefined); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("Restrict the author?")}</DialogTitle><DialogDescription>{t("The author cannot post or reply in this community for the chosen time. The report is resolved.")}</DialogDescription></DialogHeader>
        <label className="space-y-2 text-sm"><span className="font-medium">{t("Duration")}</span>
          <select value={days} onChange={(event) => setDays(Number(event.target.value) as 1 | 7 | 30)} className="h-11 w-full rounded-md border bg-background px-3 text-sm">
            {([1, 7, 30] as const).map((value) => <option key={value} value={value}>{t(`${value} ${value === 1 ? "day" : "days"}`)}</option>)}
          </select></label>
        <DialogFooter>
          <Button variant="ghost" className="min-h-11" onClick={() => setRestrictTarget(undefined)}>{t("Cancel")}</Button>
          <Button variant="destructive" className="min-h-11" disabled={decision.isPending} onClick={() => restrictTarget && void restrictAuthor(restrictTarget)}>{t(decision.isPending ? "Working…" : "Restrict author")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}

/** Raw enum values never reach the screen; system actions get their own wording. */
function actionLabel(t: (key: string) => string, action: string) { return action === "AUTO_HIDDEN" ? t("Hidden automatically") : t(action); }

function Loading() { return <div className="mt-5 space-y-3">{[0, 1, 2].map((item) => <div key={item} className="h-36 animate-pulse rounded-xl bg-muted" />)}</div>; }
function ErrorState({ text }: { text: string }) { return <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{text}</p>; }
function Empty({ icon: Icon, title, detail }: { icon: typeof CheckCircle2; title: string; detail: string }) { return <div className="mt-5 rounded-xl border border-dashed px-6 py-12 text-center"><Icon className="mx-auto h-7 w-7 text-emerald-600" /><h3 className="mt-3 font-semibold">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{detail}</p></div>; }
