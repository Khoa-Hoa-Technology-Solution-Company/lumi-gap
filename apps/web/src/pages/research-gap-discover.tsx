import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileSearch } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Skeleton } from "@/components/ui/skeleton";
import { CorpusCreateDialog } from "@/features/gaps/components/corpus-create-dialog";
import { CorpusWorkspace } from "@/features/gaps/components/corpus-workspace";
import { useLiteratureCorpora } from "@/features/literature/hooks/use-literature";
import { useI18n } from "@/i18n";

export function ResearchGapDiscoverPage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const { data = [], isLoading, isError } = useLiteratureCorpora();
  const [selectedId, setSelectedId] = useState<string>(() => searchParams.get("corpus") ?? "");
  useEffect(() => { if (!selectedId && data[0]) setSelectedId(data[0]._id); }, [data, selectedId]);

  return (
    <main className="min-w-0">
      <PageHeader
        title="Research gap workspace"
        eyebrow={<><FileSearch className="size-3.5" aria-hidden="true" />{t("Evidence-backed discovery")}</>}
        lede={t("Define scope, curate literature, structure per-study evidence, then inspect coverage before claiming a candidate gap.")}
        actions={<CorpusCreateDialog onCreated={(corpus) => setSelectedId(corpus._id)} />}
      />
      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
        <Panel as="aside" className="lg:sticky lg:top-[calc(var(--app-header-height)+16px)]">
          <PanelHeader title={t("Literature corpora")} />
          <div className="px-5 pb-5">
            {isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : isError ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t("Could not load literature corpora.")}</div>
            ) : data.length ? (
              <div className="flex flex-col gap-2">
                {data.map((corpus) => (
                  <Pill key={corpus._id} active={selectedId === corpus._id} onClick={() => setSelectedId(corpus._id)} count={corpus.paperCount ?? 0} className="h-10 w-full justify-between">
                    <span className="min-w-0 truncate">{corpus.name}</span>
                  </Pill>
                ))}
              </div>
            ) : (
              <div className="rounded-lg bg-teal-soft p-4 text-sm text-foreground-2">{t("Create a corpus to start an evidence-backed research gap workflow.")}</div>
            )}
          </div>
        </Panel>
        <section className="min-w-0">
          {selectedId ? (
            <CorpusWorkspace key={selectedId} corpusId={selectedId} />
          ) : (
            <div className="rounded-xl border border-dashed border-border-strong p-12 text-center text-muted-foreground">{t("Select or create a literature corpus.")}</div>
          )}
        </section>
      </div>
    </main>
  );
}
