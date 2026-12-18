import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { CorpusPaperEvidence } from "@trend/shared-types";
import { BookOpenCheck, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import {
  useAddCorpusPaper,
  useLiteratureCorpus,
  useLiteratureEvidenceMap,
  useRemoveCorpusPaper,
} from "@/features/literature/hooks/use-literature";
import { useI18n } from "@/i18n";
import { api } from "@/services/api-client";
import { CandidateGapDialog } from "./candidate-gap-dialog";
import { useGaps } from "../hooks/use-gaps";

/** Shape returned by GET /papers: the PostgreSQL id is `id` (there is no `_id`). */
type SearchPaper = { id: string; title: string; publicationYear?: number; journalName?: string };
type WorkspaceTab = "papers" | "add" | "map" | "gaps";

function usePaperSearch(query: string) {
  return useQuery({
    queryKey: ["literature", "paper-search", query],
    queryFn: async () => {
      const response = await api.get<{ data: SearchPaper[] }>("/papers", { params: { q: query, pageSize: 8 } });
      return response.data.data;
    },
    enabled: query.trim().length >= 3,
  });
}

function EvidenceMap({ corpusId }: { corpusId: string }) {
  const { t } = useI18n();
  const { data, isLoading } = useLiteratureEvidenceMap(corpusId);
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (!data || data.includedPaperCount === 0) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl bg-teal-soft p-5 text-sm text-foreground-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden="true" />
        {t("Add included papers with structured evidence to populate the evidence map.")}
      </div>
    );
  }
  const dimensions = Object.entries(data.dimensions) as Array<[string, Array<{ value: string; count: number }>]>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {dimensions.map(([name, buckets]) => (
        <Panel key={name} className="p-4">
          <h3 className="text-sm font-semibold capitalize text-foreground">{name}</h3>
          <div className="mt-3 space-y-2">
            {buckets.length ? (
              buckets.slice(0, 8).map((item) => (
                <div key={item.value} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-muted-foreground">{item.value}</span>
                  <Badge variant="teal" className="font-mono">{item.count}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">{t("Not recorded")}</p>
            )}
          </div>
        </Panel>
      ))}
    </div>
  );
}

/** Detail of one literature corpus: scope header, metric tiles and the papers / add paper / evidence map tabs. */

