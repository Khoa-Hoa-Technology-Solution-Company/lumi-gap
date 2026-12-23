import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Conference } from "@trend/shared-types";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatConferenceDate, useConferences } from "@/features/conferences";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { safeHttpUrl } from "../utils/safe-url";
import { WorkspaceError, WorkspaceLoading } from "./workspace-common";

function ConferenceDeadline({ conference }: { conference: Conference }) {
  const { language, t } = useI18n();
  const date = formatConferenceDate(conference.submissionDeadline, language);
  return <span className="text-xs tabular-nums text-muted-foreground">
    {t(conference.datesConfirmed ? "Full paper deadline {{date}}" : "Estimated paper deadline {{date}}", { date: date ?? "" })}
  </span>;
}

function ConferencePicker({ selected, busy, onSelect }: {
  selected: Conference | null;
  busy: boolean;
  onSelect: (conferenceId: string | null) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const query = useDebouncedValue(search.trim(), 250);
  const list = useConferences({ q: query || undefined, page, pageSize: 8, sort: "deadline" });
  const totalPages = list.data?.meta.totalPages ?? 1;

  return <>
    <Input
      aria-label={t("Search conferences")}
      placeholder={t("Name, acronym or topic")}
      value={search}
      onChange={event => { setSearch(event.target.value); setPage(1); }}
    />
    {list.isError ? <WorkspaceError error={list.error} retry={() => void list.refetch()} />
      : list.isLoading ? <WorkspaceLoading />
      : !list.data?.items.length ? <p className="py-3 text-sm text-muted-foreground">{t("No conference matches these filters.")}</p>
      : <ul className="divide-y divide-border border-y border-border">
          {list.data.items.map(conference => <li key={conference.id}>
            <button
              type="button"
              className="flex w-full flex-col items-start gap-1 px-2 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
              disabled={busy || list.isPlaceholderData || selected?.id === conference.id}
              onClick={() => onSelect(conference.id)}
            >
              <span className="break-words text-sm font-medium">
                {conference.acronym} {conference.edition} · {conference.name}
              </span>
              <ConferenceDeadline conference={conference} />
            </button>
          </li>)}
        </ul>}
    {totalPages > 1 && <div className="flex items-center justify-between gap-2">
      <Button type="button" size="sm" variant="outline" disabled={busy || list.isFetching || page <= 1} onClick={() => setPage(page - 1)}>{t("Previous")}</Button>
      <span className="text-xs text-muted-foreground">{t("Page {{page}} of {{total}}", { page, total: totalPages })}</span>
      <Button type="button" size="sm" variant="outline" disabled={busy || list.isFetching || page >= totalPages} onClick={() => setPage(page + 1)}>{t("Next")}</Button>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Link className="text-sm text-primary hover:underline" to="/conferences" target="_blank" rel="noopener noreferrer">{t("Browse conference catalogue")}</Link>
      {selected && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onSelect(null)}>{t("Clear conference choice")}</Button>}
    </div>
  </>;
}

export function PublicationTarget({ projectId, conference, canManage, onChanged }: {
  projectId: string;
  conference: Conference | null;
  canManage: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: (conferenceId: string | null) => researchOutcomesApi.setPublicationTarget(projectId, conferenceId),
    onSuccess: async () => { await onChanged(); setOpen(false); },
  });
  const cfp = safeHttpUrl(conference?.cfpUrl);
  const website = safeHttpUrl(conference?.websiteUrl);
  const source = cfp ?? website;
  const title = t(conference ? "Change conference" : "Choose conference");

  return <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-border pb-4">
    <div className="min-w-0 space-y-1">
      <h3 className="text-sm font-semibold">{t("Planned conference")}</h3>
      {conference ? <>
        <p className="break-words text-sm">{conference.acronym} {conference.edition} · {conference.name}</p>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <ConferenceDeadline conference={conference} />
          {source && <a href={source} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            {t(cfp ? "Call for papers" : "Official website")} <ExternalLink className="size-3" aria-hidden="true" />
          </a>}
        </div>
      </> : <p className="text-sm text-muted-foreground">{t("No conference selected")}</p>}
    </div>
    {canManage && <Dialog open={open} onOpenChange={next => { if (!save.isPending) { save.reset(); setOpen(next); } }}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{title}</Button></DialogTrigger>
      <DialogContent closeLabel={t("Close")} className="rounded-lg" data-no-i18n>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{t("Choose a conference to share with your project team.")}</DialogDescription>
        </DialogHeader>
        {open && <ConferencePicker selected={conference} busy={save.isPending} onSelect={id => save.mutate(id)} />}
        {save.isPending && <p className="text-sm text-muted-foreground" role="status">{t("Saving...")}</p>}
        {save.isError && <WorkspaceError error={save.error} />}
      </DialogContent>
    </Dialog>}
  </div>;
}
