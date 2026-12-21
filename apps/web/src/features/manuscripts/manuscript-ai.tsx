import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowUpRight, BookOpen, Check, FileCode2, X } from "lucide-react";
import { MANUSCRIPT_AI_ACTIONS, MANUSCRIPT_AI_SECTION_INTENTS, type ManuscriptAiAction, type ManuscriptAiInput, type ManuscriptAiRun, type ManuscriptAiResult, type ManuscriptAiSectionIntent, type ManuscriptResearchSourceEvidence } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "./manuscripts.api";
import type { AiSelection } from "./ai-selection";
import { latexErrorHint } from "./manuscript-pdf";
import { buildRepairDiffHunks, composeSelectedHunks } from "./latex-repair-diff";

export interface ManuscriptCompileErrorItem {
  path: string;
  line: number;
  message: string;
}

export interface ManuscriptAiCaptureResult {
  target: AiSelection;
  input: Pick<ManuscriptAiInput, "fileId" | "from" | "to" | "original" | "sourceSequence">;
  startLine?: number;
  endLine?: number;
  windowed?: boolean;
}

function assistErrorMessage(cause: unknown, t: (key: string) => string): string {
  const err = cause as { response?: { status?: number; data?: { error?: { message?: string }; message?: string } } };
  const status = err?.response?.status;
  const serverMessage = err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "";
  if (/Source revision changed|Wait for source synchronization|Regenerate only a completed proposal/i.test(serverMessage)) {
    return t("The source changed. Select the passage again and send a new request.");
  }
  if (status === 429) return t("Too many AI requests. Please wait a moment and try again.");
  if (/Wait for your current writing suggestions/i.test(serverMessage)) {
    return t("Previous AI requests are still queued or running. Wait for them to finish (or check that the AI worker is running) and try again.");
  }
  if (/External AI processing is disabled/i.test(serverMessage)) {
    return t("AI assistance is disabled by this project's security policy.");
  }
  if (/AI queue unavailable/i.test(serverMessage)) {
    return t("The AI queue service is temporarily unavailable. Please try again shortly.");
  }
  if (/Choose a LaTeX file/i.test(serverMessage)) {
    return t("Open a .tex file to use LaTeX AI assistance.");
  }
  if (/Select source text first/i.test(serverMessage)) {
    return t("Select a passage in the editor first.");
  }
  if (/Selected evidence changed|no longer eligible|needs re-verification|human-verified evidence/i.test(serverMessage)) {
    return serverMessage;
  }
  return t("Could not request AI assistance. Wait for saved source and try again.");
}

const writingFailures = new Set([
  "AI request timed out. Please try again.",
  "The research context changed. Check your selected sources and try again.",
  "The suggestion did not pass source or evidence checks. Add details or select a shorter passage.",
  "AI returned an incomplete or invalid response. Try a shorter passage.",
  "The suggestion could not preserve the LaTeX or evidence. Your source is unchanged. Select the paragraph itself or add more context.",
  "The AI response was incomplete or unreadable. Your source is unchanged. Try again.",
  "Too many AI requests. Please wait a moment and try again.",
  "AI is temporarily unavailable. Please try again later.",
  "Check your manuscript access and the project's AI policy.",
]);
const outlineQuestions = new Set([
  "Add your observed results in Additional direction, or ask for an outline.",
  "In Additional direction, describe your data and how you will analyze it, or ask for an outline.",
]);
const commentHint = "Move the cursor to the end of the comment or to a new line before continuing.";
const expansionHints = new Set([
  "There is no paragraph to expand. Select existing prose or use Continue writing with a few notes.",
  "This selection contains only LaTeX structure. Select a paragraph to expand, or use Explain LaTeX for these commands.",
]);

function runErrorMessage(run: ManuscriptAiRun | null, t: (key: string) => string): string {
  if (run?.status !== "failed") return "";
  if (run.error === "Source changed during AI processing.") return t("The source changed. Select the passage again and send a new request.");
  if (run.error && writingFailures.has(run.error)) return t(run.error);
  return t("Writing assistance failed. Your source is unchanged.");
}

