import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { GapEvidenceRecordView, QuestionFacets, ResearchGapItem, RevisePersonalGapRequest } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FacetInputs } from "@/features/gap-closure/components/facet-inputs";
import { useI18n } from "@/i18n";
import { gapsApi } from "../api/gaps.api";

const editorClass = "min-h-20 w-full rounded-md border border-input bg-background p-2 text-sm";
const fields = [
  ["scope", "Research scope"], ["establishedKnowledge", "What is established"],
  ["observedLimitation", "Observed limitation"], ["missingEvidence", "Missing evidence"],
  ["significanceExplanation", "Why it matters"], ["suggestedResearchQuestion", "Research question"],
] as const;

export function PersonalGapPacket({ gap, evidence }: { gap: ResearchGapItem; evidence?: GapEvidenceRecordView[] }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const id = useId();
  const [draft, setDraft] = useState<RevisePersonalGapRequest | null>(null);
  const [facets, setFacets] = useState<QuestionFacets>({});
  const [adding, setAdding] = useState(false);
  const [selection, setSelection] = useState("");
  const [version, setVersion] = useState(gap.version ?? 1);
  const [kind, setKind] = useState<"SUPPORTING" | "COUNTER">("SUPPORTING");
  const [explanation, setExplanation] = useState("");
  const options = useQuery({
    queryKey: ["gaps", gap.id, "corpus-evidence-options"],
    queryFn: () => gapsApi.evidenceOptions(gap.id),
    enabled: adding,
  });
  const available = options.data?.filter(item => !evidence?.some(record =>
    record.paperId?.id === item.paperId && record.evidenceType === item.evidenceType && record.evidenceKind === kind)) ?? [];
  const selected = available.find(item => `${item.paperId}:${item.evidenceType}` === selection);
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["gaps"] }),
    queryClient.invalidateQueries({ queryKey: ["gapValidationQueue"] }),
  ]);
  const revise = useMutation({
    mutationFn: (input: RevisePersonalGapRequest) => gapsApi.revisePersonal(gap.id, input),
    onSuccess: async () => { await refresh(); setDraft(null); toast.success(t("Candidate revision saved")); },
  });
  const link = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("Choose source evidence");
      const { paperId, evidenceType, excerpt } = selected;
      return gapsApi.linkCorpusEvidence(gap.id, { paperId, evidenceType, excerpt, evidenceKind: kind, explanation, expectedVersion: version });
    },
    onSuccess: async () => { await refresh(); setAdding(false); setSelection(""); setExplanation(""); toast.success(t("Evidence linked")); },
  });
  const saveError = revise.error ?? link.error;
  const message = (saveError as { response?: { data?: { error?: { message?: string } } } } | null)?.response?.data?.error?.message;

  return <div className="space-y-3">
    {gap.corpusId && <Button asChild size="sm" variant="link" className="h-auto px-0">
      <Link to={`/research-gap/discover?corpus=${encodeURIComponent(gap.corpusId)}`}>{t("Back to literature corpus")}</Link>
    </Button>}
    {!draft ? <Button size="sm" variant="outline" onClick={() => {
      revise.reset();
      setFacets(gap.questionFacets ?? {});
      setDraft({ expectedVersion: gap.version ?? 1 });
    }}>{t("Revise gap candidate")}</Button> : <form className="space-y-3" onSubmit={event => {
      event.preventDefault();
      revise.mutate({ ...draft, questionFacets: facets });
    }}>
      <label className="block space-y-1"><span>{t("Candidate title")}</span>
        <Input value={draft.title ?? gap.title} maxLength={200} minLength={3} required onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      {fields.map(([key, label]) => <label key={key} className="block space-y-1"><span>{t(label)}</span>
        <textarea className={editorClass} value={draft[key] ?? gap[key] ?? ""} maxLength={key === "scope" ? 5000 : key === "suggestedResearchQuestion" ? 1000 : 10000} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
      </label>)}
      <fieldset className="space-y-2"><legend>{t("PICOC facets (optional)")}</legend>
        <FacetInputs value={facets} onChange={setFacets} idPrefix={`gap-revision-${id}`} disabled={revise.isPending} />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={revise.isPending}>{t("Save candidate revision")}</Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => { revise.reset(); setDraft(null); }}>{t("Cancel")}</Button>
      </div>
    </form>}
    {gap.corpusId && (!adding ? <Button size="sm" variant="outline" className="block" onClick={() => {
      link.reset(); setVersion(gap.version ?? 1); setAdding(true);
    }}>{t("Link evidence from corpus")}</Button> : <form className="space-y-3" onSubmit={event => { event.preventDefault(); link.mutate(); }}>
      <label className="block space-y-1"><span>{t("Evidence relation")}</span>
        <select className="h-9 w-full rounded-md border border-input bg-background px-2" value={kind} onChange={event => { setSelection(""); setKind(event.target.value === "COUNTER" ? "COUNTER" : "SUPPORTING"); }}>
          <option value="SUPPORTING">{t("Supporting evidence")}</option>
          <option value="COUNTER">{t("Counterevidence")}</option>
        </select>
      </label>
      <label className="block space-y-1"><span>{t("Choose evidence")}</span>
        <select className="h-9 w-full rounded-md border border-input bg-background px-2" disabled={!available.length} value={selection} onChange={event => setSelection(event.target.value)}>
          <option value="">{options.isPending ? t("Loading…") : t("Select a corpus extraction")}</option>
          {available.map(item => <option key={`${item.paperId}:${item.evidenceType}`} value={`${item.paperId}:${item.evidenceType}`}>{item.paperTitle} · {t(item.evidenceType.replaceAll("_", " "))}</option>)}
        </select>
      </label>
      {options.isError ? <Button size="sm" variant="outline" type="button" onClick={() => void options.refetch()}>{t("Reload evidence")}</Button>
        : !options.isPending && !available.length && <p className="text-muted-foreground">{t("Add an included paper with structured evidence to this corpus.")}</p>}
      {selected && <blockquote className="break-words border-l-2 pl-3 text-muted-foreground">{selected.excerpt}</blockquote>}
      <label className="block space-y-1"><span>{t("Why this source supports or challenges the claim")}</span>
        <textarea className={editorClass} value={explanation} onChange={event => setExplanation(event.target.value)} minLength={10} maxLength={5000} required />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={!selected || explanation.trim().length < 10 || link.isPending}>{t("Link evidence")}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => { link.reset(); setAdding(false); }}>{t("Cancel")}</Button>
      </div>
    </form>)}
    {saveError && <p role="alert" className="text-destructive">{message ?? t("Could not save the gap packet.")}</p>}
  </div>;
}
