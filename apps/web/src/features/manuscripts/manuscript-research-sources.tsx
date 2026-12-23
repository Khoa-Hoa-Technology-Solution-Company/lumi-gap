import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, BookMarked, Check, ChevronDown, ChevronRight, Copy, ExternalLink, FileText, Quote, Search, Sparkles, StickyNote } from "lucide-react";
import { toast } from "sonner";
import type { ManuscriptContext, ManuscriptResearchSourceEvidence } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { manuscriptsApi } from "./manuscripts.api";
import { resolveReferenceCitationPolicy } from "./manuscript-citation-picker";

type SourceSubTab = "evidence" | "papers" | "notes" | "plan";

export interface ManuscriptResearchSourcesProps {
  projectId: string;
  manuscriptId: string;
  snapshotId?: string | null;
  contextData?: ManuscriptContext;
  contextLoading: boolean;
  contextError: boolean;
  canWrite: boolean;
  canCiteHere: boolean;
  canInsertInTex: boolean;
  busy: boolean;
  bibKeySet: Set<string>;
  citedKeySet: Set<string>;
  missingKeys: string[];
  compiledSuccess: boolean;
  selectedEvidence: ManuscriptResearchSourceEvidence[];
  onToggleSelectEvidence: (item: ManuscriptResearchSourceEvidence) => void;
  onOpenAiWithSelection: () => void;
  onInsertCitation: (paperId: string, command?: string, options?: Omit<import("@trend/shared-types").InsertManuscriptCitationInput, "paperId">) => Promise<boolean | string | void>;
  onOpenCitationPicker: () => void;
}

