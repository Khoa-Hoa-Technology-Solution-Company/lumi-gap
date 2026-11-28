import { useDeferredValue, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Conference, ConferenceSource, ConferenceStatus } from "@trend/shared-types";
import { Archive, BadgeCheck, CalendarSearch, Download, ExternalLink, Pencil, Plus, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  apiErr,
  ErrorState,
  formatDate,
  PaginationBar,
  SELECT_CLASS,
  TableMessageRow,
  TableSkeletonRows,
} from "@/features/catalog/components/catalog-ui";
import { ConferenceAdminForm } from "@/features/conferences/components/conference-admin-form";
import { ConferenceDiscoveryPanel } from "@/features/conferences/components/conference-discovery-panel";
import { CcfBadge, DeadlinePill, RankBadge } from "@/features/conferences/components/conference-card";
import {
  useAdminConferences,
  useArchiveConference,
  useImportStarterConferences,
  useUpdateConference,
} from "@/features/conferences/hooks/use-conferences-admin";
import { useI18n } from "@/i18n";
import { confirmAction } from "@/services/confirmation";
import { cn } from "@/utils/cn";

const STATUS_TONE: Record<ConferenceStatus, string> = {
  DRAFT: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  PUBLISHED: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  ARCHIVED: "bg-muted text-muted-foreground",
};
const STATUS_LABELS: Record<ConferenceStatus, string> = { DRAFT: "Draft", PUBLISHED: "Published", ARCHIVED: "Archived" };
const SOURCE_LABELS: Record<ConferenceSource, string> = { CCFDDL: "Auto (ccf-deadlines)", STARTER: "Sample (estimated)", MANUAL: "Added by admin" };
const SOURCE_TONE: Record<ConferenceSource, string> = {
  CCFDDL: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  STARTER: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  MANUAL: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
};

