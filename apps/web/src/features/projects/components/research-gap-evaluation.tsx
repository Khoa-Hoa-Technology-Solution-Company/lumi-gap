import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { GapAssessment, ProjectEvidence, QuestionFacets } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FacetInputs } from "@/features/gap-closure/components/facet-inputs";
import { useI18n } from "@/i18n";
import { researchApi } from "../api/project-research.api";
import { workspaceApi } from "../api/workspace.api";
import { isVersionConflict, useResearchCommand, useResearchResource } from "../hooks/use-project-research";
import { projectSectionHref, WorkspaceError, WorkspaceLoading, useUnsavedWorkspace } from "./workspace-common";
import "../project-research.css";
import { useGapAnalysisStatus } from "@/features/gaps/hooks/use-gaps";
import { DiscoveryResults } from "./project-gap-discovery";
import { FeasibilityPanel, VerdictBadge } from "./feasibility-panel";
import { MentorGapSharing } from "./mentor-gap-sharing";

export const assessmentLabels = { PROPOSED: "Proposed candidate", IN_REVIEW: "Under team review", NEEDS_MORE_EVIDENCE: "Needs more evidence", TEAM_SUPPORTED: "Team supported", REJECTED: "Rejected by team" } as const;
type GapDrawerTab = "overview" | "actions" | "history";
const DRAWER_TABS: Array<[GapDrawerTab, string]> = [["overview", "Overview"], ["actions", "Evaluate"], ["history", "Discussion & history"]];
type GapSectionKey = "link" | "feasibility" | "assess" | "question" | "revise";
type GapNextStep = { key: GapSectionKey; label: string; hint: string } | { key: "done"; label: string; hint: string };

/**
 * Team evaluation of a candidate. `layout="tabs"` (the project drawer) splits it into Overview / Evaluate /
 * Discussion & history with a progress bar and one "next step" action; `stack` renders every section in order.
 */
