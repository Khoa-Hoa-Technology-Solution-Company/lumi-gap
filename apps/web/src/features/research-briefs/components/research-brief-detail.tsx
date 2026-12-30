import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Archive, ArrowLeft, Check, Circle, Info, Loader2, RefreshCw, Sparkles } from "lucide-react";
import type { ResearchBrief, ResearchBriefQuestion, UpdateResearchBriefRequest } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { truncateAtWord } from "../truncate-at-word";
import { formatForecastProbability } from "@/features/trends/components/forecast-tab";
import { cn } from "@/utils/cn";
import { coverageSummary, LENS_KEYS } from "@/features/trends/coverage-format";
import { QuestionGrounding } from "./question-grounding";
import { StarterPapers } from "./starter-papers";
import { useComputeBriefCoverage, useCreateProjectFromBrief, useGenerateBriefQuestions, useResearchBrief, useUpdateResearchBrief } from "../hooks/use-research-briefs";

type StepState = "todo" | "running" | "done";
type Translate = ReturnType<typeof useI18n>["t"];

const TEXTAREA_CLASS = "w-full rounded-md border border-border bg-card px-3 py-2 text-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/15 disabled:opacity-50";

type QuestionToSave = NonNullable<UpdateResearchBriefRequest["selectedQuestion"]>;

/** Only the fields the API accepts: the server copies the grounding itself and rejects one sent by the client. */
const questionFields = ({ question, scope, evidenceToSeek, whyNow, paperIds, kind }: Omit<QuestionToSave, "edited">) => ({ question, scope, evidenceToSeek, whyNow, paperIds, kind });

function errorInfo(error: unknown): { status?: number; message?: string; projectId?: string } {
  const response = (error as { response?: { status?: number; data?: { error?: { message?: string; details?: { projectId?: string } } } } })?.response;
  return { status: response?.status, message: response?.data?.error?.message, projectId: response?.data?.error?.details?.projectId };
}