export function AdminConferencesPage() {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const [status, setStatus] = useState<ConferenceStatus | "">("");
  const [unverifiedOnly, setUnverifiedOnly] = useState(false);
  const [source, setSource] = useState<ConferenceSource | "">("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Conference | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => setPage(1), [q, status, source, unverifiedOnly]);

  const conferences = useAdminConferences({ q: q || undefined, status: status || undefined, source: source || undefined, unverifiedOnly, page, pageSize: 20 });
  const importStarter = useImportStarterConferences();
  const update = useUpdateConference();
  const archive = useArchiveConference();
  const rows = conferences.data?.items;
  const filtered = Boolean(q) || Boolean(status) || Boolean(source) || unverifiedOnly;

  const openForm = (conference: Conference | null) => {
    setEditing(conference);
    setFormOpen(true);
  };

  async function runImport() {
    try {
      const result = await importStarter.mutateAsync();
      toast.success(t("Starter catalogue imported: {{created}} added, {{skipped}} already present.", result));
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  async function markVerified(conference: Conference) {
    try {
      await update.mutateAsync({ id: conference.id, body: { datesConfirmed: true, markVerified: true } });
      toast.success(t("{{name}} marked as verified.", { name: conference.acronym }));
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  async function toggleArchive(conference: Conference) {
    try {
      if (conference.status === "ARCHIVED") {
        await update.mutateAsync({ id: conference.id, body: { status: "PUBLISHED" } });
        toast.success(t("{{name}} published again.", { name: conference.acronym }));
        return;
      }
      if (!(await confirmAction({ kind: "delete", description: t("Archive {{name}}? It disappears from the public list but can be restored.", { name: conference.acronym }) }))) return;
      await archive.mutateAsync(conference.id);
      toast.success(t("{{name}} archived.", { name: conference.acronym }));
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  return (
    <main className="space-y-6">
      <PageHeader
        title="Conferences"
        description="Curate the calls for papers shown on the Conference Submissions page: deadlines, CORE rank, Scopus indexing, accepted topics and paper types."
        actions={(
          <>
            <Button variant="outline" asChild>
              <Link to="/conferences"><ExternalLink className="h-4 w-4" />{t("View public page")}</Link>
            </Button>
            <Button variant="outline" onClick={runImport} loading={importStarter.isPending} loadingText={t("Importing...")}>
              <Download className="h-4 w-4" />{t("Import starter catalogue")}
            </Button>
            <Button onClick={() => openForm(null)}>
              <Plus className="h-4 w-4" />{t("New conference")}
            </Button>
          </>
        )}
      />

      <ConferenceDiscoveryPanel />

      <section className="rounded-xl border bg-[hsl(var(--content-bg))] shadow-glass">
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1 lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t("Search conferences")}
              placeholder={t("Search by name, acronym or topic")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </div>
          <select aria-label={t("Filter by status")} className={SELECT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as ConferenceStatus | "")}>
            <option value="">{t("All statuses")}</option>
            <option value="PUBLISHED">{t("Published")}</option>
            <option value="DRAFT">{t("Draft")}</option>
            <option value="ARCHIVED">{t("Archived")}</option>
          </select>
          <select aria-label={t("Filter by source")} className={SELECT_CLASS} value={source} onChange={(event) => setSource(event.target.value as ConferenceSource | "")}>
            <option value="">{t("All sources")}</option>
            <option value="CCFDDL">{t("Auto (ccf-deadlines)")}</option>
            <option value="MANUAL">{t("Added by admin")}</option>
            <option value="STARTER">{t("Sample (estimated)")}</option>
          </select>
          <label className="flex items-center gap-2 text-sm font-medium">
            <Switch checked={unverifiedOnly} onCheckedChange={setUnverifiedOnly} />
            {t("Only unverified dates")}
          </label>
        </div>

        {conferences.isError ? (
          <ErrorState onRetry={() => conferences.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Conference name")}</TableHead>
                  <TableHead>{t("Paper deadline")}</TableHead>
                  <TableHead>{t("Ranking")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead>{t("Source")}</TableHead>
                  <TableHead>{t("Dates")}</TableHead>
                  <TableHead className="text-right">{t("Actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conferences.isLoading ? (
                  <TableSkeletonRows columns={7} />
                ) : rows?.length ? (
                  rows.map((conference) => (
                    <TableRow key={conference.id}>
                      <TableCell className="max-w-[320px]">
                        <button type="button" className="text-left font-semibold hover:underline" onClick={() => openForm(conference)}>
                          {conference.acronym}{conference.edition ? ` ${conference.edition}` : ""}
                        </button>
                        <p className="truncate text-xs text-muted-foreground" title={conference.name}>{conference.name}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-sm">{formatDate(conference.submissionDeadline)}</span>
                          <DeadlinePill conference={conference} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RankBadge conference={conference} />
                          {conference.ccfRank ? <CcfBadge rank={conference.ccfRank} /> : null}
                          {conference.scopusIndexed ? <span className="rounded-md border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">Scopus</span> : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", STATUS_TONE[conference.status])}>{t(STATUS_LABELS[conference.status])}</span>
                      </TableCell>
                      <TableCell>
                        <span className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", SOURCE_TONE[conference.source])}>{t(SOURCE_LABELS[conference.source])}</span>
                        {conference.adminEditedAt && conference.source !== "MANUAL" ? <p className="mt-1 text-[11px] text-muted-foreground">{t("Edited, sync skips it")}</p> : null}
                      </TableCell>
                      <TableCell>
                        {conference.datesConfirmed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><BadgeCheck className="h-3.5 w-3.5" />{t("Verified")}</span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">{t("Estimated")}</span>
                        )}
                        {conference.lastVerifiedAt ? <p className="text-[11px] text-muted-foreground">{formatDate(conference.lastVerifiedAt)}</p> : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" aria-label={t("Edit")} title={t("Edit")} onClick={() => openForm(conference)}><Pencil className="h-4 w-4" /></Button>
                          {!conference.datesConfirmed ? (
                            <Button variant="ghost" size="icon" aria-label={t("Mark verified")} title={t("Mark verified")} onClick={() => markVerified(conference)} disabled={update.isPending}>
                              <BadgeCheck className="h-4 w-4" />
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={conference.status === "ARCHIVED" ? t("Restore") : t("Archive")}
                            title={conference.status === "ARCHIVED" ? t("Restore") : t("Archive")}
                            onClick={() => toggleArchive(conference)}
                            disabled={archive.isPending || update.isPending}
                          >
                            {conference.status === "ARCHIVED" ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : filtered ? (
                  <TableMessageRow columns={7}>{t("No conference matches these filters.")}</TableMessageRow>
                ) : (
                  <TableMessageRow columns={7}>
                    <div className="flex flex-col items-center gap-3">
                      <CalendarSearch className="h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
                      <p>{t("No conferences yet. Import the starter catalogue or add the first one.")}</p>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={runImport} loading={importStarter.isPending}>
                          <Download className="h-4 w-4" />{t("Import starter catalogue")}
                        </Button>
                        <Button size="sm" onClick={() => openForm(null)}><Plus className="h-4 w-4" />{t("New conference")}</Button>
                      </div>
                    </div>
                  </TableMessageRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}

        <PaginationBar
          meta={conferences.data ? { page, pageSize: 20, total: conferences.data.meta.total ?? 0, totalPages: conferences.data.meta.totalPages ?? 1 } : undefined}
          page={page}
          onPage={setPage}
          isFetching={conferences.isFetching}
          noun="conferences"
        />
      </section>

      <ConferenceAdminForm open={formOpen} conference={editing} onOpenChange={setFormOpen} />
    </main>
  );
}
