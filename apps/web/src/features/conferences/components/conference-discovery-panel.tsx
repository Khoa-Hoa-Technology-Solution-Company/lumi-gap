import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Radar } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiErr, formatDateTime } from "@/features/catalog/components/catalog-ui";
import { useI18n } from "@/i18n";
import { useConferenceDiscoveryStatus, useRunConferenceDiscovery } from "../hooks/use-conferences-admin";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-foreground/[0.04] px-3 py-2">
      <p className="text-lg font-extrabold tabular-nums leading-tight">{value}</p>
      <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
    </div>
  );
}

/** Automatic discovery: where conferences come from, when the last run happened, and a button to run it now. */
export function ConferenceDiscoveryPanel() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const status = useConferenceDiscoveryStatus();
  const run = useRunConferenceDiscovery();
  const wasQueued = useRef(false);
  const data = status.data;

  // When a queued run finishes, refresh the table and the public pages.
  useEffect(() => {
    if (wasQueued.current && data && !data.queued) {
      void queryClient.invalidateQueries({ queryKey: ["conferences"] });
      if (data.lastRun?.error) toast.error(t("Automatic discovery failed: {{error}}", { error: data.lastRun.error }));
      else if (data.lastRun) toast.success(t("Discovery finished: {{created}} new, {{updated}} updated.", { created: data.lastRun.created, updated: data.lastRun.updated + data.lastRun.replacedStarter }));
    }
    wasQueued.current = Boolean(data?.queued);
  }, [data, queryClient, t]);

  async function runNow() {
    try {
      const result = await run.mutateAsync();
      if (result.queued) toast.success(t("Discovery queued. Results appear here when the sync worker finishes."));
      else toast.info(t("A discovery run is already waiting or running."));
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  const last = data?.lastRun ?? null;

  return (
    <section className="rounded-xl border bg-[hsl(var(--content-bg))] p-5 shadow-glass" aria-label={t("Automatic conference discovery")}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <h2 className="flex items-center gap-2 text-base font-extrabold"><Radar className="h-4 w-4 text-primary" />{t("Automatic conference discovery")}</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {t("The sync worker reads the open ccf-deadlines dataset every day and adds or refreshes calls for papers: deadlines, location, CORE and CCF rank. Conferences you add or edit here are never overwritten.")}
          </p>
          {data ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <a href={data.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                {data.sourceName}<ExternalLink className="h-3 w-3" />
              </a>
              <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{t("Schedule (cron): {{cron}}", { cron: data.schedule })}</span>
              <span>{t("{{count}} conferences synced", { count: data.syncedCount })}</span>
            </p>
          ) : null}
        </div>
        <Button onClick={runNow} loading={run.isPending || Boolean(data?.queued)} loadingText={data?.queued ? t("Running...") : t("Queuing...")} className="shrink-0">
          <Radar className="h-4 w-4" />{t("Find conferences now")}
        </Button>
      </div>

      <div className="mt-4 border-t pt-4">
        {status.isLoading ? (
          <Skeleton className="h-16 w-full rounded-lg" />
        ) : !last ? (
          <p className="text-sm text-muted-foreground">{t("No discovery run yet. Run it now, or wait for the daily schedule.")}</p>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              {last.error ? <AlertTriangle className="h-4 w-4 text-destructive" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              {last.error ? t("Last run failed: {{error}}", { error: last.error }) : t("Last run: {{time}}", { time: formatDateTime(last.finishedAt) })}
            </p>
            {!last.error ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Stat label={t("New conferences")} value={last.created} />
                <Stat label={t("Refreshed")} value={last.updated} />
                <Stat label={t("Estimates replaced")} value={last.replacedStarter} />
                <Stat label={t("Kept (admin-edited)")} value={last.skippedAdminEdited} />
                <Stat label={t("Deadline not announced")} value={last.skippedNoDeadline} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