function formatDate(iso: string, language: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

function StepSection({ number, title, state, children }: { number: number; title: string; state: StepState; children: ReactNode }) {
  const { t } = useI18n();
  const label = state === "done" ? t("Brief step done") : state === "running" ? t("Brief step running") : t("Brief step not started");
  const Icon = state === "done" ? Check : state === "running" ? Loader2 : Circle;
  return (
    <Panel aria-labelledby={`brief-step-${number}`} className="p-4 sm:p-5" data-state={state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`brief-step-${number}`} className="font-display text-base font-semibold text-foreground">
          <span className="mr-2 text-muted-foreground">{t(`Step ${number}`)}</span>{title}
        </h2>
        <span className={cn("inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium", state === "done" ? "bg-verdict-rising/15 text-verdict-rising" : "bg-surface-3 text-foreground-2")}>
          <Icon className={cn("size-3.5", state === "running" && "animate-spin")} aria-hidden="true" />{label}
        </span>
      </div>
      <div className="mt-4 space-y-4">{children}</div>
    </Panel>
  );
}

/** Step 1. A brief stores its candidate directions as questions; the research question itself is settled in the project. */
function DirectionStep({ brief, locked }: { brief: ResearchBrief; locked: boolean }) {
  const { t } = useI18n();
  const converted = brief.status === "CONVERTED";
  const update = useUpdateResearchBrief(brief.id);
  const selected = brief.selectedQuestion;
  const [draft, setDraft] = useState(selected?.question ?? "");
  const [syncedFrom, setSyncedFrom] = useState(selected?.question ?? "");
  if ((selected?.question ?? "") !== syncedFrom) {
    setSyncedFrom(selected?.question ?? "");
    setDraft(selected?.question ?? "");
  }
  const save = (body: QuestionToSave, successMessage?: string) =>
    update.mutate({ selectedQuestion: body }, {
      onSuccess: () => { if (successMessage) toast.success(successMessage); },
      onError: () => toast.error(t("Could not save the direction.")),
    });
  const select = (candidate: ResearchBriefQuestion) => save({ ...questionFields(candidate), edited: false });
  const trimmed = draft.trim();
  const generate = useGenerateBriefQuestions(brief.id);
  const [noSeeds, setNoSeeds] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const inFlight = brief.questionsStatus === "queued" || brief.questionsStatus === "running";
  const seedsPending = brief.seedsStatus === "queued" || brief.seedsStatus === "running";
  const hasAi = brief.questionsStatus === "ready";
  const runGenerate = () => {
    setNoSeeds(false);
    setRequestError(null);
    generate.mutate(undefined, {
      onSuccess: (result) => { if (!result.queued && result.reason === "no_seed_papers") setNoSeeds(true); },
      onError: (error) => setRequestError(errorInfo(error).message ?? t("Brief questions request failed")),
    });
  };
  const seedTitle = new Map(brief.seedPapers.map((paper) => [paper.id, paper.title]));
  return (
    <StepSection number={1} title={t("Starting direction")} state={selected ? "done" : "todo"}>
      <div className="space-y-1">
        <p className="text-sm text-foreground-2">{t("Pick one direction to explore first. You can edit it.")}</p>
        <p className="text-xs text-muted-foreground">{t("This is not your research question yet. You settle that in the project, once the papers you read support it.")}</p>
      </div>
      {!converted && (
        <div className="space-y-2">
          <Button type="button" size="sm" variant="outline" onClick={runGenerate} disabled={generate.isPending || inFlight || seedsPending}>
            {generate.isPending || inFlight ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {hasAi ? t("Brief questions regenerate") : t("Brief questions generate")}
          </Button>
          <p className="text-xs text-muted-foreground">{seedsPending ? t("Brief questions wait for papers") : t("Brief questions explainer")}</p>
        </div>
      )}
      {inFlight && (
        <p role="status" className="flex items-center gap-2 text-sm text-foreground-2">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Brief questions drafting")}
        </p>
      )}
      {brief.questionsStatus === "failed" && (
        <div role="alert" className="space-y-1 rounded-lg border border-border bg-destructive/10 px-3 py-2 text-sm">
          <p className="text-destructive">{brief.questionsError ?? t("Brief questions failed generic")}</p>
          <p className="text-xs text-foreground-2">{t("Brief questions refunded")}</p>
        </div>
      )}
      {noSeeds && !seedsPending && brief.seedPapers.length === 0 && <p role="status" className="text-sm text-foreground-2">{t("Brief questions no seed papers")}</p>}
      {requestError && <p role="alert" className="text-sm text-destructive">{requestError}</p>}
      <ul className="grid gap-3">
        {brief.questions.map((candidate) => {
          const isSelected = selected?.question === candidate.question;
          const linked = candidate.paperIds.filter((paperId) => seedTitle.has(paperId));
          return (
            <li key={candidate.question} className={cn("rounded-lg border p-3", isSelected ? "border-primary bg-primary-soft" : "border-border")} data-selected={isSelected} data-origin={candidate.origin}>
              <span className={cn("mb-1.5 inline-block rounded-pill px-2 py-0.5 text-xs font-medium", candidate.origin === "ai" ? "bg-primary-soft text-primary" : "bg-surface-3 text-foreground-2")} data-no-i18n>
                {candidate.origin === "ai" ? t("Brief question origin ai") : t("Brief question origin template")}
              </span>
              <p className="text-sm font-medium text-foreground" lang={brief.language}>{candidate.question}</p>
              <dl className="mt-2 space-y-1.5 text-xs leading-relaxed text-foreground-2">
                <div><dt className="inline font-semibold">{t("Scope")}: </dt><dd className="inline" lang={brief.language}>{candidate.scope}</dd></div>
                <div><dt className="inline font-semibold">{t("Evidence to look for")}: </dt><dd className="inline" lang={brief.language}>{candidate.evidenceToSeek}</dd></div>
                {candidate.whyNow.trim() && <div><dt className="inline font-semibold">{t("Brief question why now")}: </dt><dd className="inline" lang={brief.language}>{candidate.whyNow}</dd></div>}
              </dl>
              {linked.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs" aria-label={t("Brief question linked papers")}>
                  {linked.map((paperId) => (
                    <li key={paperId}><Link to={`/papers/${paperId}`} className="break-words font-medium text-primary hover:underline">{seedTitle.get(paperId)}</Link></li>
                  ))}
                </ul>
              )}
              <QuestionGrounding brief={brief} grounding={candidate} />
              <Button
                type="button"
                size="sm"
                variant={isSelected ? "secondary" : "outline"}
                className="mt-3"
                aria-pressed={isSelected}
                disabled={locked || update.isPending}
                onClick={() => select(candidate)}
              >
                <span data-no-i18n>{isSelected ? t("Question selected") : t("Select this direction")}</span>
              </Button>
            </li>
          );
        })}
      </ul>
      {selected && (
        <div className="space-y-2">
          <label htmlFor="brief-question-edit" className="text-sm font-medium text-foreground">{t("Your direction")}</label>
          <textarea id="brief-question-edit" rows={3} maxLength={500} className={TEXTAREA_CLASS} value={draft} disabled={locked} onChange={(event) => setDraft(event.target.value)} />
          <Button
            type="button"
            size="sm"
            disabled={locked || update.isPending || trimmed.length < 3 || trimmed === selected.question}
            onClick={() => save({ ...questionFields(selected), question: trimmed, edited: true }, t("Direction saved."))}
          >
            {t("Save direction")}
          </Button>
          {/* A listed question shows its basis in the list; an edited one, or one replaced by newer suggestions, only here. */}
          {!brief.questions.some((candidate) => candidate.question === selected.question) && (
            <QuestionGrounding brief={brief} grounding={selected} note={selected.edited ? t("Brief question grounding original") : undefined} />
          )}
        </div>
      )}
      <StarterPapers brief={brief} />
    </StepSection>
  );
}

function CoverageSection({ brief }: { brief: ResearchBrief }) {
  const { t, language } = useI18n();
  const compute = useComputeBriefCoverage(brief.id);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const entries = brief.coverage ?? [];
  const run = () => {
    setUnavailable(null);
    compute.mutate(undefined, {
      onSuccess: (result) => {
        if (result.unavailableReason) setUnavailable(result.unavailableReason === "openalex_budget_exhausted" ? t("Coverage budget exhausted") : t("Coverage openalex unavailable"));
      },
      onError: () => toast.error(t("Coverage compute failed")),
    });
  };
  return (
    <Panel aria-labelledby="brief-coverage" className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="brief-coverage" className="font-display text-base font-semibold text-foreground">{t("Coverage section title")}</h2>
        <Button type="button" size="sm" variant="outline" onClick={run} disabled={compute.isPending}>
          {compute.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
          {compute.isPending ? t("Coverage computing") : entries.length > 0 ? t("Coverage recompute") : t("Coverage compute")}
        </Button>
      </div>
      <div className="mt-4 space-y-3">
        {entries.length === 0 ? (
          <p className="text-sm text-foreground-2">{t("Coverage none yet")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {entries.map((entry) => (
              <li key={entry.kind} className="space-y-0.5 px-3 py-2" data-lens={entry.kind}>
                <p className="font-medium text-foreground">{t(LENS_KEYS[entry.kind])}</p>
                <p className="text-foreground-2">{coverageSummary(entry, language, t)}</p>
                {entry.searchTerms.length > 0 && <p className="text-xs text-muted-foreground">{t("Coverage search terms", { terms: entry.searchTerms.join(", ") })}</p>}
              </li>
            ))}
          </ul>
        )}
        {unavailable && <p role="alert" className="text-sm text-destructive">{unavailable}</p>}
        <p role="note" className="flex items-start gap-2 rounded-lg bg-apricot-soft px-3 py-2 text-xs text-foreground-2">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {t("Coverage estimate note")}
        </p>
      </div>
    </Panel>
  );
}

/** Gap analyses now run inside the project; a brief analysed before that change still shows its result here. */
function PreviousGapAnalysis({ brief }: { brief: ResearchBrief }) {
  const { t } = useI18n();
  const analysis = brief.gapAnalysis;
  if (!analysis || analysis.status === "failed") return null;
  return (
    <Panel aria-labelledby="brief-gap-analysis" className="space-y-2 p-4 text-sm sm:p-5">
      <h2 id="brief-gap-analysis" className="font-display text-base font-semibold text-foreground">{t("Gap analysis from the research brief")}</h2>
      <p className="text-foreground-2">{t("Analysis status: {{status}}", { status: analysis.status })}</p>
      {analysis.status === "ready" && <p className="font-medium text-foreground">{t("{{count}} gaps found", { count: analysis.gapCount })}</p>}
      <Button asChild size="sm" variant="outline"><Link to="/research-gaps">{t("View gaps")}</Link></Button>
    </Panel>
  );
}

function ProjectForm({ brief }: { brief: ResearchBrief }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const create = useCreateProjectFromBrief(brief.id);
  const question = brief.selectedQuestion;
  const idempotencyKey = useRef(crypto.randomUUID());
  const sourceLine = t("From the {{year}} trend forecast, topic {{topic}}", { year: brief.source.decisionYear, topic: brief.topicName });
  const [title, setTitle] = useState(truncateAtWord(question?.question ?? "", 100));
  const [description, setDescription] = useState([question?.question, question?.scope, sourceLine].filter(Boolean).join("\n\n").slice(0, 5000));
  const [field, setField] = useState(brief.subfieldName ?? "");
  const [keywords, setKeywords] = useState(brief.topicName);
  const [attach, setAttach] = useState(true);
  const [follow, setFollow] = useState(false);
  const hasReadyGapAnalysis = brief.gapAnalysis?.status === "ready";
  const [attachGap, setAttachGap] = useState(true);
  const [conflictProjectId, setConflictProjectId] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const titleMissing = title.trim().length === 0;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!question || titleMissing || create.isPending) return;
    create.mutate({
      title: title.trim(),
      description: description.trim() || undefined,
      researchField: field.trim() || undefined,
      keywords: keywords.split(",").map((keyword) => keyword.trim()).filter(Boolean),
      idempotencyKey: idempotencyKey.current,
      attachSeedPapers: attach,
      followTopic: follow,
      ...(hasReadyGapAnalysis ? { attachGapPapers: attachGap } : {}),
    }, {
      onSuccess: (result) => {
        toast.success(t("Project created. {{tasks}} tasks added, {{included}} evidence papers included, {{skipped}} papers skipped.", { tasks: result.tasksCreated, included: result.includedPaperIds?.length ?? 0, skipped: result.skippedPaperIds.length }));
        navigate(`/projects/${encodeURIComponent(result.projectId)}`);
      },
      onError: (error) => {
        const info = errorInfo(error);
        if (info.status === 409 && info.projectId) {
          setConflictProjectId(info.projectId);
          toast.info(t("A project was already created from this brief."));
          return;
        }
        toast.error(info.message ?? t("Could not create the project."));
      },
    });
  };

  if (conflictProjectId) return <ConvertedNotice projectId={conflictProjectId} />;
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {!question && <p className="text-sm text-foreground-2">{t("Select a starting direction to start a project.")}</p>}
      <div className="space-y-1.5">
        <label htmlFor="brief-project-title" className="text-sm font-medium text-foreground">{t("Project title")}</label>
        <Input id="brief-project-title" value={title} maxLength={100} aria-invalid={touched && titleMissing} onChange={(event) => setTitle(event.target.value)} />
        {touched && titleMissing && <p role="alert" className="text-xs text-destructive">{t("Project title is required.")}</p>}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="brief-project-description" className="text-sm font-medium text-foreground">{t("Description")}</label>
        <textarea id="brief-project-description" rows={6} maxLength={5000} className={TEXTAREA_CLASS} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="brief-project-field" className="text-sm font-medium text-foreground">{t("Research field")}</label>
          <Input id="brief-project-field" value={field} onChange={(event) => setField(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="brief-project-keywords" className="text-sm font-medium text-foreground">{t("Keywords")}</label>
          <Input id="brief-project-keywords" value={keywords} onChange={(event) => setKeywords(event.target.value)} />
          <p className="text-xs text-muted-foreground">{t("Keywords are separated by commas.")}</p>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={attach} onChange={(event) => setAttach(event.target.checked)} className="size-4" />
        {t("Add the starter papers to the project")}
      </label>
      {attach && (brief.seedsStatus === "queued" || brief.seedsStatus === "running") && (
        <p role="note" className="text-xs text-foreground-2">{t("Starter papers pending project note")}</p>
      )}
      {hasReadyGapAnalysis && (
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={attachGap} onChange={(event) => setAttachGap(event.target.checked)} className="size-4" />
          {t("Add the gap analysis evidence papers to the project (marked as included)")}
        </label>
      )}
      <label className="flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} className="size-4" />
        {t("Follow this topic")}
      </label>
      <p role="note" className="flex items-start gap-2 rounded-lg bg-surface-3 px-3 py-2 text-xs text-foreground-2">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {t("Next, in the project: add and screen papers, find research gaps from at least 2 included papers, then settle your research question.")}
      </p>
      <Button type="submit" disabled={!question || create.isPending}>
        {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {create.isPending ? t("Creating project…") : t("Create project")}
      </Button>
    </form>
  );
}

function ConvertedNotice({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium text-foreground">{t("Project created")}</span>
      <Button asChild size="sm"><Link to={`/projects/${encodeURIComponent(projectId)}`}>{t("Open project")}</Link></Button>
    </div>
  );
}

function ProjectStep({ brief }: { brief: ResearchBrief }) {
  const { t } = useI18n();
  const converted = brief.status === "CONVERTED";
  return (
    <StepSection number={2} title={t("Start a project")} state={converted ? "done" : "todo"}>
      {converted && brief.projectId ? <ConvertedNotice projectId={brief.projectId} /> : (
        // Remount when the question changes so the prefilled values follow it.
        <ProjectForm key={brief.selectedQuestion?.question ?? "none"} brief={brief} />
      )}
    </StepSection>
  );
}

function SourceHeader({ brief, t, language }: { brief: ResearchBrief; t: Translate; language: string }) {
  const facts: Array<[string, string]> = [
    [t("Forecast probability"), formatForecastProbability(brief.source.probability)],
    [t("Data cutoff"), formatDate(brief.source.dataCutoff, language)],
    [t("Decision year"), String(brief.source.decisionYear)],
  ];
  return (
    <header className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t("Research brief")}{brief.subfieldName ? ` · ${brief.subfieldName}` : ""}</p>
        <h1 className="mt-1 break-words font-display text-2xl font-semibold text-foreground">{brief.topicName}</h1>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <p role="note" className="flex items-start gap-2 rounded-lg bg-apricot-soft px-3 py-2 text-xs text-foreground-2">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {t("This is a statistical forecast, not a conclusion.")}
      </p>
    </header>
  );
}

export function ResearchBriefDetail({ id }: { id: string }) {
  const { t, language } = useI18n();
  const query = useResearchBrief(id);
  const update = useUpdateResearchBrief(id);
  const brief = query.data;

  if (query.isLoading) {
    return <div role="status" aria-busy="true" className="flex items-center gap-3 p-6 text-sm text-foreground-2"><Loader2 className="size-4 animate-spin" aria-hidden="true" />…</div>;
  }
  if (query.isError || !brief) {
    return (
      <div role="alert" className="space-y-2 rounded-xl border border-border bg-destructive/10 p-4 text-sm">
        <p>{t("Could not load this research brief.")}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>{t("Retry")}</Button>
      </div>
    );
  }
  const converted = brief.status === "CONVERTED";
  const archive = () => update.mutate({ status: "ARCHIVED" }, {
    onSuccess: () => toast.success(t("Brief archived.")),
    onError: () => toast.error(t("Could not archive the brief.")),
  });
  return (
    <main className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/research-briefs" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <ArrowLeft className="size-4" aria-hidden="true" />{t("Back to research directions")}
        </Link>
        {brief.status === "DRAFT" && (
          <Button type="button" size="sm" variant="ghost" onClick={archive} disabled={update.isPending}>
            <Archive aria-hidden="true" />{t("Archive")}
          </Button>
        )}
      </div>
      <SourceHeader brief={brief} t={t} language={language} />
      <DirectionStep brief={brief} locked={converted} />
      <CoverageSection brief={brief} />
      <PreviousGapAnalysis brief={brief} />
      <ProjectStep brief={brief} />
    </main>
  );
}