/** Team assessment shown for each candidate; external expert validation is optional and not a candidate status. */
const TEAM_ASSESSMENT_LABELS = { PROPOSED: "Proposed candidate", IN_REVIEW: "Under team review", NEEDS_MORE_EVIDENCE: "Needs more evidence", TEAM_SUPPORTED: "Team supported", REJECTED: "Rejected by team" } as const;
export function CorpusWorkspace({ corpusId }: { corpusId: string }) {
  const { t } = useI18n();
  const { data, isLoading, isError } = useLiteratureCorpus(corpusId);
  const evidenceMap = useLiteratureEvidenceMap(corpusId);
  const addPaper = useAddCorpusPaper(corpusId);
  const removePaper = useRemoveCorpusPaper(corpusId);
  const [tab, setTab] = useState<WorkspaceTab>("papers");
  const [gapPage, setGapPage] = useState(1);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SearchPaper | null>(null);
  const [evidence, setEvidence] = useState<CorpusPaperEvidence>({});
  const { data: results = [], isLoading: searching } = usePaperSearch(query);
  const gaps = useGaps({ corpusId, projectId: data?.corpus.projectId, sortBy: "newest", page: gapPage, pageSize: 10 }, tab === "gaps" && Boolean(data));

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-60 w-full" /></div>;
  if (isError || !data) return <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-sm text-destructive">{t("Could not load this literature corpus.")}</div>;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    try {
      await addPaper.mutateAsync({ paperId: selected.id, evidence });
      toast.success(t("Paper added to corpus"));
      setSelected(null);
      setQuery("");
      setEvidence({});
    } catch {
      toast.error(t("Could not add this paper"));
    }
  };
  const evidenceFields = ["methodology", "context", "outcome", "researchType", "findings", "limitations", "futureWork"] as const;
  const evidenceLabel = { methodology: t("Methodology"), context: t("Context"), outcome: t("Outcome"), researchType: t("Research type"), findings: t("Findings"), limitations: t("Limitations"), futureWork: t("Future work") };

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words font-display text-2xl font-semibold tracking-[-0.025em] text-foreground">{data.corpus.name}</h2>
            <Badge variant="outline">{data.corpus.status}</Badge>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">{data.corpus.topic}</p>
        </div>
        <CandidateGapDialog corpus={data.corpus} />
      </header>

      <StatGrid className="lg:grid-cols-3">
        <StatTile tone="primary" label={t("Papers")} value={data.papers.length} />
        <StatTile tone="teal" label={t("Included with evidence")} value={evidenceMap.data?.includedWithEvidenceCount ?? "-"} />
        <StatTile tone="sage" label={t("Evidence dimensions")} value={evidenceMap.data ? Object.keys(evidenceMap.data.dimensions).length : "-"} />
      </StatGrid>

      <Tabs<WorkspaceTab>
        idBase="corpus-workspace"
        label={t("Corpus workspace views")}
        value={tab}
        onValueChange={setTab}
        items={[
          { value: "papers", label: t("Corpus papers"), count: data.papers.length },
          { value: "add", label: t("Add a LumiGap paper") },
          { value: "map", label: t("Evidence map"), icon: <BookOpenCheck /> },
          { value: "gaps", label: t("Candidate gaps") },
        ]}
      />

      <TabPanel idBase="corpus-workspace" value={tab}>
        {tab === "papers" && (
          data.papers.length ? (
            <div className="space-y-2">
              {data.papers.map((record) => {
                const paper = typeof record.paperId === "string" ? undefined : record.paperId;
                const id = typeof record.paperId === "string" ? record.paperId : record.paperId._id;
                return (
                  <Panel as="article" key={record._id} className="flex items-start justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold text-foreground">{paper?.title ?? id}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[record.evidence.methodology, record.evidence.context, record.evidence.researchType].filter(Boolean).join(" / ") || t("Structured evidence not recorded")}
                      </p>
                    </div>
                    <Button size="icon" variant="ghost" className="size-10 shrink-0 sm:size-8" aria-label={t("Remove paper from corpus")} disabled={removePaper.isPending} onClick={() => removePaper.mutate(id)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </Panel>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border-strong p-8 text-center text-sm text-muted-foreground">{t("No papers have been attached to this corpus.")}</div>
          )
        )}

        {tab === "add" && (
          <Panel>
            <PanelHeader title={t("Add a LumiGap paper")} description={t("Record only evidence present in the paper. Leave unknown fields empty.")} />
            <PanelBody>
              <form onSubmit={submit} className="space-y-4">
                <div className="relative space-y-2">
                  <Label htmlFor="corpus-paper-search">{t("Search papers")}</Label>
                  <Input id="corpus-paper-search" value={selected ? selected.title : query} onChange={(event) => { setSelected(null); setQuery(event.target.value); }} placeholder={t("Search by paper title")} />
                  {!selected && query.length >= 3 ? (
                    <div className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-popover shadow-lg">
                      {searching ? (
                        <p className="p-3 text-sm text-muted-foreground">{t("Searching...")}</p>
                      ) : results.length ? (
                        results.map((paper) => (
                          <button type="button" key={paper.id} onClick={() => setSelected(paper)} className="block min-h-12 w-full border-b border-border px-3 py-2 text-left text-sm last:border-0 hover:bg-surface-2">
                            <span className="font-medium">{paper.title}</span>
                            <span className="ml-2 font-mono text-xs text-muted-foreground">{paper.publicationYear ?? t("Year unavailable")}</span>
                          </button>
                        ))
                      ) : (
                        <p className="p-3 text-sm text-muted-foreground">{t("No papers found")}</p>
                      )}
                    </div>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {evidenceFields.map((key) => (
                    <div key={key} className="space-y-1.5">
                      <Label htmlFor={`evidence-${key}`}>{evidenceLabel[key]}</Label>
                      <Input id={`evidence-${key}`} value={evidence[key] ?? ""} onChange={(event) => setEvidence((current) => ({ ...current, [key]: event.target.value }))} />
                    </div>
                  ))}
                </div>
                <Button type="submit" size="sm" disabled={!selected || addPaper.isPending}>{addPaper.isPending ? t("Adding...") : t("Add paper")}</Button>
              </form>
            </PanelBody>
          </Panel>
        )}

        {tab === "map" && <EvidenceMap corpusId={corpusId} />}
        {tab === "gaps" && (
          gaps.isLoading ? <Skeleton className="h-24 w-full" /> : gaps.isError ? (
            <Button variant="outline" onClick={() => void gaps.refetch()}>{t("Reload candidates")}</Button>
          ) : gaps.data?.data.length ? (
            <div className="space-y-3">
              <ul className="divide-y divide-border">
                {gaps.data.data.map(gap => <li key={gap.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <Link className="min-w-0 break-words text-primary hover:underline" to={(data.corpus.projectId ? `/projects/${encodeURIComponent(data.corpus.projectId)}?tab=gaps&gap=` : "/research-gaps?gap=") + encodeURIComponent(gap.id)}>{gap.title}</Link>
                  {gap.assessmentStatus && <Badge variant="outline">{t(TEAM_ASSESSMENT_LABELS[gap.assessmentStatus])}</Badge>}
                </li>)}
              </ul>
              {gaps.data.meta.totalPages > 1 && <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={gapPage <= 1} onClick={() => setGapPage(page => page - 1)}>{t("Previous")}</Button>
                <span className="text-xs text-muted-foreground">{gapPage} / {gaps.data.meta.totalPages}</span>
                <Button size="sm" variant="outline" disabled={gapPage >= gaps.data.meta.totalPages} onClick={() => setGapPage(page => page + 1)}>{t("Next")}</Button>
              </div>}
            </div>
          ) : <p className="py-4 text-sm text-muted-foreground">{t("This corpus has no active candidate gaps.")}</p>
        )}
      </TabPanel>
    </div>
  );
}