const labels: Record<ManuscriptAiAction, string> = { improve: "Improve academic writing", continue: "Continue writing", rewrite: "Rewrite", expand: "Expand", shorten: "Shorten", grammar: "Fix grammar", translate: "Translate", repair: "Find and fix LaTeX errors", explain: "Explain LaTeX", citations: "Find citations", custom: "Custom instruction" };
const sectionIntentLabels: Record<ManuscriptAiSectionIntent, { vi: string; en: string }> = {
  introduction: { vi: "Giới thiệu (Introduction)", en: "Introduction" },
  related_work: { vi: "Nghiên cứu liên quan (Related Work)", en: "Related Work" },
  methodology: { vi: "Phương pháp (Methodology — chỉ tham khảo)", en: "Methodology (reference only)" },
  discussion: { vi: "Thảo luận (Discussion)", en: "Discussion" },
  custom: { vi: "Tùy chỉnh", en: "Custom" },
};
const translationLanguages = ["Vietnamese", "English", "Japanese", "Korean", "Simplified Chinese", "French", "German", "Spanish", "Portuguese", "Thai"] as const;

export function ManuscriptAi({
  project,
  manuscript,
  filename,
  activeFileId,
  unavailableReason,
  onOpenSource,
  selectionLength,
  canWrite,
  capture,
  apply,
  onAccepted,
  repairRequest = 0,
  repairAnchorLine,
  compileErrors = [],
  onNavigateLine,
  onCompile,
  canCompile = false,
  repairCompiled = false,
  sourceVersion,
  selectedEvidence = [],
  onRemoveEvidence,
  onClearEvidence,
  onOpenResearchSources,
}: {
  project: string;
  manuscript: string;
  filename: string;
  activeFileId?: string;
  unavailableReason?: string;
  onOpenSource?: () => void;
  selectionLength: number;
  canWrite: boolean;
  capture: (wholeFileIfEmpty?: boolean, anchorLine?: number) => ManuscriptAiCaptureResult;
  apply: (target: AiSelection, text: string, mode: "insert" | "replace", paperId?: string, sources?: ManuscriptAiResult["citations"], preserveReferences?: boolean) => Promise<void>;
  onAccepted?: (runId: string, fileId: string, paperId?: string) => Promise<void>;
  repairRequest?: number;
  repairAnchorLine?: number;
  compileErrors?: ManuscriptCompileErrorItem[];
  onNavigateLine?: (path: string, line: number) => void;
  onCompile?: () => void;
  canCompile?: boolean;
  repairCompiled?: boolean;
  sourceVersion?: number;
  selectedEvidence?: ManuscriptResearchSourceEvidence[];
  onRemoveEvidence?: (evidenceId: string) => void;
  onClearEvidence?: () => void;
  onOpenResearchSources?: () => void;
}) {
  const { t, language: uiLanguage } = useI18n();
  const isVi = uiLanguage === "vi";
  const [action, setAction] = useState<ManuscriptAiAction>("improve"), [instruction, setInstruction] = useState("");
  const instructionRef = useRef<HTMLTextAreaElement>(null);
  const [sectionIntent, setSectionIntent] = useState<ManuscriptAiSectionIntent | "">("");
  const [languageChoice, setLanguageChoice] = useState("English"), [customLanguage, setCustomLanguage] = useState("");
  const language = languageChoice === "other" ? customLanguage.trim() : languageChoice;
  const [run, setRun] = useState<ManuscriptAiRun | null>(null);
  const [target, setTarget] = useState<AiSelection | null>(null);
  const [targetMeta, setTargetMeta] = useState<{ startLine: number; endLine?: number; windowed: boolean }>({ startLine: 1, windowed: false });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [applied, setApplied] = useState(false);
  const [inserted, setInserted] = useState<string[]>([]);
  const [selectedHunkIds, setSelectedHunkIds] = useState<string[]>([]);
  const [showFullSource, setShowFullSource] = useState(false);
  const alive = useRef(true), operating = useRef(false), accepted = useRef(false), insertedIds = useRef(new Set<string>());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (repairRequest) setAction("repair"); }, [repairRequest]);
  const query = useQuery({
    queryKey: ["manuscript-ai", project, manuscript, run?.id],
    queryFn: () => manuscriptsApi.aiRun(project, manuscript, run!.id),
    enabled: Boolean(run),
    retry: (failures, cause) => {
      const status = (cause as { response?: { status?: number } }).response?.status;
      return failures < 2 && (!status || status === 408 || status >= 500);
    },
    retryDelay: attempt => 500 * 2 ** attempt,
    refetchInterval: q => !q.state.error && ["queued", "running"].includes(q.state.data?.status ?? run?.status ?? "") ? 1500 : false,
  });
  const current = query.data ?? run;
  const failure = error || (query.error ? t("Could not load the suggestion. Try again.") : runErrorMessage(current, t));
  const waiting = (busy && current?.status !== "completed") || Boolean(current && ["queued", "running"].includes(current.status));
  const otherFile = Boolean(target && activeFileId !== undefined && target.fileId !== activeFileId);
  const canUseResult = canWrite && !otherFile && current?.status === "completed" && target?.fileId === current.input?.fileId
    && (!current.result?.scope || current.result.scope.fileId === target?.fileId);
  const result = current?.status === "completed" ? current.result : null;
  const outlineQuestion = result?.needsContext && outlineQuestions.has(result.explanation);
  const expansionHint = result?.needsContext && expansionHints.has(result.explanation);
  const hasAccepted = applied || inserted.length > 0;
  const repairing = current?.input?.action === "repair";
  const repairChanged = Boolean(repairing && result?.text && result.text.replace(/\r\n/g, "\n").trim() !== current?.input.original.replace(/\r\n/g, "\n").trim());
  const compiledReport = repairing && ["COMPILED", "WARNINGS"].includes(result?.repair?.outcome ?? "");
  const repairStale = repairing && result?.repair && sourceVersion !== undefined && result.repair.sourceVersion !== sourceVersion;
  const needsSelection = !["continue", "explain", "custom", "repair"].includes(action);
  const explainOnly = !/\.tex$/i.test(filename) && action !== "explain";
  const requestHint = !canWrite ? unavailableReason ?? t("Wait for synchronization")
    : explainOnly ? t("Only Explain LaTeX is available here. Open a .tex file to edit.")
    : selectionLength > 12000 ? t("Select up to 12,000 characters per request.")
    : needsSelection && !selectionLength ? t("Select a passage in the editor first.")
    : "";
  const canRequest = canWrite && !requestHint && (action !== "custom" || Boolean(instruction.trim())) && (action !== "translate" || Boolean(language));
  const insertable = Boolean(result?.text.trim() && !result.needsContext && !/^\s*```|```\s*$/.test(result.text) && !["explain", "citations"].includes(current!.input.action) && (!result.scope || result.scope.fileId === current!.input.fileId));

  const diffHunks = useMemo(() => {
    if (!repairing || !repairChanged || compiledReport || !target || !result?.text) return [];
    return buildRepairDiffHunks(target.original, result.text, targetMeta.startLine, 2);
  }, [repairing, repairChanged, compiledReport, target, result?.text, targetMeta.startLine]);

  const diffKey = `${current?.id ?? ""}:${diffHunks.map(h => h.id).join(",")}`;
  useEffect(() => {
    setSelectedHunkIds(diffHunks.map(h => h.id));
    setShowFullSource(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diffKey]);

  const selectedSet = useMemo(() => new Set(selectedHunkIds), [selectedHunkIds]);
  const selectedHunkCount = diffHunks.filter(h => selectedSet.has(h.id)).length;
  const allHunksSelected = diffHunks.length > 0 && selectedHunkCount === diffHunks.length;
  const totalRemoved = diffHunks.reduce((sum, h) => sum + h.removedCount, 0);
  const totalAdded = diffHunks.reduce((sum, h) => sum + h.addedCount, 0);
  const repairFilePath = result?.scope?.path ?? filename;

  const toggleHunk = (id: string) => {
    setSelectedHunkIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };
  const toggleAllHunks = () => {
    setSelectedHunkIds(allHunksSelected ? [] : diffHunks.map(h => h.id));
  };

  const submit = async (regenerate = false) => {
    if (operating.current || waiting || (!regenerate && !canRequest)) return;
    if (regenerate && (!canUseResult || !current || !target || !result || hasAccepted)) return;
    operating.current = true;
    setError(""); setBusy(true);
    try {
      const selected: ManuscriptAiCaptureResult = regenerate
        ? { target: target!, input: current!.input, startLine: targetMeta.startLine, endLine: targetMeta.endLine, windowed: targetMeta.windowed }
        : repairAnchorLine !== undefined && action === "repair"
          ? capture(true, repairAnchorLine)
          : capture(action === "repair");
      if (selected.input.original.length > 12000) { setError(t("This file is too long for one AI request. Select the section around the error and try again.")); return; }
      if (!regenerate && (needsSelection || action === "repair") && !selected.input.original.trim()) {
        setError(t("Select a passage containing text, not just spaces or blank lines."));
        return;
      }
      const selectedPayload =
        !["repair", "grammar", "translate"].includes(action) && selectedEvidence.length > 0
          ? selectedEvidence.map(item => ({ evidenceId: item.id, expectedVersion: item.version }))
          : undefined;
      const request = regenerate
        ? { ...current!.input, regenerateOf: current!.id }
        : {
            ...selected.input,
            action,
            instruction,
            language: language || "English",
            ...(selectedPayload ? { selectedEvidence: selectedPayload } : {}),
            ...(sectionIntent && !["repair", "grammar", "translate"].includes(action) ? { sectionIntent } : {}),
          };
      const created = await manuscriptsApi.assist(project, manuscript, request);
      if (alive.current) {
        setRun(created);
        setTarget(selected.target);
        setTargetMeta({ startLine: selected.startLine ?? 1, endLine: selected.endLine, windowed: Boolean(selected.windowed) });
        setApplied(false);
        setInserted([]);
        accepted.current = false;
        insertedIds.current.clear();
      }
    } catch (cause) { if (alive.current) setError(assistErrorMessage(cause, t)); }
    finally { operating.current = false; if (alive.current) setBusy(false); }
  };

  const accept = async (mode: "insert" | "replace", paperId?: string) => {
    if (!target || !result || !canUseResult || operating.current || accepted.current || (!paperId && !insertable) || (repairing && (!repairChanged || compiledReport || (diffHunks.length > 0 && selectedHunkCount === 0))) || (paperId && (insertedIds.current.has(paperId) || !result.citations.some(source => source.id === paperId)))) return;
    operating.current = true;
    setBusy(true); setError("");
    try {
      if (paperId) {
        await apply(target, result.text, mode, paperId);
      } else if (repairing) {
        const finalText = diffHunks.length > 0
          ? composeSelectedHunks(target.original, result.text, selectedSet)
          : result.text;
        await apply(target, finalText, "replace", undefined, [], true);
      } else {
        await apply(target, result.text, mode, undefined, result.citations);
      }
      if (paperId) { insertedIds.current.add(paperId); if (alive.current) setInserted([...insertedIds.current]); }
      else { accepted.current = true; if (alive.current) setApplied(true); }
      if (onAccepted && current) {
        try { await onAccepted(current.id, target.fileId, paperId); }
        catch { if (alive.current) setError(t("The edit was applied, but its AI acceptance record could not be saved. Disclose this use in the Research Integrity Center.")); }
      }
    }
    catch { if (alive.current) setError(t("The source or permissions changed. Open the original file and request a new suggestion.")); }
    finally { operating.current = false; if (alive.current) setBusy(false); }
  };

  const reject = async () => {
    if (operating.current) return;
    operating.current = true; setBusy(true);
    try {
      if (current && ["queued", "running"].includes(current.status)) await manuscriptsApi.cancelAi(project, manuscript, current.id);
      if (alive.current) { setRun(null); setTarget(null); setError(""); setApplied(false); setInserted([]); accepted.current = false; insertedIds.current.clear(); }
    } catch { if (alive.current) setError(t("Could not cancel AI assistance. Try again.")); }
    finally { operating.current = false; if (alive.current) setBusy(false); }
  };

  return <section className="writing-ai" aria-label={t("AI Assistant")}>
    <div className="writing-ai-intro"><h2>{t(action === "repair" ? "LaTeX error assistant" : "Writing assistant")}</h2><p>{t(action === "repair" ? "Inspect the source and compiler log, review the proposed fix, then compile again to verify." : "Use your manuscript and project sources. Review every suggestion before applying it.")}</p></div>

    {action === "repair" && compileErrors.length > 0 ? (
      <section className="writing-ai-diagnostics" aria-label={t("Detected PDF build errors")}>
        <div className="writing-ai-diagnostics-head">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />
          <strong>{t("Detected PDF build errors ({{count}})", { count: compileErrors.length })}</strong>
        </div>
        <ul className="writing-ai-diagnostics-list">
          {compileErrors.slice(0, 6).map((err, index) => {
            const hint = latexErrorHint(err.message);
            return (
              <li key={`${err.path}:${err.line}:${index}`}>
                <button
                  type="button"
                  className="writing-ai-diagnostic-item"
                  onClick={() => onNavigateLine?.(err.path, err.line)}
                  disabled={!onNavigateLine}
                >
                  <span className="writing-ai-diagnostic-loc">
                    <code>{err.path}:{err.line}</code>
                    {onNavigateLine ? <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
                  </span>
                  <span className="writing-ai-diagnostic-msg">{err.message}</span>
                  {hint ? <small className="writing-ai-diagnostic-hint">{t(hint)}</small> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    ) : null}

    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <p className="writing-ai-target"><strong>{filename}</strong><span>{selectionLength ? t("{{count}} characters selected", { count: selectionLength }) : t("At the cursor")}</span></p>
      <label>{t("Writing action")}<select value={action} disabled={waiting} onChange={e => setAction(e.target.value as ManuscriptAiAction)}>{MANUSCRIPT_AI_ACTIONS.map(a => <option key={a} value={a}>{t(labels[a])}</option>)}</select></label>
      {!["repair", "grammar", "translate", "explain"].includes(action) && (
        <label>
          {isVi ? "Mục đích phần viết (tùy chọn)" : "Section purpose (optional)"}
          <select
            value={sectionIntent}
            disabled={waiting}
            onChange={e => setSectionIntent(e.target.value as ManuscriptAiSectionIntent | "")}
          >
            <option value="">{isVi ? "Mặc định" : "Default"}</option>
            {MANUSCRIPT_AI_SECTION_INTENTS.map(intent => (
              <option key={intent} value={intent}>
                {isVi ? sectionIntentLabels[intent].vi : sectionIntentLabels[intent].en}
              </option>
            ))}
          </select>
        </label>
      )}
      {!["repair", "grammar", "translate"].includes(action) && (
        <div className="rounded-md border border-border/80 bg-muted/25 p-2.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              {isVi
                ? `Minh chứng làm ngữ cảnh (${selectedEvidence.length}/10)`
                : `Selected verified evidence (${selectedEvidence.length}/10)`}
            </span>
            <div className="flex items-center gap-1.5">
              {selectedEvidence.length > 0 && onClearEvidence && (
                <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground underline" onClick={onClearEvidence}>
                  {isVi ? "Bỏ tất cả" : "Clear"}
                </button>
              )}
              {onOpenResearchSources && (
                <button type="button" className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline" onClick={onOpenResearchSources}>
                  <BookOpen className="h-3 w-3" aria-hidden="true" />
                  <span>{isVi ? "Chọn từ Nguồn nghiên cứu" : "Pick from Research Sources"}</span>
                </button>
              )}
            </div>
          </div>
          {selectedEvidence.length > 0 ? (
            <ul className="space-y-1">
              {selectedEvidence.map(item => (
                <li key={item.id} className="flex items-start justify-between gap-2 rounded bg-background px-2 py-1 border border-border/60">
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] text-primary">{item.citationKey || item.paperTitle.slice(0, 24)}</span>
                    <span className="text-[10px] text-muted-foreground"> · v{item.version}</span>
                    <p className="truncate text-[11px] text-foreground">{item.claim}</p>
                  </div>
                  {onRemoveEvidence && (
                    <button
                      type="button"
                      className="shrink-0 p-0.5 text-muted-foreground hover:text-foreground"
                      aria-label={isVi ? "Bỏ chọn minh chứng" : "Remove selected evidence"}
                      onClick={() => onRemoveEvidence(item.id)}
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {isVi
                ? "Tùy chọn: chọn các minh chứng đã kiểm chứng để AI bám sát khi viết Related Work, Introduction hoặc Discussion."
                : "Optional: attach verified project evidence to ground Related Work, Introduction, or Discussion drafts."}
            </p>
          )}
        </div>
      )}
      {action === "repair" ? <p className="writing-small">{t(selectionLength ? "Checks the selected source. The rest of the file is kept as context." : "Checks the entire open file (or auto-focuses around the error line for long files). Up to 12,000 characters per request.")}</p> : null}
      {action === "translate" ? <>
        <label>{t("Translate to")}<select value={languageChoice} disabled={waiting} onChange={e => setLanguageChoice(e.target.value)}>{translationLanguages.map(name => <option key={name} value={name}>{t(name)}</option>)}<option value="other">{t("Other language…")}</option></select></label>
        {languageChoice === "other" ? <label>{t("Language name")}<input value={customLanguage} maxLength={60} disabled={waiting} onChange={e => setCustomLanguage(e.target.value)} placeholder={t("Enter the target language")} required /></label> : null}
      </> : null}
      <label>{t(action === "custom" ? "Your instruction" : "Additional direction (optional)")}<textarea ref={instructionRef} value={instruction} maxLength={2000} rows={3} disabled={waiting} required={action === "custom"} placeholder={t("For example: preserve the claim and make the argument clearer.")} onChange={e => setInstruction(e.target.value)} /></label>
      {requestHint ? <p role="status" className="writing-small">{requestHint}</p> : null}
      {!canWrite && onOpenSource ? <Button type="button" size="sm" variant="outline" onClick={onOpenSource}>{t("Open source")}</Button> : null}
      {canWrite && explainOnly ? <Button type="button" size="sm" variant="outline" onClick={() => setAction("explain")} disabled={waiting}>{t("Explain LaTeX")}</Button> : null}
      <Button size="sm" disabled={!canRequest || waiting || busy}>{waiting && !query.error ? t("Preparing suggestion…") : t(action === "repair" ? "Analyze LaTeX errors" : "Ask AI")}</Button>
    </form>
    {waiting && !query.error ? <p role="status">{t("Reading permitted project context and preparing a suggestion…")}</p> : null}
    {failure ? <p role="alert" className="writing-error">{failure}</p> : null}
    {query.error ? <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{t("Try again")}</Button> : null}
    {result && target ? <div className="writing-ai-result" aria-live="polite">
      <h3>{t(repairing && !repairChanged ? "LaTeX check result" : "Suggestion")} · {t(labels[current!.input.action])}</h3>
      {result.scope ? <p className="writing-small">
        <strong>{result.scope.path}</strong> · {t("Source file revision {{version}}", { version: result.scope.sourceSequence })}
        {" · "}{targetMeta.endLine && targetMeta.endLine !== targetMeta.startLine
          ? t("Lines {{start}}–{{end}}", { start: targetMeta.startLine, end: targetMeta.endLine })
          : t("Line {{line}}", { line: targetMeta.startLine })}
      </p> : null}
      {otherFile ? <p role="status" className="writing-small">{t("Open the original file to use this suggestion, or send a new request for the current file.")}</p> : null}
      {result.needsContext && !expansionHint ? <p role="status">{t("More research context is needed before proposing an edit.")}</p> : null}
      {!compiledReport && !result.needsContext && !insertable && !["explain", "citations"].includes(current!.input.action) ? <p role="alert" className="writing-error">{t("AI returned no valid editable source. Regenerate or reject this proposal.")}</p> : null}
      {compiledReport ? <p role="status">{t(result.repair?.outcome === "WARNINGS" ? "PDF compiled successfully; warnings remain." : "PDF compiled successfully. No source fix is needed.")}</p> : null}
      {compiledReport ? <p className="writing-small">{t("To check a specific issue, describe it in the instruction and run the check again.")}</p> : null}
      {repairing && result.repair ? <p className="writing-small">{t("Checked source revision {{version}}", { version: result.repair.sourceVersion })}</p> : null}
      {repairStale ? <p className="writing-small">{t("Source changed since this check. Request a new check for the current source.")}</p> : null}
      <p className="writing-ai-explanation" role={expansionHint ? "status" : undefined}>{outlineQuestion || expansionHint || result.explanation === commentHint ? t(result.explanation) : result.explanation}</p>
      {outlineQuestion && canUseResult && action === "continue" && !instruction.trim() ? (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
          setInstruction(t("Draft an outline for this section. Leave placeholders for missing details and do not invent data or findings."));
          instructionRef.current?.focus();
        }}>{t("Use outline prompt")}</Button>
      ) : null}

      {compiledReport ? (
        result.warnings.length ? <details><summary>{t("Compiler warnings (not blocking PDF)")}</summary>{result.warnings.map((warning, index) => <pre key={index}>{warning}</pre>)}</details> : null
      ) : !result.needsContext && current?.input.action !== "citations" && current?.input.action !== "explain" && (!repairing || repairChanged) ? (
        repairing && diffHunks.length > 0 ? (
          <div className="writing-ai-comparison writing-ai-repair-diff" aria-label={t("Proposed diff")}>
            <div className="writing-ai-diff-toolbar">
              <span className="writing-ai-diff-summary">
                <strong>{t("{{selected}}/{{total}} changes selected", { selected: selectedHunkCount, total: diffHunks.length })}</strong>
                <span className="writing-ai-diff-counts">
                  <span className="is-removed">−{totalRemoved}</span>
                  <span className="is-added">+{totalAdded}</span>
                </span>
              </span>
              <div className="writing-ai-diff-controls">
                {!applied && diffHunks.length > 1 ? (
                  <button type="button" className="writing-ai-diff-link" onClick={toggleAllHunks}>
                    {t(allHunksSelected ? "Deselect all" : "Select all")}
                  </button>
                ) : null}
                <button type="button" className="writing-ai-diff-link" onClick={() => setShowFullSource(prev => !prev)}>
                  <FileCode2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{t(showFullSource ? "Diff view" : "Full source")}</span>
                </button>
              </div>
            </div>

            {!showFullSource ? (
              <div className="writing-ai-hunk-list">
                {diffHunks.map((hunk, index) => {
                  const checked = selectedSet.has(hunk.id);
                  const lineLabel = hunk.startLine === hunk.endLine
                    ? t("Line {{line}}", { line: hunk.startLine })
                    : t("Lines {{start}}–{{end}}", { start: hunk.startLine, end: hunk.endLine });
                  return (
                    <article key={hunk.id} className={`writing-ai-hunk ${checked ? "is-selected" : "is-unselected"}`} data-hunk-id={hunk.id}>
                      <header className="writing-ai-hunk-head">
                        <label className="writing-ai-hunk-toggle">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={applied || busy}
                            onChange={() => toggleHunk(hunk.id)}
                          />
                          <span>
                            {t("Change #{{index}}", { index: index + 1 })} · <code>{lineLabel}</code>
                          </span>
                        </label>
                        <div className="writing-ai-hunk-meta">
                          <span className="writing-ai-diff-counts">
                            {hunk.removedCount > 0 ? <span className="is-removed">−{hunk.removedCount}</span> : null}
                            {hunk.addedCount > 0 ? <span className="is-added">+{hunk.addedCount}</span> : null}
                          </span>
                          {onNavigateLine ? (
                            <button
                              type="button"
                              className="writing-ai-diff-link"
                              onClick={() => onNavigateLine(repairFilePath, hunk.startLine)}
                            >
                              <span>{t("Jump to line")}</span>
                              <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </header>
                      <div className="writing-ai-hunk-code" role="region" aria-label={lineLabel}>
                        {hunk.lines.map((line, lineIdx) => (
                          <div key={lineIdx} className={`writing-ai-diff-line is-${line.kind}`}>
                            <span className="writing-ai-diff-ln" aria-hidden="true">
                              {line.kind === "added" ? "" : (line.oldLine ?? "")}
                            </span>
                            <span className="writing-ai-diff-ln" aria-hidden="true">
                              {line.kind === "removed" ? "" : (line.newLine ?? "")}
                            </span>
                            <span className="writing-ai-diff-sign" aria-hidden="true">
                              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
                            </span>
                            <code>{line.text || " "}</code>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <>
                {target.original ? <details open><summary>{t("Original passage")}</summary><pre className="writing-ai-original">{target.original}</pre></details> : null}
                <h4>{t("Proposed passage")}</h4>
                <pre className="writing-ai-proposed">{result.text}</pre>
              </>
            )}
          </div>
        ) : (
          <div className="writing-ai-comparison">
            {target.original ? <details open><summary>{t("Original passage")}</summary><pre className="writing-ai-original">{target.original}</pre></details> : null}
            <h4>{t("Proposed passage")}</h4><pre className="writing-ai-proposed">{result.text}</pre>
          </div>
        )
      ) : current?.input.action === "explain" ? <pre>{result.text}</pre> : null}

      {(repairing ? [] : result.usedEvidence ?? []).length > 0 && (
        <div className="rounded-md border border-border/70 bg-muted/20 p-2 text-xs space-y-1">
          <p className="font-medium text-foreground">
            {isVi ? "Minh chứng đã dùng để tạo đề xuất:" : "Verified evidence grounded in this proposal:"}
          </p>
          <ul className="space-y-0.5 text-[11px] text-muted-foreground">
            {result.usedEvidence!.map(ev => (
              <li key={`${ev.evidenceId}:${ev.version}`}>
                <Link
                  className="text-primary hover:underline"
                  to={`/projects/${encodeURIComponent(project)}?tab=papers&view=evidence&evidence=${encodeURIComponent(ev.evidenceId)}`}
                >
                  {ev.citationKey ? `[${ev.citationKey}] ` : ""}v{ev.version}
                </Link>
                {ev.claim ? ` — ${ev.claim.slice(0, 120)}` : ""}
                {ev.sourceScope === "ABSTRACT" ? (isVi ? " (chỉ tóm tắt)" : " (abstract only)") : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(repairing ? [] : result.citations).map(c => <article className="writing-ai-citation" key={c.id}><h4><Link to={`/papers/${c.id}`} target="_blank" rel="noreferrer">{c.title}</Link></h4><small>{c.authors.join(", ")}{c.year ? ` · ${c.year}` : ""}</small><p>{c.reason}</p>{c.support ? <><blockquote>{c.support.quote}</blockquote><small>{t(c.support.kind === "ABSTRACT" ? "Source quote · abstract only" : "Source quote · reviewed excerpt")} · {c.support.locator}</small></> : null}<span>{t(c.evidenceStatus === "REVIEWED_EVIDENCE" ? "Has reviewed project evidence; check this claim" : "Project source · support needs checking")}</span><small>{t("Uses metadata, abstracts and reviewed excerpts where available. Check the full source.")}</small>{c.doi ? <small>DOI: {c.doi}</small> : null}<code>{c.citationKey}</code><Button size="sm" variant="outline" disabled={!canUseResult || busy || applied || inserted.includes(c.id)} onClick={() => void accept("insert", c.id)}>{t("Insert verified citation key")}</Button></article>)}
      {current?.input.action === "citations" && !result.citations.length ? <p>{t("No supporting project source found. Add relevant papers to Literature and try again.")}</p> : null}
      {!compiledReport && !result.needsContext ? <p className="writing-small">{t(repairing ? repairChanged ? "AI may suggest an incomplete fix. Only compilation can confirm the result." : "No source changes proposed. There is no fix to apply." : "AI suggestions require human review. Project sources do not establish that a claim is supported.")}</p> : null}
      {hasAccepted ? <p role="status" className="writing-ai-applied-note"><Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{t("Applied to the editor. Follow the source sync status for server saving.")}</span></p> : null}
      {!applied && insertable && (!repairing || (repairChanged && !compiledReport)) ? <div className="writing-ai-actions">
        <Button
          size="sm"
          disabled={!canUseResult || busy || (repairing && (result.text === target.original || (diffHunks.length > 0 && selectedHunkCount === 0)))}
          onClick={() => void accept(target.original && current?.input.action !== "continue" ? "replace" : "insert")}
        >
          {t(
            repairing
              ? diffHunks.length > 0 && !allHunksSelected
                ? "Apply selected fixes ({{selected}}/{{total}})"
                : "Apply proposed fix"
              : "Accept suggestion",
            { selected: selectedHunkCount, total: diffHunks.length },
          )}
        </Button>
        {!repairing ? <Button size="sm" variant="outline" disabled={!canUseResult || busy} onClick={() => void accept("insert")}>{t("Insert after selection")}</Button> : null}
        {!repairing && target.original && current?.input.action !== "continue" ? <Button size="sm" variant="outline" disabled={!canUseResult || busy} onClick={() => void accept("replace")}>{t("Replace selection")}</Button> : null}
      </div> : null}
      {!compiledReport && !result.needsContext ? result.warnings.filter(warning => !["AI suggestions require human review. Project sources do not establish that a claim is supported.", "The proposed fix has not been compiled. Review it and compile again after applying."].includes(warning)).map((warning, index) => <p className="writing-small" key={index}>{t(warning)}</p>) : null}
      {!hasAccepted && !compiledReport && !result.needsContext ? <Button size="sm" variant="outline" disabled={!canUseResult || busy || waiting} onClick={() => void submit(true)}>{t("Regenerate suggestion")}</Button> : null}
      {repairing && repairChanged && !compiledReport ? <p className="writing-small" role={applied && repairCompiled ? "status" : undefined}>{t(applied && repairCompiled ? "The current saved source compiled successfully." : "The proposed fix has not been compiled. Review it and compile again after applying.")}</p> : null}
      {repairing && applied && onCompile ? <Button size="sm" disabled={!canUseResult || !canCompile || busy} onClick={onCompile}>{t("Compile repaired source")}</Button> : null}
    </div> : null}
    {current ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reject()}>{t(waiting ? "Cancel request" : hasAccepted || result?.needsContext || (repairing && !repairChanged) ? "New suggestion" : "Reject suggestion")}</Button> : null}
  </section>;
}