export function ResearchGapEvaluation({ projectId, gapId, mentor = false, layout = "stack", intro, closure, history: historySlot }: {
  projectId: string; gapId: string; mentor?: boolean; layout?: "stack" | "tabs";
  /** Tabs layout: candidate claim and provenance, shown first in the overview. */
  intro?: ReactNode;
  /** Closure check, shown with the evaluation steps. */
  closure?: ReactNode;
  /** Extra history content (attribution, external opinions). */
  history?: ReactNode;
}) {
  const { t } = useI18n(); const view = useResearchResource(projectId, ["gap", gapId], () => researchApi.gap(projectId, gapId));
  const plan = useResearchResource(projectId, ["question-plan"], () => workspaceApi.plan(projectId), !mentor);
  const accepted = useResearchResource(projectId, ["linkable-evidence"], () => researchApi.evidence(projectId, { q: "", state: "ACCEPTED", page: 1, pageSize: 50 }), !mentor);
  const sourcePaperIds = [...new Set((view.data?.importedFrom?.paperReferences ?? []).map(ref => ref.paperId))];
  const needsSourceEvidence = !mentor && sourcePaperIds.length > 0 && !(view.data?.evidence ?? []).some(item => item.evidenceKind === "SUPPORTING");
  const sourceExtractions = useResearchResource(projectId, ["gap-source-extractions", gapId], () => researchApi.evidence(projectId, { q: "", page: 1, pageSize: 50 }), needsSourceEvidence);
  const command = useResearchCommand(projectId), [status, setStatus] = useState<GapAssessment>("IN_REVIEW"), [rationale, setRationale] = useState(""), [evidenceId, setEvidenceId] = useState(""), [kind, setKind] = useState("SUPPORTING"), [explanation, setExplanation] = useState(""), [question, setQuestion] = useState(""), [clientKey, setClientKey] = useState(() => crypto.randomUUID()), [edit, setEdit] = useState<{ title: string; description: string; rationale: string; scope: string; assumptions: string; suggestedResearchQuestion: string; questionFacets: QuestionFacets; expectedVersion: number | null } | null>(null);
  const [assessmentVersion, setAssessmentVersion] = useState<number | null>(null), [linkVersion, setLinkVersion] = useState<number | null>(null), [questionVersion, setQuestionVersion] = useState<number | null>(null), [draftPlanVersion, setDraftPlanVersion] = useState<number | null>(null), [evidenceVersion, setEvidenceVersion] = useState<number | null>(null);
  const [confirmedSources, setConfirmedSources] = useState<Array<{ id: string; version: number }>>([]);
  const [commandArea, setCommandArea] = useState<"assessment" | "question" | "revise" | "adopt" | null>(null);
  const feasibilityDetails = useRef<HTMLDetailsElement>(null);
  const feasibilityId = useId();
  const tabsId = useId();
  const [activeTab, setActiveTab] = useState<GapDrawerTab>("overview");
  const [settledQuestionId, setSettledQuestionId] = useState<string | null>(null);
  const [pendingSection, setPendingSection] = useState<GapSectionKey | null>(null);
  const linkRef = useRef<HTMLDetailsElement>(null), assessRef = useRef<HTMLDetailsElement>(null), questionRef = useRef<HTMLDetailsElement>(null), reviseRef = useRef<HTMLDetailsElement>(null);
  const sectionRefs: Record<GapSectionKey, RefObject<HTMLDetailsElement>> = { link: linkRef, feasibility: feasibilityDetails, assess: assessRef, question: questionRef, revise: reviseRef };
  // Open and reveal the section the "next step" button points to once the Evaluate tab has rendered it.
  useEffect(() => {
    if (!pendingSection || activeTab !== "actions") return;
    const refs: Record<GapSectionKey, RefObject<HTMLDetailsElement>> = { link: linkRef, feasibility: feasibilityDetails, assess: assessRef, question: questionRef, revise: reviseRef };
    const section = refs[pendingSection].current;
    setPendingSection(null);
    if (!section) return;
    section.open = true;
    section.scrollIntoView?.({ behavior: "smooth", block: "start" });
    section.querySelector("summary")?.focus({ preventScroll: true });
  }, [pendingSection, activeTab]);
  useUnsavedWorkspace(Boolean(rationale || explanation || question || edit));
  if (view.isLoading) return <WorkspaceLoading />;
  if (view.isError || !view.data) return <WorkspaceError error={view.error} retry={() => void view.refetch()} />;
  const { gap, evidence, feasibility, questions } = view.data;
  const history = historySlot;
  const canEdit = !mentor && Boolean(plan.data?.canEdit);
  const closed = gap.closureStatus === "CLOSED";
  const teamSupportsGap = gap.assessmentStatus === "TEAM_SUPPORTED";
  const awaitingReview = evidence.filter(item => item.discovery && !item.reviewed && item.reviewState === "PENDING");
  const supporting = status === "TEAM_SUPPORTED";
  const feasibilityBlocker = !feasibility?.count ? "Record a feasibility assessment before recording team support"
    : feasibility.verdict === "NOT_FEASIBLE" ? "The team assessed this candidate as not feasible. Narrow its scope or revise the assessment before recording team support" : null;
  const missingConfirmation = supporting && awaitingReview.some(item => !confirmedSources.some(selection => selection.id === item.evidenceItemId && selection.version === item.evidenceVersion));
  const assessmentBlocked = command.isPending || rationale.trim().length < 3 || missingConfirmation || (supporting && (closed || feasibilityBlocker !== null));
  const planVersion = plan.data?.version;
  const staleQuestion = (questionVersion !== null && questionVersion !== gap.version) || (draftPlanVersion !== null && draftPlanVersion !== planVersion);
  const questionBlocked = command.isPending || closed || !teamSupportsGap || question.trim().length < 3 || planVersion === undefined || staleQuestion;
  const supportingLinked = evidence.some(item => item.evidenceKind === "SUPPORTING");
  const sourceCandidates = supportingLinked ? [] : pickSourceEvidence(sourceExtractions.data?.items ?? [], sourcePaperIds);
  const feasibilityDone = Boolean(feasibility?.count) && feasibility?.verdict !== "NOT_FEASIBLE";
  const progressSteps: GapProgressStep[] = [
    { key: "link", label: "Evidence linked", done: supportingLinked },
    { key: "feasibility", label: "Feasibility checked", done: feasibilityDone },
    { key: "assess", label: "Team supported", done: teamSupportsGap },
    { key: "question", label: "Research question", done: questions.length > 0 },
  ];
  const nextStep: GapNextStep = closed ? { key: "revise", label: "Revise this candidate", hint: "A closure check found an answer. Revise this candidate before continuing." }
    : gap.assessmentStatus === "REJECTED" ? { key: "revise", label: "Revise this candidate", hint: "The team rejected this candidate. Revise its scope or record a new assessment." }
    : !supportingLinked ? { key: "link", label: "Link supporting evidence", hint: "Link at least one accepted extraction that supports the claim." }
    : !feasibilityDone ? { key: "feasibility", label: "Assess feasibility", hint: feasibility?.verdict === "NOT_FEASIBLE" ? "The team assessed this candidate as not feasible. Narrow its scope or revise the assessment before recording team support" : "Record whether the team can realistically study this gap." }
    : !teamSupportsGap ? { key: "assess", label: "Record team assessment", hint: "Confirm the evidence and record whether the team supports this candidate." }
    : !questions.length ? { key: "question", label: "Derive a research question", hint: "Turn the supported gap into a question for the research plan." }
    : { key: "done", label: "Draft research proposal", hint: "This candidate already has a research question. Draft a proposal from it when the team is ready." };
  const goTo = (key: GapSectionKey) => { setActiveTab("actions"); setPendingSection(key); };
  const showFeasibility = () => {
    const section = feasibilityDetails.current;
    if (!section) return;
    section.open = true;
    section.querySelector("summary")?.focus();
  };
  const link = async () => { const selected = accepted.data?.items.find(item => item.id === evidenceId); if (!selected) return; setCommandArea(null); try { await command.mutateAsync(() => researchApi.linkEvidence(projectId, gapId, { evidenceItemId: selected.id, expectedEvidenceVersion: evidenceVersion ?? selected.version, expectedVersion: linkVersion ?? gap.version, kind, explanation })); setExplanation(""); setEvidenceId(""); setLinkVersion(null); } catch (error) { /* Preserve input; after a conflict the next save uses the reloaded versions. */ if (isVersionConflict(error)) { setLinkVersion(null); setEvidenceVersion(null); } } };
  const assess = async () => {
    if (assessmentBlocked) return;
    setCommandArea("assessment");
    try {
      await command.mutateAsync(() => researchApi.assessGap(projectId, gapId, {
        status, rationale, expectedVersion: assessmentVersion ?? gap.version,
        ...(supporting && confirmedSources.length ? { reviewedEvidence: confirmedSources } : {}),
      }));
      setRationale("");
      setAssessmentVersion(null);
      setConfirmedSources([]);
    } catch (error) {
      // Preserve the draft. After a conflict the gap is reloaded, so drop the version captured
      // when editing began; otherwise every retry sends the same stale version.
      if (isVersionConflict(error)) setAssessmentVersion(null);
    }
  };
  const changeQuestion = (text: string) => {
    setQuestion(text);
    setQuestionVersion(version => text.trim() ? version ?? (teamSupportsGap ? gap.version : null) : null);
    setDraftPlanVersion(version => text.trim() ? version ?? planVersion ?? null : null);
  };
  const useCurrentQuestionVersions = () => {
    if (commandArea === "question") command.reset();
    setQuestionVersion(gap.version);
    setDraftPlanVersion(planVersion ?? null);
  };
  const derive = async () => {
    if (questionBlocked || planVersion === undefined) return;
    const expectedVersion = questionVersion ?? gap.version;
    const expectedPlanVersion = draftPlanVersion ?? planVersion;
    setCommandArea("question");
    setQuestionVersion(expectedVersion);
    setDraftPlanVersion(expectedPlanVersion);
    try {
      const settled = await command.mutateAsync(() => researchApi.deriveQuestion(projectId, gapId, {
        text: question, expectedVersion, expectedPlanVersion, clientKey,
      })) as { questionId: string };
      setQuestion("");
      setQuestionVersion(null);
      setDraftPlanVersion(null);
      setClientKey(crypto.randomUUID());
      setSettledQuestionId(settled.questionId);
    } catch (error) {
      if (isVersionConflict(error)) {
        void Promise.all([view.refetch(), plan.refetch()]);
      }
    }
  };
  const overview = <>
    {closed && <p className="research-notice" role="status">{t("A closure check found an answer. Revise this candidate before continuing.")}</p>}
    {gap.scope && <><h4>{t("Research scope")}</h4><p>{gap.scope}</p></>}{gap.assumptions && <><h4>{t("Assumptions and limitations")}</h4><p>{gap.assumptions}</p></>}
    {!!view.data.limitations?.length && <div className="research-notice"><h4>Hình thành từ hạn chế của tài liệu</h4>{view.data.limitations.map(item => <p key={item.id}>{item.statement} <span className="research-help">· {item.paperCount} bài báo cùng nêu</span></p>)}</div>}
    {["SUPPORTING", "COUNTER"].map(relation => <div key={relation}><h4>{t(relation === "SUPPORTING" ? "Supporting evidence" : "Counterevidence")}</h4>{evidence.filter(item => item.evidenceKind === relation).map(item => <div key={item.id} className="research-evidence-link">{mentor ? <strong>{item.sourceTitle}</strong> : <Link className="research-source-link" to={`/papers/${encodeURIComponent(item.paperId)}`}>{item.sourceTitle}</Link>}{item.excerpt && <p>{item.excerpt}</p>}<p>{item.explanation}</p>{item.claim && <p><strong>{t("AI interpretation")}: </strong>{item.claim}</p>}{item.methodology && <p>{t("Methods")}: {item.methodology}</p>}{item.limitations && <p>{t("Limitations")}: {item.limitations}</p>}<small>{t(item.reviewed ? "Pinned human-reviewed extraction" : item.discovery ? "AI extraction awaiting source review" : "Legacy extraction, human review not recorded")}</small>{item.sourceChanged && <p className="research-notice">{t("The source or extraction changed. Review and link the current accepted revision before using this candidate.")}</p>}</div>)}{!evidence.some(item => item.evidenceKind === relation) && <p className="research-help">{t(relation === "SUPPORTING" ? "No supporting extraction linked yet." : "No counterevidence linked. This does not mean none exists.")}</p>}</div>)}
    {!!view.data.relatedLiterature?.length && <details><summary>{t("Related literature")}</summary><p className="research-help">{t("Suggested sources are reading leads. They become reviewed evidence only after extraction and human acceptance.")}</p>{view.data.relatedLiterature.map(source => <p key={source.paperId}>{mentor ? <span>{source.title}</span> : <Link className="research-source-link" to={`/papers/${encodeURIComponent(source.paperId)}`}>{source.title}</Link>}{source.publicationYear ? ` · ${source.publicationYear}` : ""}</p>)}</details>}
    {!mentor && gap.analysisId && <CandidateDiscoveryResults projectId={projectId} analysisId={gap.analysisId} />}
  </>;
  const actions = canEdit ? <>
      <details ref={sectionRefs.link} className="research-step-details"><summary>{t("Link reviewed evidence")}</summary><label>{t("Accepted extraction")}<select value={evidenceId} onChange={e => { setLinkVersion(value => value ?? gap.version); setEvidenceId(e.target.value); setEvidenceVersion(accepted.data?.items.find(item => item.id === e.target.value)?.version ?? null); }}><option value="">{t("Choose evidence")}</option>{accepted.data?.items.map(item => <option key={item.id} value={item.id}>{item.claim}</option>)}</select></label><label>{t("Evidence relation")}<select value={kind} onChange={e => { setLinkVersion(value => value ?? gap.version); setKind(e.target.value); }}><option value="SUPPORTING">{t("Supporting evidence")}</option><option value="COUNTER">{t("Counterevidence")}</option></select></label><label>{t("Why this source supports or challenges the claim")}<textarea value={explanation} maxLength={5000} onChange={e => { setLinkVersion(value => value ?? gap.version); setExplanation(e.target.value); }} /></label><Button disabled={command.isPending || !evidenceId || explanation.trim().length < 3} onClick={() => void link()}>{t("Link evidence revision")}</Button>{accepted.isError && <WorkspaceError error={accepted.error} />}<p className="research-help"><Link to={`/projects/${projectId}?tab=papers&view=evidence`}>{t("Open evidence matrix")}</Link></p></details>
    <details ref={feasibilityDetails} id={feasibilityId} className="research-step-details"><summary>{t("Feasibility assessment")} <VerdictBadge verdict={feasibility?.verdict ?? null} /></summary><FeasibilityPanel projectId={projectId} kind="GAP" targetId={gap.id} readOnly={mentor || !canEdit} /></details>
    {closure}
      <details ref={sectionRefs.assess} className="research-step-details">
        <summary>{t("Record team assessment")}</summary>
        <div className="research-form">
          <label>{t("Assessment")}
            <select value={status} onChange={event => {
              setAssessmentVersion(version => version ?? gap.version);
              setStatus(event.target.value as GapAssessment);
            }}>
              {Object.entries(assessmentLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <label>{t("Assessment rationale")}
            <textarea value={rationale} maxLength={5000} onChange={event => {
              setAssessmentVersion(version => version ?? gap.version);
              setRationale(event.target.value);
            }} />
          </label>
          {supporting && awaitingReview.length > 0 && (
            <fieldset>
              <legend>{t("Confirm source evidence before supporting this candidate")}</legend>
              <p className="research-help">{t("Read the quotations and AI interpretations above. Confirm only sources you have checked against the original paper.")}</p>
              {awaitingReview.map(item => (
                <label key={item.id} className="gap-source-confirm">
                  <input type="checkbox" disabled={item.sourceChanged}
                    checked={confirmedSources.some(source => source.id === item.evidenceItemId && source.version === item.evidenceVersion)}
                    onChange={event => {
                      setAssessmentVersion(version => version ?? gap.version);
                      setConfirmedSources(current => event.target.checked && item.evidenceItemId && item.evidenceVersion
                        ? [...current, { id: item.evidenceItemId, version: item.evidenceVersion }]
                        : current.filter(source => source.id !== item.evidenceItemId));
                    }} />
                  <span>{t("I checked this source and its interpretation")}: {item.sourceTitle}</span>
                </label>
              ))}
            </fieldset>
          )}
          {supporting && feasibilityBlocker && (
            <div className="space-y-2">
              <p role="status" className="evidence-warning">{t(feasibilityBlocker)}</p>
              <Button type="button" size="sm" variant="outline" aria-controls={feasibilityId} onClick={showFeasibility}>
                {t("Open feasibility assessment")}
              </Button>
            </div>
          )}
          <Button disabled={assessmentBlocked} onClick={() => void assess()}>{t("Save team assessment")}</Button>
          {command.isError && commandArea === "assessment" && <WorkspaceError error={command.error} showBadRequest />}
        </div>
      </details>
      <details ref={sectionRefs.question} className="research-step-details">
        <summary>{t("Derive a research question")}</summary>
        <div className="research-form">
          {!closed && !teamSupportsGap && <p role="status" className="research-help">{t("Save team support before adding a question to the plan.")}</p>}
          <label>{t("Research question")}
            <Input value={question} maxLength={1000} onChange={event => changeQuestion(event.target.value)} />
          </label>
          {teamSupportsGap && !closed && staleQuestion && (
            <div className="space-y-2">
              <p role="status" className="evidence-warning">{t("The gap or plan changed while you were drafting. Review the latest versions before using this question.")}</p>
              <Button type="button" size="sm" variant="outline" disabled={command.isPending || planVersion === undefined} onClick={useCurrentQuestionVersions}>
                {t("Use current gap and plan versions")}
              </Button>
            </div>
          )}
          <Button disabled={questionBlocked} onClick={() => void derive()}>{t("Add question to research plan")}</Button>
          {command.isError && commandArea === "question" && <WorkspaceError error={command.error} showBadRequest />}
        </div>
      </details>
      <details ref={sectionRefs.revise} className="research-step-details"><summary>{t("Revise gap candidate")}</summary>{!edit ? <Button variant="outline" onClick={() => setEdit({ title: gap.title, description: gap.description, rationale: gap.rationale, scope: gap.scope ?? "", assumptions: gap.assumptions, suggestedResearchQuestion: gap.suggestedResearchQuestion ?? "", questionFacets: gap.questionFacets ?? {}, expectedVersion: gap.version })}>{t("Edit candidate")}</Button> : <div className="research-form">{([['title', 'Candidate title'], ['description', 'Gap claim'], ['rationale', 'Why the gap might exist'], ['scope', 'Research scope'], ['assumptions', 'Assumptions and limitations'], ['suggestedResearchQuestion', 'Research question']] as const).map(([key, label]) => <label key={key}>{t(label)}<textarea value={edit[key]} maxLength={key === "title" ? 200 : key === "suggestedResearchQuestion" ? 1000 : key === "assumptions" ? 5000 : key === "scope" ? 5010 : 10000} onChange={e => setEdit(value => value ? { ...value, [key]: e.target.value } : value)} /></label>)}
        <fieldset className="space-y-2"><legend>{t("PICOC facets (optional)")}</legend>
          <FacetInputs value={edit.questionFacets} onChange={questionFacets => setEdit(value => value ? { ...value, questionFacets } : value)} idPrefix={`project-gap-${gapId}`} disabled={command.isPending} />
        </fieldset>
        <Button disabled={command.isPending} onClick={async () => { setCommandArea("revise"); try { await command.mutateAsync(() => researchApi.reviseGap(projectId, gapId, { ...edit, expectedVersion: edit.expectedVersion ?? gap.version })); setEdit(null); } catch (error) { /* Keep the draft; after a conflict the next save uses the reloaded version. */ if (isVersionConflict(error)) setEdit(value => value ? { ...value, expectedVersion: null } : value); } }}>{t("Save candidate revision")}</Button>
        {command.isError && commandArea === "revise" && <WorkspaceError error={command.error} showBadRequest />}</div>}</details>
      <div className="research-actions"><Link className="research-source-link" to={`/projects/${projectId}?tab=chat&discussion=new&targetGap=${gapId}`}>{t("Request teammate review")}</Link><Link className="research-source-link" to={`/projects/${projectId}?tab=support&view=mentors&guidance=1&guidanceKind=GAP&guidanceResource=${gapId}`}>{t("Request mentor feedback")}</Link></div>
  </> : <>
    <details ref={feasibilityDetails} id={feasibilityId} className="research-step-details"><summary>{t("Feasibility assessment")} <VerdictBadge verdict={feasibility?.verdict ?? null} /></summary><FeasibilityPanel projectId={projectId} kind="GAP" targetId={gap.id} readOnly={mentor || !canEdit} /></details>
    {closure}
  </>;
  const historySection = <>
    {!!view.data.discussions?.length && <div><h4>{t("Team discussion")}</h4>{view.data.discussions.map(thread => <p key={thread.id}><Link to={`/projects/${projectId}?tab=chat&discussion=${thread.id}`}>{thread.title}</Link> · {t(thread.status === "RESOLVED" ? "Resolved" : "Open")}</p>)}</div>}
    {mentor ? <Button asChild size="sm" variant="outline"><Link to={`/projects/${projectId}?tab=chat&guidance=1&guidanceCompose=1&guidanceKind=GAP&guidanceResource=${gapId}`}>{t("mentorGuidance.title")}</Link></Button> : <MentorGapSharing projectId={projectId} gapId={gapId} />}
    {!!view.data.guidance?.length && <details><summary>{t("Mentor feedback on this candidate")}</summary>{view.data.guidance.map(item => <div key={item.id} className="research-history"><strong>{item.author} · v{item.gapVersion}</strong><small> · {t(item.attribution === "MENTOR" ? "Mentor" : "Project team")}</small><p>{item.note}</p></div>)}</details>}
    {!!questions.length && <><h4>{t("Questions derived from this candidate")}</h4>{questions.map(item => <p key={item.id}>{mentor ? <span>{item.text}</span> : <Link to={`/projects/${projectId}?tab=gaps&research=questions`}>{item.text}</Link>}{item.sourceGapVersion && <small> · v{item.sourceGapVersion}</small>}</p>)}</>}
    <details><summary>{t("Candidate revision history")}</summary>{view.data.history.map(row => <div key={row.id} className="research-history"><strong>v{row.version} · {String(row.snapshot.title ?? "")}</strong><p>{String(row.snapshot.assessmentRationale || row.snapshot.description || "")}</p><small>{row.createdAt}</small></div>)}</details>
    {history}
  </>;
  const settledNote = settledQuestionId && <div className="gap-question-settled" role="status">
    <strong>{t("Research question added to the plan.")}</strong>
    <p>{t("The project still has the title, introduction and scope it started with. Check that they match the question.")}</p>
    <div className="research-actions"><Link className="research-source-link" to={projectSectionHref(projectId, "plan", { question: settledQuestionId })}>{t("Review introduction and scope")}</Link><Link className="research-source-link" to={`/projects/${projectId}?tab=members&team=settings`}>{t("Review title and description")}</Link></div>
  </div>;
  if (layout === "stack") return <section className="research-gap-evaluation" data-no-i18n>
    {settledNote}
    {mentor && <><h3>{gap.title}</h3><p>{gap.description}</p><p className="research-help">{gap.rationale}</p></>}<h3>{t("Team evaluation")}</h3><p className="research-help">{t("A team-supported candidate is a research direction, not scientific proof. Search for contradictory studies before drawing conclusions.")}</p><span className="research-state">{t(assessmentLabels[gap.assessmentStatus])} · v{gap.version}</span>{gap.assessmentRationale && <p>{gap.assessmentRationale}</p>}
    {overview}{actions}{historySection}
    {command.isError && commandArea === null && <WorkspaceError error={command.error} />}
  </section>;
  return <section className="research-gap-evaluation research-gap-tabbed" data-no-i18n>
    {settledNote}
    {canEdit && !closed && gap.assessmentStatus !== "REJECTED" && (supportingLinked || sourceCandidates.length > 0) && !questions.length && feasibility?.verdict !== "NOT_FEASIBLE"
      ? <QuickAdopt projectId={projectId} gapId={gapId} suggestedQuestion={gap.suggestedResearchQuestion ?? ""} needsFeasibility={!feasibilityDone} supported={teamSupportsGap}
          evidence={evidence.filter(item => item.evidenceKind === "SUPPORTING")} pending={awaitingReview} sourceCandidates={sourceCandidates} command={command} active={commandArea === "adopt"} onStart={() => setCommandArea("adopt")} onSettled={setSettledQuestionId} onDetails={() => setActiveTab("actions")} />
      : <GapProgress steps={progressSteps} next={nextStep} canEdit={canEdit} onGo={goTo} assessment={t(assessmentLabels[gap.assessmentStatus])} version={gap.version} />}
    <div className="research-views gap-drawer-tabs" role="tablist" aria-label={t("Candidate sections")}>
      {DRAWER_TABS.map(([key, label]) => <button key={key} type="button" role="tab" id={`${tabsId}-${key}`} aria-controls={`${tabsId}-panel`} aria-selected={activeTab === key} aria-current={activeTab === key ? "page" : undefined} onClick={() => setActiveTab(key)}>{t(label)}</button>)}
    </div>
    <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${activeTab}`} className="gap-drawer-panel">
      {activeTab === "overview" && <>{intro}{gap.assessmentRationale && <div className="gap-assessment-note"><h4>{t("Team assessment rationale")}</h4><p>{gap.assessmentRationale}</p></div>}{overview}</>}
      {activeTab === "actions" && <><p className="research-help">{t("A team-supported candidate is a research direction, not scientific proof. Search for contradictory studies before drawing conclusions.")}</p>{actions}</>}
      {activeTab === "history" && historySection}
    </div>
    {command.isError && commandArea === null && <WorkspaceError error={command.error} />}
  </section>;

}

function CandidateDiscoveryResults({ projectId, analysisId }: { projectId: string; analysisId: string }) {
  const { t } = useI18n(), [open, setOpen] = useState(false);
  const analysis = useGapAnalysisStatus(open ? analysisId : null);
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>{t("Analysis results and source evidence")}</summary>{open && (analysis.isLoading ? <WorkspaceLoading /> : analysis.isError ? <WorkspaceError error={analysis.error} retry={() => void analysis.refetch()} /> : analysis.data?.discovery ? <DiscoveryResults projectId={projectId} result={analysis.data.discovery} /> : <p className="research-help">{t("This candidate predates the combined analysis. Review its linked evidence below.")}</p>)}</details>;
}

type GapEvidenceRow = { id: string; sourceTitle: string; claim?: string; excerpt: string | null; evidenceItemId: string | null; evidenceVersion?: number; sourceChanged: boolean };

/**
 * The short path through a candidate: read the AI-linked evidence, then one click records the team's quick
 * feasibility judgement, its support (confirming the discovery evidence shown) and the research question.
 * Each step is still saved as its own revision; the Evaluate tab keeps the detailed forms.
 */
/**
 * Up to three extractions from the papers an imported opportunity was built on: at most one per paper, verified
 * ones first, then findings. Rejected extractions and ones whose source changed are never offered.
 */
export function pickSourceEvidence(items: ProjectEvidence[], paperIds: string[]): ProjectEvidence[] {
  const rank = (item: ProjectEvidence) => (item.reviewState === "ACCEPTED" ? 0 : 2) + (item.evidenceKind === "FINDING" ? 0 : 1);
  const usable = items.filter(item => paperIds.includes(item.paperId) && item.reviewState !== "REJECTED" && !item.sourceNeedsReview && item.claim.trim())
    .sort((a, b) => rank(a) - rank(b));
  const seen = new Set<string>();
  return usable.filter(item => !seen.has(item.paperId) && seen.add(item.paperId)).slice(0, 3);
}

function QuickAdopt({ projectId, gapId, suggestedQuestion, needsFeasibility, supported, evidence, pending, sourceCandidates = [], command, active, onStart, onSettled, onDetails }: {
  projectId: string; gapId: string; suggestedQuestion: string; needsFeasibility: boolean; supported: boolean;
  evidence: GapEvidenceRow[]; pending: GapEvidenceRow[]; sourceCandidates?: ProjectEvidence[];
  command: ReturnType<typeof useResearchCommand>; active: boolean; onStart: () => void; onSettled: (questionId: string) => void; onDetails: () => void;
}) {
  const { t } = useI18n();
  const [question, setQuestion] = useState(suggestedQuestion);
  const [feasible, setFeasible] = useState<"FEASIBLE" | "CONDITIONAL">("FEASIBLE");
  const [clientKey] = useState(() => crypto.randomUUID());
  useUnsavedWorkspace(question.trim() !== suggestedQuestion.trim());
  const adopt = async () => {
    onStart();
    try {
      const settled = await command.mutateAsync(async () => {
        // An imported opportunity has no linked evidence yet: confirm the source extractions shown and link them.
        for (const item of sourceCandidates) {
          const reviewed = item.reviewState === "ACCEPTED" ? item
            : await researchApi.reviewEvidence(projectId, item.id, { expectedVersion: item.version, state: "ACCEPTED", rationale: "Checked against the source while adopting the research gap.", sourceConfirmed: true }) as ProjectEvidence;
          const current = await researchApi.gap(projectId, gapId);
          await researchApi.linkEvidence(projectId, gapId, { evidenceItemId: item.id, expectedEvidenceVersion: reviewed.version ?? item.version + 1, expectedVersion: current.gap.version, kind: "SUPPORTING", explanation: "A source paper of this research opportunity reports it." });
        }
        if (needsFeasibility) {
          // A quick, labelled team judgement: 4/5 on every dimension is "feasible", 3/5 "feasible once scoped down".
          const score = feasible === "FEASIBLE" ? 4 : 3;
          await researchApi.saveFeasibility(projectId, "GAP", gapId, { dataAvailability: score, expertise: score, resources: score, timeline: score, risk: score, notes: feasible === "FEASIBLE" ? "Quick team assessment: feasible." : "Quick team assessment: feasible once the scope is narrowed." });
        }
        if (!supported) {
          const current = await researchApi.gap(projectId, gapId);
          const reviewedEvidence = pending.filter(item => item.evidenceItemId && item.evidenceVersion && !item.sourceChanged).map(item => ({ id: item.evidenceItemId!, version: item.evidenceVersion! }));
          await researchApi.assessGap(projectId, gapId, { status: "TEAM_SUPPORTED", rationale: "The team checked the linked source evidence and supports this research direction.", expectedVersion: current.gap.version, ...(reviewedEvidence.length ? { reviewedEvidence } : {}) });
        }
        const [current, plan] = await Promise.all([researchApi.gap(projectId, gapId), workspaceApi.plan(projectId)]);
        return researchApi.deriveQuestion(projectId, gapId, { text: question.trim(), expectedVersion: current.gap.version, expectedPlanVersion: plan.version, clientKey });
      }) as { questionId: string };
      onSettled(settled.questionId);
    } catch { /* The error is shown below; finished steps stay saved, so a retry continues from the next one. */ }
  };
  return <div className="gap-quick-adopt">
    <h4>{t("Adopt this gap as a research direction")}</h4>
    {evidence.length > 0 && <>
      <p className="research-help">{t("Supporting evidence. Read it before adopting:")}</p>
      <ul className="gap-quick-evidence">{evidence.slice(0, 5).map(item => <li key={item.id}><strong>{item.sourceTitle}</strong>{(item.excerpt || item.claim) && <span>{item.excerpt || item.claim}</span>}</li>)}</ul>
    </>}
    {sourceCandidates.length > 0 && <>
      <p className="research-help">{t("Extractions from the papers this idea came from. Adopting confirms them against their sources and links them as supporting evidence:")}</p>
      <ul className="gap-quick-evidence">{sourceCandidates.map(item => <li key={item.id}><strong>{item.sourceTitle}</strong><span>{item.quotation || item.claim}</span></li>)}</ul>
    </>}
    {needsFeasibility && <fieldset className="gap-quick-choice"><legend>{t("Can the team realistically study it?")}</legend>
      <label><input type="radio" name={`feasible-${gapId}`} checked={feasible === "FEASIBLE"} onChange={() => setFeasible("FEASIBLE")} /> {t("Feasible")}</label>
      <label><input type="radio" name={`feasible-${gapId}`} checked={feasible === "CONDITIONAL"} onChange={() => setFeasible("CONDITIONAL")} /> {t("Feasible once the scope is narrowed")}</label>
    </fieldset>}
    <label className="gap-quick-question">{t("Research question")}
      <textarea rows={2} maxLength={1000} value={question} onChange={event => setQuestion(event.target.value)} />
    </label>
    <div className="research-actions">
      <Button type="button" disabled={command.isPending || question.trim().length < 3} onClick={() => void adopt()}><Check className="h-4 w-4" aria-hidden="true" />{t(command.isPending && active ? "Saving…" : "Support and add to research plan")}</Button>
      <Button type="button" variant="ghost" onClick={onDetails}>{t("Assess step by step")}</Button>
    </div>
    {command.isError && active && <WorkspaceError error={command.error} showBadRequest />}
  </div>;
}

type GapProgressStep = { key: GapSectionKey; label: string; done: boolean };

function GapProgress({ steps, next, canEdit, onGo, assessment, version }: { steps: GapProgressStep[]; next: GapNextStep; canEdit: boolean; onGo: (key: GapSectionKey) => void; assessment: string; version: number }) {
  const { t } = useI18n();
  return <div className="gap-progress" aria-label={t("Candidate progress")}>
    <div className="gap-progress-head"><span className="research-state">{assessment} · v{version}</span></div>
    <ol className="gap-progress-steps">
      {steps.map((step, index) => <li key={step.key} data-done={step.done || undefined} data-current={next.key === step.key || undefined}>
        <span className="gap-progress-dot" aria-hidden="true">{step.done ? <Check size={12} /> : index + 1}</span>
        <span>{t(step.label)}</span>
        <span className="sr-only">{step.done ? t("Done") : t("Not done")}</span>
      </li>)}
    </ol>
    <div className="gap-next-step">
      <div><strong>{t(next.key === "done" ? "Done" : "Next step")}: {t(next.label)}</strong><p className="research-help">{t(next.hint)}</p></div>
      {canEdit && next.key !== "done" && <Button type="button" size="sm" onClick={() => onGo(next.key as GapSectionKey)}>{t(next.label)}<ChevronRight size={15} aria-hidden="true" /></Button>}
    </div>
  </div>;
}