export function ManuscriptResearchSources({
  projectId,
  manuscriptId,
  snapshotId,
  contextData,
  contextLoading,
  contextError,
  canWrite,
  canCiteHere,
  canInsertInTex,
  busy,
  bibKeySet,
  citedKeySet,
  missingKeys,
  compiledSuccess,
  selectedEvidence,
  onToggleSelectEvidence,
  onOpenAiWithSelection,
  onInsertCitation,
  onOpenCitationPicker,
}: ManuscriptResearchSourcesProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [userSubTab, setUserSubTab] = useState<SourceSubTab | null>(null);
  const [searchText, setSearchText] = useState("");
  const debouncedQ = useDebouncedValue(searchText.trim(), 250);
  const [evidenceStatusFilter, setEvidenceStatusFilter] = useState<"VERIFIED" | "ALL">("VERIFIED");
  const [questionFilter, setQuestionFilter] = useState("");
  const [themeFilter, setThemeFilter] = useState("");
  const [evidencePage, setEvidencePage] = useState(1);
  const [userRefTab, setUserRefTab] = useState<"SELECTED" | "CITED" | null>(null);
  const [refFilter, setRefFilter] = useState("");
  const [gapSearch, setGapSearch] = useState("");
  const [openGapIds, setOpenGapIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const refTab: "SELECTED" | "CITED" = userRefTab ?? "SELECTED";
  const refByPaperId = new Map((contextData?.references ?? []).map(r => [r.id, r]));
  const approvedRefCount = (contextData?.references ?? []).filter(r => resolveReferenceCitationPolicy(r) === "APPROVED").length;

  const sourcesQuery = useQuery({
    queryKey: [
      "manuscript-research-sources",
      projectId,
      manuscriptId,
      debouncedQ,
      evidenceStatusFilter,
      questionFilter,
      themeFilter,
      evidencePage,
    ],
    queryFn: () =>
      typeof manuscriptsApi.researchSources === "function"
        ? manuscriptsApi.researchSources(projectId, manuscriptId, {
            ...(debouncedQ ? { q: debouncedQ } : {}),
            status: evidenceStatusFilter,
            ...(questionFilter ? { questionId: questionFilter } : {}),
            ...(themeFilter ? { theme: themeFilter } : {}),
            page: evidencePage,
            pageSize: 15,
          })
        : Promise.resolve({
            evidence: { items: [], total: 0, page: 1, pageSize: 15, hasNext: false },
            notes: [],
            themes: [],
            questions: [],
            criteria: [],
            adoptedEvidence: [],
          }),
    retry: false,
    staleTime: 15_000,
  });

  const selectedIds = new Set(selectedEvidence.map(item => item.id));
  const data = sourcesQuery.data;
  const staleAdopted = (data?.adoptedEvidence ?? []).filter(item => item.stale);
  const subTab: SourceSubTab =
    userSubTab ??
    ((data?.evidence.total ?? 0) > 0 || !(contextData?.references.length) ? "evidence" : "papers");

  const copyText = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success(label);
      window.setTimeout(() => setCopiedId(curr => (curr === id ? null : curr)), 1800);
    } catch {
      toast.error(isVi ? "Không thể sao chép vào bộ nhớ tạm." : "Could not copy to clipboard.");
    }
  };

  return (
    <div className="writing-context space-y-3" aria-label={isVi ? "Nguồn nghiên cứu" : "Research Sources"}>
      <div className="writing-ref-header-row">
        <div>
          <h2>{isVi ? "Nguồn nghiên cứu" : "Research Sources"}</h2>
          <p className="writing-small">
            {isVi
              ? "Tái sử dụng minh chứng đã kiểm chứng, tài liệu và ghi chú của nhóm ngay khi viết LaTeX."
              : "Reuse verified evidence, project literature, and team notes while writing LaTeX."}
          </p>
        </div>
        {!snapshotId && (
          <Button size="sm" variant="outline" disabled={!canCiteHere} onClick={onOpenCitationPicker}>
            {t("Cite literature")}
          </Button>
        )}
      </div>

      {/* Sub-navigation: Evidence | Papers | Notes | Plan & Gaps */}
      <div className="writing-ref-filter-pills" role="tablist" aria-label={isVi ? "Phân loại nguồn nghiên cứu" : "Research source categories"}>
        {(
          [
            { id: "evidence", label: isVi ? "Minh chứng" : "Evidence", count: data?.evidence.total },
            { id: "papers", label: isVi ? "Tài liệu" : "Papers", count: approvedRefCount },
            { id: "notes", label: isVi ? "Ghi chú" : "Notes", count: data?.notes.length },
            { id: "plan", label: isVi ? "Kế hoạch & Gap" : "Plan & Gaps", count: contextData?.gaps.length },
          ] as const
        ).map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            className={subTab === tab.id ? "is-active" : ""}
            onClick={() => setUserSubTab(tab.id)}
          >
            {tab.label}
            {typeof tab.count === "number" ? ` (${tab.count})` : ""}
          </button>
        ))}
      </div>

      {/* Stale adopted-evidence banner (non-destructive, never auto-rewrites manuscript) */}
      {staleAdopted.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200 space-y-1.5"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              {isVi
                ? `${staleAdopted.length} minh chứng từng sử dụng trong bản thảo đã thay đổi hoặc cần kiểm chứng lại.`
                : `${staleAdopted.length} evidence item(s) adopted in this manuscript changed or need re-verification.`}
            </span>
          </p>
          <ul className="space-y-1 pl-5 list-disc">
            {staleAdopted.slice(0, 3).map(item => (
              <li key={`${item.evidenceId}:${item.adoptedVersion}`}>
                <Link
                  className="font-medium underline"
                  to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&evidence=${encodeURIComponent(item.evidenceId)}`}
                >
                  {item.paperTitle || item.claim.slice(0, 60)} (v{item.adoptedVersion}
                  {item.currentVersion && item.currentVersion !== item.adoptedVersion ? ` → v${item.currentVersion}` : ""})
                </Link>
                {item.staleReasons[0] ? ` — ${item.staleReasons[0]}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Selected evidence handoff bar to Manuscript AI (never auto-triggers AI!) */}
      {selectedEvidence.length > 0 && canWrite && !snapshotId && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary/5 px-2.5 py-2 text-xs"
        >
          <span className="font-medium text-foreground">
            {isVi
              ? `Đã chọn ${selectedEvidence.length}/10 minh chứng làm ngữ cảnh AI`
              : `${selectedEvidence.length}/10 verified evidence selected for AI`}
          </span>
          <Button type="button" size="sm" className="h-7 gap-1 px-2.5 text-xs" onClick={onOpenAiWithSelection}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isVi ? "Mở Trợ lý AI" : "Use in AI Assistant"}</span>
          </Button>
        </div>
      )}

      {/* SUBTAB 1: STRUCTURED EVIDENCE */}
      {subTab === "evidence" && (
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label={isVi ? "Tìm minh chứng theo nội dung, phương pháp, kết quả hoặc bài báo" : "Search evidence"}
              placeholder={isVi ? "Tìm bài báo, minh chứng, phương pháp, kết quả, hạn chế…" : "Search papers, claims, methods, results, limitations…"}
              value={searchText}
              onChange={e => {
                setSearchText(e.target.value);
                setEvidencePage(1);
              }}
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <select
              aria-label={isVi ? "Lọc trạng thái kiểm chứng" : "Verification status"}
              value={evidenceStatusFilter}
              onChange={e => {
                setEvidenceStatusFilter(e.target.value as "VERIFIED" | "ALL");
                setEvidencePage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="VERIFIED">{isVi ? "Đã kiểm chứng & đủ ĐK" : "Verified & eligible"}</option>
              <option value="ALL">{isVi ? "Tất cả (gồm bản nháp/cần xem lại)" : "All (including drafts/revisit)"}</option>
            </select>

            <select
              aria-label={isVi ? "Lọc theo Research Question" : "Filter by Research Question"}
              value={questionFilter}
              onChange={e => {
                setQuestionFilter(e.target.value);
                setEvidencePage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">{isVi ? "Tất cả RQ" : "All RQs"}</option>
              {(data?.questions ?? []).map((q, idx) => (
                <option key={q.id} value={q.id}>
                  RQ{idx + 1}: {q.text.slice(0, 60)}
                </option>
              ))}
            </select>

            <select
              aria-label={isVi ? "Lọc theo chủ đề" : "Filter by topic"}
              value={themeFilter}
              onChange={e => {
                setThemeFilter(e.target.value);
                setEvidencePage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">{isVi ? "Tất cả chủ đề" : "All topics"}</option>
              {(data?.themes ?? []).map(theme => (
                <option key={theme} value={theme}>
                  {theme}
                </option>
              ))}
            </select>
          </div>

          {sourcesQuery.isLoading ? (
            <p className="writing-small">{isVi ? "Đang tải minh chứng nghiên cứu…" : "Loading research evidence…"}</p>
          ) : sourcesQuery.isError ? (
            <div className="space-y-2">
              <p className="writing-error">{isVi ? "Không thể tải nguồn minh chứng." : "Could not load research sources."}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => void sourcesQuery.refetch()}>
                {t("Try again")}
              </Button>
            </div>
          ) : !(data?.evidence.items.length) ? (
            <div className="rounded-md border border-dashed border-border p-4 text-center space-y-2">
              <p className="text-xs font-medium text-foreground">
                {debouncedQ || questionFilter || themeFilter
                  ? isVi ? "Không có minh chứng khớp bộ lọc." : "No evidence matches these filters."
                  : evidenceStatusFilter === "VERIFIED"
                  ? isVi ? "Chưa có minh chứng đã kiểm chứng." : "No human-verified evidence yet."
                  : isVi ? "Chưa có minh chứng nào trong dự án." : "No evidence items in this project yet."}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {evidenceStatusFilter === "VERIFIED" && (
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEvidenceStatusFilter("ALL")}>
                    {isVi ? "Xem cả bản nháp / chờ kiểm chứng" : "Show drafts & pending"}
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
                  <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence`}>
                    {isVi ? "Mở Bảng minh chứng" : "Open Evidence Workspace"}
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.evidence.items.map(item => {
                const isSelected = selectedIds.has(item.id);
                const canSelectForAi =
                  canWrite &&
                  !snapshotId &&
                  item.verificationStatus === "VERIFIED" &&
                  item.eligible &&
                  !item.sourceNeedsReview;
                const criterionEntries = Object.entries(item.criteriaValues).map(([cid, val]) => ({
                  label: data.criteria.find(c => c.id === cid)?.label ?? cid,
                  val,
                }));

                return (
                  <article
                    key={item.id}
                    className={`writing-ref-item ${isSelected ? "border-primary/60 bg-primary/5" : ""}`}
                    data-evidence-source-id={item.id}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold leading-5 text-foreground">{item.claim}</h3>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          item.verificationStatus === "VERIFIED" && item.eligible
                            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                            : item.verificationStatus === "REVISIT" || !item.eligible
                            ? "bg-amber-500/15 text-amber-900 dark:text-amber-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {item.verificationStatus === "VERIFIED" && item.eligible
                          ? isVi ? `Đã kiểm chứng · v${item.version}` : `Verified · v${item.version}`
                          : item.verificationStatus === "REVISIT"
                          ? isVi ? "Cần xem lại" : "Needs review"
                          : item.origin === "AI_SUGGESTED"
                          ? isVi ? "AI gợi ý" : "AI suggested"
                          : isVi ? "Chờ kiểm chứng" : "Pending"}
                      </span>
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      <strong className="font-medium text-foreground/90">{item.paperTitle}</strong>
                      {item.publicationYear ? ` (${item.publicationYear})` : ""}
                      {item.locator ? ` · ${item.locator}` : ""}
                      {item.extractedByName ? ` · ${item.extractedByName}` : ""}
                    </p>

                    <div className="writing-ref-status-row">
                      {item.citationKey && <code>{item.citationKey}</code>}
                      {item.citedInTex && <span className="writing-ref-chip is-tex">{t("Cited in .tex")}</span>}
                      {!item.citedInTex && item.inBib && <span className="writing-ref-chip is-bib">{t("In .bib")}</span>}
                      {item.sourceScope === "ABSTRACT" && (
                        <span className="writing-ref-chip" title={isVi ? "Chỉ trích xuất từ tóm tắt, chưa đối chiếu toàn văn" : "Abstract-only source"}>
                          {isVi ? "Chỉ tóm tắt" : "Abstract only"}
                        </span>
                      )}
                      {item.adoptedInManuscript && (
                        <span className={`writing-ref-chip ${item.adoptedInManuscript.stale ? "is-selected" : "is-compiled"}`}>
                          {item.adoptedInManuscript.stale
                            ? isVi ? `Đã dùng v${item.adoptedInManuscript.version} (đã thay đổi)` : `Adopted v${item.adoptedInManuscript.version} (changed)`
                            : isVi ? `Đã dùng trong bản thảo (v${item.adoptedInManuscript.version})` : `Adopted (v${item.adoptedInManuscript.version})`}
                        </span>
                      )}
                    </div>

                    {(item.sourceNeedsReview || !item.eligible) && (
                      <p className="writing-small writing-ref-warning" role="status">
                        {item.eligibilityReason || (isVi ? "Nguồn hoặc bản trích xuất đã thay đổi — cần kiểm chứng lại trước khi dùng làm căn cứ chính thức." : "Source changed — re-verify before formal use.")}
                      </p>
                    )}

                    {(item.methodology || item.results || item.limitations || item.population || item.quotation || criterionEntries.length > 0) && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                          {isVi ? "Xem phương pháp, kết quả, trích đoạn" : "Details (method, results, quote)"}
                        </summary>
                        <div className="mt-1.5 space-y-1 text-[11px] leading-5 text-muted-foreground">
                          {item.methodology && <p><strong className="text-foreground">{isVi ? "Phương pháp" : "Method"}:</strong> {item.methodology}</p>}
                          {item.population && <p><strong className="text-foreground">{isVi ? "Mẫu / Dữ liệu" : "Population"}:</strong> {item.population}</p>}
                          {item.results && item.results !== item.claim && <p><strong className="text-foreground">{isVi ? "Kết quả" : "Results"}:</strong> {item.results}</p>}
                          {item.limitations && <p><strong className="text-foreground">{isVi ? "Hạn chế" : "Limitations"}:</strong> {item.limitations}</p>}
                          {criterionEntries.map(c => (
                            <p key={c.label}><strong className="text-foreground">{c.label}:</strong> {c.val}</p>
                          ))}
                          {item.quotation && (
                            <blockquote className="border-l-2 border-primary/40 pl-2 italic">
                              “{item.quotation}”{item.locator ? ` (${item.locator})` : ""}
                            </blockquote>
                          )}
                        </div>
                      </details>
                    )}

                    <div className="writing-ref-actions">
                      {canSelectForAi && (
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "default" : "outline"}
                          className="h-7 gap-1 px-2 text-xs"
                          disabled={!isSelected && selectedEvidence.length >= 10}
                          onClick={() => onToggleSelectEvidence(item)}
                        >
                          {isSelected ? <Check className="h-3 w-3" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}
                          <span>{isSelected ? (isVi ? "Đã chọn cho AI" : "Selected for AI") : (isVi ? "Sử dụng để viết" : "Use for writing")}</span>
                        </Button>
                      )}

                      {item.eligible ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-xs"
                          disabled={!canInsertInTex || busy}
                          onClick={() => void onInsertCitation(item.paperId)}
                        >
                          <BookMarked className="h-3 w-3" aria-hidden="true" />
                          <span>{isVi ? "Chèn trích dẫn" : "Insert citation"}</span>
                        </Button>
                      ) : (
                        <Link
                          className="writing-ref-link"
                          to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(item.paperId)}`}
                        >
                          <ExternalLink className="h-3 w-3 inline mr-0.5" aria-hidden="true" />
                          {isVi ? "Đi tới đánh giá" : "Go to screening"}
                        </Link>
                      )}

                      {item.quotation && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 px-2 text-xs"
                          title={isVi ? "Sao chép đoạn trích nguyên văn kèm nguồn và khóa trích dẫn" : "Copy verbatim quotation with source locator & citation"}
                          onClick={() =>
                            void copyText(
                              `quote:${item.id}`,
                              `"${item.quotation}"${item.locator ? ` (${item.locator})` : ""}${item.citationKey ? ` \\cite{${item.citationKey}}` : ""}`,
                              isVi ? "Đã sao chép đoạn trích kèm nguồn." : "Copied quotation with source reference.",
                            )
                          }
                        >
                          {copiedId === `quote:${item.id}` ? <Check className="h-3 w-3" aria-hidden="true" /> : <Quote className="h-3 w-3" aria-hidden="true" />}
                          <span>{isVi ? "Sao chép trích đoạn" : "Copy quotation"}</span>
                        </Button>
                      )}

                      <Link
                        className="writing-ref-link"
                        to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&evidence=${encodeURIComponent(item.id)}`}
                      >
                        <FileText className="h-3 w-3 inline mr-0.5" aria-hidden="true" />
                        {isVi ? "Xem minh chứng" : "View record"}
                      </Link>
                      <Link
                        className="writing-ref-link"
                        to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(item.paperId)}`}
                      >
                        <ExternalLink className="h-3 w-3 inline mr-0.5" aria-hidden="true" />
                        {isVi ? "Xem nguồn" : "Open source"}
                      </Link>
                    </div>
                  </article>
                );
              })}

              {(evidencePage > 1 || data.evidence.hasNext) && (
                <div className="flex items-center justify-between pt-1 text-xs">
                  <Button type="button" size="sm" variant="ghost" disabled={evidencePage === 1} onClick={() => setEvidencePage(p => p - 1)}>
                    {isVi ? "Trang trước" : "Previous"}
                  </Button>
                  <span className="text-muted-foreground tabular-nums">
                    {isVi ? `Trang ${evidencePage} · ${data.evidence.total} mục` : `Page ${evidencePage} · ${data.evidence.total} items`}
                  </span>
                  <Button type="button" size="sm" variant="ghost" disabled={!data.evidence.hasNext} onClick={() => setEvidencePage(p => p + 1)}>
                    {isVi ? "Trang sau" : "Next"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: PROJECT LITERATURE & CITATIONS (preserved + fixed View Evidence link) */}
      {subTab === "papers" && (
        <div className="space-y-2.5">
          <Input
            aria-label={t("Search project references")}
            placeholder={t("Search project references")}
            value={refFilter}
            onChange={e => setRefFilter(e.target.value)}
          />
          <div className="writing-ref-filter-pills" role="group" aria-label={t("Reference filter")}>
            <button type="button" className={refTab === "SELECTED" ? "is-active" : ""} onClick={() => setUserRefTab("SELECTED")}>{isVi ? "Đã duyệt" : t("Selected papers")}</button>
            <button type="button" className={refTab === "CITED" ? "is-active" : ""} onClick={() => setUserRefTab("CITED")}>{isVi ? "Đã trích dẫn" : t("References in this manuscript")}</button>
          </div>
          <div className="writing-ref-summary-box" aria-label={t("References in this manuscript")}>
            <strong>{t("References in this manuscript")}</strong>
            <div className="writing-ref-summary-stats">
              <span>{t("In .bib")}: <strong>{contextData?.references.filter(r => r.inBib || bibKeySet.has(r.citationKey)).length ?? 0}</strong></span>
              <span>{t("Cited in .tex")}: <strong>{citedKeySet.size}</strong></span>
              <span>{t("Compilation")}: <strong>{compiledSuccess ? t("Compiled successfully") : t("Current draft not compiled")}</strong></span>
            </div>
          </div>
          {contextLoading ? (
            <p>{t("Loading references…")}</p>
          ) : contextError ? (
            <p className="writing-error">{t("Could not load research context.")}</p>
          ) : (
            contextData?.references
              .filter(p => {
                const inBib = Boolean(p.inBib || bibKeySet.has(p.citationKey));
                const inTex = Boolean(p.citedInTex || citedKeySet.has(p.citationKey));
                const isApproved = resolveReferenceCitationPolicy(p) === "APPROVED";
                if (refTab === "SELECTED" && !isApproved) return false;
                if (refTab === "CITED" && !inBib && !inTex) return false;
                return `${p.title} ${p.authors.join(" ")} ${p.doi ?? ""} ${p.citationKey}`.toLowerCase().includes(refFilter.toLowerCase());
              })
              .map(p => {
                const inBib = Boolean(p.inBib || bibKeySet.has(p.citationKey));
                const inTex = Boolean(p.citedInTex || citedKeySet.has(p.citationKey));
                const isResolved = compiledSuccess && inBib && inTex && !missingKeys.includes(p.citationKey);
                const isApproved = resolveReferenceCitationPolicy(p) === "APPROVED";
                const policy = resolveReferenceCitationPolicy(p);
                const isNeedsScreening = policy === "NEEDS_SCREENING";
                const isExcluded = policy === "EXCLUDED_EXCEPTION_REQUIRED";
                const isBackground = policy === "BACKGROUND_REFERENCE";
                const needsReviewBanner = (inBib || inTex) && (!isApproved || p.rescreening);
                return (
                  <article key={p.id} className="writing-ref-item">
                    <h3>{p.title}</h3>
                    <p>{p.authors.join(", ")}{p.year ? ` (${p.year})` : ""}{p.journalName ? ` · ${p.journalName}` : ""}</p>
                    {p.doi ? <small>DOI: {p.doi}</small> : null}
                    <div className="writing-ref-status-row">
                      <code>{p.citationKey}</code>
                      {isApproved && <span className="writing-ref-chip is-selected">{isVi ? "Đã duyệt" : t("Selected")}</span>}
                      {isBackground && <span className="writing-ref-chip">{isVi ? "Tài liệu nền" : "Background"}</span>}
                      {isExcluded && <span className="writing-ref-chip">{isVi ? "Đã loại" : "Excluded"}</span>}
                      {isNeedsScreening && <span className="writing-ref-chip">{p.awaitingFullText ? (isVi ? "Chờ toàn văn" : "Awaiting full text") : (isVi ? "Chưa duyệt" : "Not approved")}</span>}
                      {p.evidenceStatus === "COMPLETED" && <span className="writing-ref-chip is-evidence">{t("Evidence verified")}</span>}
                      {inBib && <span className="writing-ref-chip is-bib">{t("In .bib")}</span>}
                      {inTex && <span className="writing-ref-chip is-tex">{t("Cited in .tex")}</span>}
                      {isResolved && <span className="writing-ref-chip is-compiled">{t("Compiled successfully")}</span>}
                    </div>
                    {needsReviewBanner && (
                      <p className="writing-small writing-ref-warning" role="status">
                        {isExcluded
                          ? isVi
                            ? "Bài đã trích dẫn hiện ở trạng thái Đã loại — bản thảo được giữ nguyên; hãy kiểm tra vai trò tham khảo."
                            : "Cited paper is currently excluded — manuscript preserved; review its reference role."
                          : isVi
                            ? "Tài liệu đã trích dẫn đang mở lại sàng lọc hoặc chưa hoàn tất — hãy rà soát sau khi có kết quả."
                            : "Cited paper is undergoing re-screening or not approved — review after screening completes."}
                      </p>
                    )}
                    {Boolean(p.metadataWarnings?.length) && (
                      <p className="writing-small writing-ref-warning" role="status">
                        {t("Metadata warning")}: {p.metadataWarnings!.join(", ")}
                      </p>
                    )}
                    <div className="writing-ref-actions">
                      {isApproved ? (
                        <Button size="sm" variant="outline" disabled={!canInsertInTex || busy} onClick={() => void onInsertCitation(p.id)}>
                          {t("Insert citation")}
                        </Button>
                      ) : (
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(p.id)}`}>
                            {isVi ? "Đi tới đánh giá" : "Go to screening"}
                          </Link>
                        </Button>
                      )}
                      <Link className="writing-ref-link" to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(p.id)}`}>
                        {t("Open paper")}
                      </Link>
                      <Link className="writing-ref-link" to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&paper=${encodeURIComponent(p.id)}`}>
                        {t("View evidence")}
                      </Link>
                    </div>
                  </article>
                );
              })
          )}
          {missingKeys.length ? <p role="alert" className="writing-error">{t("Missing citation keys")}: {missingKeys.join(", ")}</p> : null}
        </div>
      )}

      {/* SUBTAB 3: TEAM NOTES (explicitly distinct from verified evidence!) */}
      {subTab === "notes" && (
        <div className="space-y-2.5">
          <p className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[11px] leading-4 text-muted-foreground">
            <StickyNote className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
            {isVi
              ? "Ghi chú tự do chưa kiểm chứng — chỉ dùng làm ý tưởng hoặc ngữ cảnh tham khảo, không thay thế minh chứng đã đối chiếu nguồn."
              : "Unverified working notes — for ideas and context only, not verified scientific evidence."}
          </p>

          {sourcesQuery.isLoading ? (
            <p className="writing-small">{isVi ? "Đang tải ghi chú…" : "Loading notes…"}</p>
          ) : !(data?.notes.length) ? (
            <p className="writing-small">
              {isVi ? "Chưa có ghi chú tài liệu nào trong dự án." : "No paper notes recorded in this project yet."}
            </p>
          ) : (
            data.notes.map(note => (
              <article key={note.paperId} className="writing-ref-item">
                <h3 className="text-xs font-semibold text-foreground">{note.paperTitle}</h3>
                <p className="text-[11px] text-muted-foreground">
                  {note.authors.slice(0, 2).join(", ")}
                  {note.publicationYear ? ` (${note.publicationYear})` : ""}
                  {note.citationKey ? ` · ${note.citationKey}` : ""}
                </p>
                <p className="whitespace-pre-wrap text-xs leading-5 text-foreground/90">{note.notes}</p>
                <div className="writing-ref-actions">
                  {(() => {
                    const noteRef = refByPaperId.get(note.paperId);
                    const noteApproved = noteRef ? resolveReferenceCitationPolicy(noteRef) === "APPROVED" : Boolean(note.eligible);
                    if (!noteApproved) {
                      return (
                        <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
                          <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(note.paperId)}`}>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>{isVi ? "Đi tới đánh giá" : "Go to screening"}</span>
                          </Link>
                        </Button>
                      );
                    }
                    return (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2 text-xs"
                        disabled={!canInsertInTex || busy}
                        onClick={() => void onInsertCitation(note.paperId)}
                      >
                        <BookMarked className="h-3 w-3" aria-hidden="true" />
                        <span>{isVi ? "Chèn trích dẫn" : "Insert citation"}</span>
                      </Button>
                    );
                  })()}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() =>
                      void copyText(
                        `note:${note.paperId}`,
                        note.notes,
                        isVi ? "Đã sao chép ghi chú (nội dung tham khảo chưa kiểm chứng)." : "Copied working note.",
                      )
                    }
                  >
                    {copiedId === `note:${note.paperId}` ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                    <span>{isVi ? "Sao chép ghi chú" : "Copy note"}</span>
                  </Button>
                  <Link
                    className="writing-ref-link"
                    to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(note.paperId)}`}
                  >
                    {t("Open paper")}
                  </Link>
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* SUBTAB 4: RESEARCH PLAN, GAPS & ADOPTED PROVENANCE */}
      {subTab === "plan" && (() => {
        const planQuestions = Array.isArray(contextData?.plan?.questions)
          ? contextData.plan.questions
              .map((q: unknown) =>
                typeof q === "string"
                  ? q
                  : q && typeof q === "object"
                    ? String((q as { question?: string; text?: string }).question ?? (q as { text?: string }).text ?? "")
                    : "",
              )
              .filter(Boolean)
          : [];
        const allGaps = contextData?.gaps ?? [];
        const needle = gapSearch.trim().toLocaleLowerCase();
        const filteredGaps = needle
          ? allGaps.filter(g =>
              [g.title, g.description, g.limitations ?? "", t(g.status)]
                .join(" ")
                .toLocaleLowerCase()
                .includes(needle),
            )
          : allGaps;
        const gapStatusTone = (status: string) => {
          const upper = status.toUpperCase();
          if (["VALIDATED", "CONFIRMED", "APPROVED", "SUPPORTED"].includes(upper)) {
            return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
          }
          if (["NEEDS_EVIDENCE", "NEEDS_MORE_EVIDENCE", "PENDING", "OPEN", "CANDIDATE"].includes(upper)) {
            return "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300";
          }
          return "border-border bg-muted/60 text-muted-foreground";
        };
        const gapStatusLabel = (status: string) => {
          const translated = t(status);
          if (translated !== status) return translated;
          const pretty = status.replaceAll("_", " ").toLowerCase();
          return pretty ? pretty[0]!.toUpperCase() + pretty.slice(1) : status;
        };
        const toggleGap = (gapId: string) =>
          setOpenGapIds(prev => ({ ...prev, [gapId]: !prev[gapId] }));

        return (
          <div className="space-y-4">
            {/* Section 1: Research Plan & Questions */}
            <section className="rounded-lg border border-border/90 bg-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-foreground">{t("Research questions")}</h3>
                <Link
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  to={`/projects/${encodeURIComponent(projectId)}?tab=overview`}
                >
                  <span>{isVi ? "Tổng quan dự án" : "Project overview"}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
              {contextData?.plan?.objective ? (
                <p className="text-xs leading-relaxed text-foreground/90">{contextData.plan.objective}</p>
              ) : planQuestions.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("No research plan recorded.")}</p>
              ) : null}
              {planQuestions.length > 0 && (
                <ol className="space-y-1.5 pt-0.5">
                  {planQuestions.map((question, index) => (
                    <li key={index} className="flex items-start gap-2 text-xs leading-relaxed text-foreground">
                      <span className="mt-0.5 shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        RQ{index + 1}
                      </span>
                      <span className="min-w-0">{question}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* Section 2: Research Gaps */}
            <section className="space-y-2.5">
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-semibold text-foreground">{t("Research gaps")}</h3>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-muted-foreground">
                      {allGaps.length}
                    </span>
                  </div>
                  <Link
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    to={`/projects/${encodeURIComponent(projectId)}?tab=gaps`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>{isVi ? "Mở tab Cơ hội" : "Open Gaps tab"}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  {isVi
                    ? "Bối cảnh khoảng trống từ tài liệu đã phân tích — tham khảo khi viết Mở đầu hoặc Tổng quan tài liệu."
                    : t("Gap candidates and evidence are research context, not established scientific conclusions.")}
                </p>
              </div>

              {allGaps.length > 3 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <Input
                    aria-label={isVi ? "Tìm khoảng trống nghiên cứu" : "Filter research gaps"}
                    placeholder={isVi ? "Tìm theo tiêu đề, mô tả hoặc hạn chế…" : "Filter by title, description, or limitation…"}
                    value={gapSearch}
                    onChange={e => setGapSearch(e.target.value)}
                    className="h-8 !pl-8 text-xs"
                  />
                </div>
              )}

              {allGaps.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-5 text-center text-xs text-muted-foreground">
                  {isVi ? "Chưa có khoảng trống nghiên cứu nào trong dự án." : "No research gaps recorded in this project yet."}
                </div>
              ) : filteredGaps.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-4 text-center text-xs text-muted-foreground">
                  {isVi ? "Không tìm thấy khoảng trống nào khớp từ khóa." : "No research gaps match your search."}
                </div>
              ) : (
                <ul className="space-y-2">
                  {filteredGaps.map((g, idx) => {
                    const isOpen = Boolean(openGapIds[g.id]);
                    const copyKey = `gap:${g.id}`;
                    const summaryText = [g.title, g.description, g.limitations ? `(${g.limitations})` : ""].filter(Boolean).join("\n");
                    return (
                      <li
                        key={g.id}
                        className="overflow-hidden rounded-lg border border-border/90 bg-card transition-colors hover:border-border"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          className="flex w-full items-start gap-2 p-2.5 text-left transition-colors hover:bg-muted/35"
                          onClick={() => toggleGap(g.id)}
                        >
                          {isOpen ? (
                            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <span className="block break-words text-xs font-semibold leading-snug text-foreground">
                              {g.title}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                #{idx + 1}
                              </span>
                              <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10.5px] font-medium ${gapStatusTone(g.status)}`}>
                                {gapStatusLabel(g.status)}
                              </span>
                            </div>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="space-y-2.5 border-t border-border/70 bg-muted/15 px-3 py-2.5">
                            {g.description && (
                              <div className="space-y-0.5">
                                <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {isVi ? "Mô tả khoảng trống" : "Gap summary"}
                                </span>
                                <p className="text-xs leading-relaxed text-foreground/90">{g.description}</p>
                              </div>
                            )}

                            {g.limitations && (
                              <div className="space-y-1 rounded-md border border-border/70 bg-background px-2.5 py-2">
                                <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {isVi ? "Giả định & hướng cần kiểm chứng" : "Assumptions & next verification"}
                                </span>
                                <p className="text-xs leading-relaxed text-muted-foreground">{g.limitations}</p>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 gap-1 px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
                                onClick={() =>
                                  void copyText(
                                    copyKey,
                                    summaryText,
                                    isVi ? "Đã sao chép nội dung khoảng trống" : "Copied gap summary",
                                  )
                                }
                              >
                                {copiedId === copyKey ? (
                                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                )}
                                <span>{copiedId === copyKey ? (isVi ? "Đã sao chép" : "Copied") : (isVi ? "Sao chép" : "Copy")}</span>
                              </Button>

                              <Link
                                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
                                to={`/projects/${encodeURIComponent(projectId)}?tab=gaps`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <span>{t("Open related research gap")}</span>
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {(data?.adoptedEvidence?.length ?? 0) > 0 && (
              <section className="space-y-2 border-t border-border pt-3">
                <div className="space-y-0.5">
                  <h3 className="text-xs font-semibold text-foreground">
                    {isVi ? "Minh chứng đã dùng trong bản thảo" : "Evidence adopted in this manuscript"}
                  </h3>
                  <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                    {isVi
                      ? "Ghi nhận từ các đề xuất đã chấp nhận hoặc liên kết minh chứng có chủ đích."
                      : "Recorded from accepted proposals or explicit adoption."}
                  </p>
                </div>
                <div className="space-y-2">
                  {data!.adoptedEvidence.map(rec => (
                    <article key={`${rec.evidenceId}:${rec.adoptedVersion}:${rec.mode}`} className="writing-ref-item">
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-xs">{rec.paperTitle || rec.claim.slice(0, 60)}</strong>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${rec.stale ? "bg-amber-500/15 text-amber-900 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"}`}>
                          {rec.stale ? (isVi ? "Đã thay đổi" : "Changed") : `v${rec.adoptedVersion}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {rec.mode === "AI" ? (isVi ? "AI hỗ trợ (đã chấp nhận)" : "AI-assisted (accepted)") : (isVi ? "Thủ công" : "Manual")} · {rec.adoptedByName} · {new Date(rec.adoptedAt).toLocaleDateString(isVi ? "vi-VN" : "en-US")}
                      </p>
                      {rec.stale && rec.staleReasons.length > 0 && (
                        <p className="writing-small writing-ref-warning">{rec.staleReasons.join(" ")}</p>
                      )}
                      <Link
                        className="writing-ref-link"
                        to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&evidence=${encodeURIComponent(rec.evidenceId)}`}
                      >
                        {isVi ? "Kiểm tra bản ghi minh chứng" : "Inspect evidence record"}
                      </Link>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        );
      })()}
    </div>
  );
}
