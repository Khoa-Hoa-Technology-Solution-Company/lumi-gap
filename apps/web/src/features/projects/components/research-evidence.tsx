import { useI18n } from "@/i18n";
import { Fragment, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Plus, Search, ArrowLeft, Check, X, ExternalLink } from "lucide-react";
import type { ProjectEvidence, ResearchSynthesisPaper } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { researchApi } from "../api/project-research.api";
import { useResearchCommand, useResearchResource } from "../hooks/use-project-research";
import { buildAcceptedPapersParams, buildLiteratureViewParams, isProjectResearchAnalysisView } from "../utils/literature-navigation";
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";
import { EvidenceEditor, EvidenceDetail, EvidenceKindTag, VerificationBadge } from "./research-evidence-detail";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import "../research-evidence.css";

export const reviewLabels = { PENDING: "Awaiting human review", ACCEPTED: "Human accepted", REJECTED: "Rejected extraction" } as const;

export function ResearchEvidence({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const focused = params.get("evidence") ?? "";
  const extractParam = params.get("extract") ?? "";
  const fromParam = params.get("from") ?? "";
  const inLiterature = params.get("tab") === "papers";
  const paperParam = params.get("paper") ?? (readOnly && extractParam ? extractParam : "");

  const [editor, setEditor] = useState<ProjectEvidence | "new" | null>(() => (extractParam ? "new" : null));
  const [initialPaper, setInitialPaper] = useState(extractParam);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [questionId, setQuestion] = useState("");
  const [theme, setTheme] = useState("");
  const [status, setStatus] = useState("");
  const [eligibility, setEligibility] = useState("ELIGIBLE");
  const [sourceFilter, setSourceFilter] = useState<"ALL" | "HAS_PDF" | "MISSING_PDF" | "NO_EVIDENCE">("ALL");
  const mode: "papers" | "questions" = !paperParam && params.get("layout") === "questions" ? "questions" : "papers";
  const [moreFilters, setMoreFilters] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(() => (paperParam ? `papers:${paperParam}` : null));

  // Keep URL-driven focus/create state synchronized even when navigating while mounted.
  useEffect(() => {
    if (extractParam) {
      setInitialPaper(extractParam);
      setEditor("new");
    }
  }, [extractParam]);

  // The progress panel links here with a filter (e.g. "needs verification"); apply it once, then drop it from the URL.
  const incomingStatus = params.get("evidenceStatus"), incomingFilter = params.get("evidenceFilter");
  useEffect(() => {
    if (!incomingStatus && !incomingFilter) return;
    if (incomingStatus) setStatus(incomingStatus);
    if (incomingFilter === "NO_EVIDENCE" || incomingFilter === "HAS_PDF" || incomingFilter === "MISSING_PDF") {
      setSourceFilter(incomingFilter);
      setMoreFilters(true);
    }
    setPage(1);
    setExpanded(null);
    setParams(current => { const next = new URLSearchParams(current); next.delete("evidenceStatus"); next.delete("evidenceFilter"); return next; }, { replace: true });
  }, [incomingStatus, incomingFilter, setParams]);

  useEffect(() => {
    if (paperParam) {
      setPage(1);
      setExpanded(`papers:${paperParam}`);
    }
  }, [paperParam]);

  const effectiveEligibility = paperParam ? "ALL" : eligibility;
  const workspace = useResearchResource(
    projectId,
    ["evidence-workspace", query, page, questionId, theme, status, effectiveEligibility, paperParam],
    () =>
      researchApi.evidenceWorkspace(projectId, {
        q: query,
        page,
        pageSize: 20,
        questionId,
        theme,
        status,
        eligibility: effectiveEligibility,
        ...(paperParam ? { paperId: paperParam } : {}),
      }),
    !focused && (!inLiterature || !editor),
    // Papers are extracted automatically in the background; refresh until they all have their extractions.
    data => Boolean(data?.items.some(paper => paper.autoExtraction === "RUNNING")),
    10_000,
  );
  const linked = useResearchResource(
    projectId,
    ["evidence", focused],
    () => researchApi.evidence(projectId, { itemId: focused, page: 1 }),
    Boolean(focused),
  );

  const change = async (action: () => void) => {
    if (await canLeaveWorkspace()) action();
  };
  const edit = (item?: ProjectEvidence, paperId = "") => {
    if (readOnly) return;
    void change(() => {
      setInitialPaper(paperId);
      setEditor(item ?? "new");
    });
  };
  const closeEditor = () => {
    if (isProjectResearchAnalysisView(fromParam)) {
      setParams(buildLiteratureViewParams(params, fromParam), { replace: true });
      return;
    }
    if (fromParam === "paper-analysis" || fromParam === "my-work") {
      setParams(buildAcceptedPapersParams(params), { replace: true });
      return;
    }
    if (["library", "clusters", "queue"].includes(fromParam)) {
      const next = new URLSearchParams(params);
      next.set("tab", "papers");
      next.delete("research");
      next.set("view", fromParam);
      next.delete("extract");
      next.delete("paper");
      next.delete("evidence");
      next.delete("from");
      setParams(next, { replace: true });
      return;
    }
    setEditor(null);
    if (params.has("extract")) {
      const next = new URLSearchParams(params);
      next.delete("extract");
      setParams(next, { replace: true });
    }
  };
  const backLabel = fromParam === "paper-analysis" ? t("projectLiterature.backToApproved") :
    fromParam === "my-work"
      ? t("Back to accepted papers")
      : fromParam === "library"
        ? t("Back to library")
        : fromParam === "matrix"
          ? t("Back to the literature matrix")
          : fromParam === "limitations"
            ? t("Back to research limitations")
            : fromParam === "queue"
              ? t("Back to the review queue")
              : t("Back to the synthesis table");
  const clearFocusedPaper = () =>
    void change(() => {
      const next = new URLSearchParams(params);
      next.delete("paper");
      next.delete("extract");
      setExpanded(null);
      setParams(next, { replace: true });
    });

  const filter = (set: (value: string) => void, value: string) =>
    void change(() => {
      set(value);
      setPage(1);
      setExpanded(null);
    });

  const rawRows = workspace.data?.items ?? [];
  const rows = rawRows.filter(paper => {
    if (sourceFilter === "HAS_PDF") return Boolean(paper.fullTextAvailable);
    if (sourceFilter === "MISSING_PDF") return !paper.fullTextAvailable;
    if (sourceFilter === "NO_EVIDENCE") return paper.extractionCount === 0;
    return true;
  });
  const groups =
    mode === "papers"
      ? [{ id: "papers", title: "", papers: rows }]
      : [
        ...(workspace.data?.questions ?? []).map(question => ({
          id: question.id,
          title: question.text,
          papers: rows
            .filter(paper => paper.questions.some(item => item.id === question.id))
            .map(paper => ({
              ...paper,
              entries: paper.entries.filter(entry => entry.relatedQuestions?.some(item => item.id === question.id)),
            })),
        })),
        { id: "unlinked", title: t("Chưa liên kết Research Question"), papers: rows.filter(paper => !paper.questions.length) },
      ].filter(group => group.papers.length);

  const extraFilterCount = [questionId, theme, eligibility !== "ELIGIBLE" ? eligibility : "", sourceFilter !== "ALL" ? sourceFilter : ""].filter(Boolean).length;
  const inReadingWorkspace = Boolean(editor);
  const returnToResearchAnalysis = isProjectResearchAnalysisView(fromParam);

  if (inReadingWorkspace) {
    return (
      <section className="evidence-workspace evidence-workspace-focused" aria-label={t("Reading and evidence extraction")}>
        <EvidenceEditor
          key={editor === "new" ? `new-${initialPaper}` : editor!.id}
          projectId={projectId}
          item={editor === "new" ? undefined : editor!}
          initialPaperId={initialPaper}
          readOnly={readOnly}
          backLabel={backLabel}
          literatureReader={inLiterature}
          initialPanel={inLiterature && fromParam === "paper-analysis" && !readOnly ? "ai" : "evidence"}
          onClose={closeEditor}
        />
      </section>
    );
  }

  return (
    <section className="evidence-workspace" aria-label={t("Bảng tổng hợp nghiên cứu")}>
      <header className="research-heading">
        <div>
          <h2>{t("Bảng tổng hợp nghiên cứu")}</h2>
          <p>{t("Compare methods, extractions, and limitations to answer research questions.")}</p>
        </div>
        {!readOnly && !paperParam && !focused && (
          <Button onClick={() => edit(undefined, paperParam || "")}>
            <Plus size={16} aria-hidden="true" />
            {t("Thêm trích xuất")}
          </Button>
        )}
      </header>

      {focused ? (
        <>
          <Button
            variant="ghost"
            onClick={() =>
              void change(() => {
                if (returnToResearchAnalysis) {
                  setParams(buildLiteratureViewParams(params, fromParam));
                  return;
                }
                const next = new URLSearchParams(params);
                next.delete("evidence");
                setParams(next);
              })
            }
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {returnToResearchAnalysis ? backLabel : t("Xem tất cả bài báo")}
          </Button>
          {linked.isLoading ? (
            <WorkspaceLoading />
          ) : linked.isError ? (
            <WorkspaceError error={linked.error} />
          ) : linked.data?.legacyGapId ? (
            <div className="research-actions">
              <Link className="research-source-link" to={`/projects/${projectId}?tab=gaps&gap=${encodeURIComponent(linked.data.legacyGapId)}`}>
                {t("Mở trong đề tài")}
              </Link>
              <Link className="research-source-link" to={`/gaps/${encodeURIComponent(linked.data.legacyGapId)}`}>
                {t("Xem bản ghi bằng chứng gốc")}
              </Link>
            </div>
          ) : (
            linked.data?.items.map(item => (
              <EvidenceDetail key={item.id} projectId={projectId} item={item} readOnly={readOnly} onEdit={() => edit(item)} />
            ))
          )}
        </>
      ) : (
        <>
          {paperParam && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
              <span className="text-muted-foreground">
                {t("Viewing evidence for this paper")}{rows[0]?.title ? `: ` : "."}
                {rows[0]?.title && <strong className="text-foreground">{rows[0].title}</strong>}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {!readOnly && (!inLiterature || rows.some(row => row.paperId === paperParam && row.eligible)) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => edit(undefined, paperParam)}
                  >
                    {t("Open reading and extraction")}
                  </Button>
                )}
                {fromParam && ["my-work", "library", "clusters", "queue", "paper-analysis"].includes(fromParam) && (
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={closeEditor}>
                    <ArrowLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {backLabel}
                  </Button>
                )}
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFocusedPaper}>
                  {t("Xem tất cả bài báo")}
                </Button>
              </div>
            </div>
          )}

          {!paperParam && ["my-work", "library", "clusters", "queue", "paper-analysis"].includes(fromParam) && (
            <Button type="button" variant="ghost" size="sm" className="mb-2 h-7 px-2 text-xs" onClick={closeEditor}>
              <ArrowLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {backLabel}
            </Button>
          )}
          <div className="evidence-viewbar">
            <ExtractionLayoutSwitch
              active={mode}
              onPick={layout =>
                void change(() => {
                  const next = new URLSearchParams(params);
                  if (layout === "matrix") {
                    next.set("research", "matrix");
                    next.delete("layout");
                  } else if (layout === "questions") next.set("layout", "questions");
                  else next.delete("layout");
                  setExpanded(paperParam && layout === "papers" ? `papers:${paperParam}` : null);
                  setParams(next);
                })
              }
              matrixAvailable={!paperParam}
            />
          </div>

          {!paperParam && (
            <form
              className="evidence-filters"
              onSubmit={event => {
                event.preventDefault();
                void change(() => {
                  setQuery(search);
                  setPage(1);
                  setExpanded(null);
                });
              }}
            >
              <div className="evidence-search">
                <Search size={16} aria-hidden="true" />
                <Input
                  aria-label={t("Tìm bài báo hoặc nội dung")}
                  placeholder={t("Tìm bài báo, phương pháp, phát hiện…")}
                  type="search"
                  maxLength={200}
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
                <Button variant="ghost" type="submit" size="sm">
                  {t("Tìm")}
                </Button>
              </div>
              <select aria-label={t("Trạng thái kiểm chứng")} value={status} onChange={event => filter(setStatus, event.target.value)}>
                <option value="">{t("Mọi trạng thái kiểm chứng")}</option>
                <option value="DRAFT">{t("AI gợi ý / Bản nháp")}</option>
                <option value="NEEDS_VERIFICATION">{t("Cần kiểm chứng")}</option>
                <option value="VERIFIED">{t("Đã đối chiếu với nguồn")}</option>
                <option value="REVISIT">{t("Cần xem xét lại")}</option>
              </select>
              <Button type="button" variant="ghost" size="sm" aria-expanded={moreFilters} onClick={() => setMoreFilters(value => !value)}>
                {t("Bộ lọc khác")}{extraFilterCount ? ` (${extraFilterCount})` : ""}
              </Button>
              {moreFilters && <div className="evidence-more-filters">
                <select aria-label={t("Lọc theo Research Question")} value={questionId} onChange={event => filter(setQuestion, event.target.value)}>
                  <option value="">{t("Tất cả RQ")}</option>
                  {workspace.data?.questions.map((question, index) => (
                    <option key={question.id} value={question.id}>
                      RQ{index + 1}: {question.text}
                    </option>
                  ))}
                </select>
                <select aria-label={t("Lọc theo chủ đề")} value={theme} onChange={event => filter(setTheme, event.target.value)}>
                  <option value="">{t("Tất cả chủ đề")}</option>
                  {workspace.data?.themes.map(value => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <select aria-label={t("Điều kiện nguồn")} value={eligibility} onChange={event => filter(setEligibility, event.target.value)}>
                  <option value="ELIGIBLE">{t("Nguồn đủ điều kiện phân tích")}</option>
                  <option value="ALL">{t("Tất cả, gồm nguồn cần xem lại")}</option>
                </select>
                <select
                  aria-label={t("Filter by full text and extractions")}
                  value={sourceFilter}
                  onChange={event => setSourceFilter(event.target.value as typeof sourceFilter)}
                >
                  <option value="ALL">{t("All source statuses")}</option>
                  <option value="HAS_PDF">{t("Full text or PDF available")}</option>
                  <option value="MISSING_PDF">{t("Full text or PDF missing")}</option>
                  <option value="NO_EVIDENCE">{t("No evidence yet")}</option>
                </select>
              </div>}
            </form>
          )}

          <p className="evidence-guidance">
            {effectiveEligibility === "ELIGIBLE"
              ? t("Chỉ hiển thị bài đã đủ điều kiện phân tích theo quy trình sàng lọc.")
              : t("Nguồn chưa đủ điều kiện được giữ để tra cứu, không dùng trong tổng hợp chính thức.")}{" "}
            {t("Nội dung chưa kiểm chứng là bản làm việc.")}
          </p>

          {workspace.isLoading ? (
            <WorkspaceLoading />
          ) : workspace.isError ? (
            <WorkspaceError error={workspace.error} retry={() => void workspace.refetch()} />
          ) : !rows.length ? (
            <div className="research-empty">
              <h3>{paperParam ? t("No paper found in the current view") : query || questionId || theme || status || sourceFilter !== "ALL" ? t("Không có bài báo khớp bộ lọc") : t("Bắt đầu từ một bài báo đã được chọn")}</h3>
              <p>
                {paperParam
                  ? t("The paper may have been removed or may have no extractions yet.")
                  : t("Chọn một nguồn đủ điều kiện trong Thư viện, rồi ghi phương pháp, phát hiện và hạn chế. Đối chiếu nội dung với nguồn trước khi dùng để viết Literature Review.")}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {paperParam && (
                  <Button type="button" variant="outline" onClick={clearFocusedPaper}>
                    {t("Xem tất cả bài báo")}
                  </Button>
                )}
                <Button asChild variant="outline">
                  <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library`}>{t("Mở Thư viện")}</Link>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {mode === "questions" && (
                <p className="research-help">
                  {t("So sánh từng phát hiện cùng phương pháp và bối cảnh; không mặc định khác biệt là mâu thuẫn. Một bài có thể liên quan nhiều RQ. Các nhóm dưới đây thuộc trang bài báo hiện tại.")}
                </p>
              )}
              {groups.map(group => (
                <section key={group.id} className="evidence-rq-group">
                  {group.title && (
                    <h3>
                      {group.title}
                      <span>{group.papers.length} {t("bài báo")}</span>
                    </h3>
                  )}
                  <div className="evidence-table-scroll" role="region" aria-label={group.title || t("Paper comparison table")} tabIndex={0}>
                    <table className="evidence-table">
                      <caption className="sr-only">{t("So sánh các công trình, mở từng bài để xem trích xuất và nguồn")}</caption>
                      <thead>
                        <tr>
                          {["Bài báo", "Research Question liên quan", "Phương pháp nghiên cứu", "Extractions and findings", "Limitations", "Trạng thái kiểm chứng"].map(label => (
                            <th scope="col" key={label}>
                              {t(label)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {group.papers.map(paper => {
                          const key = `${group.id}:${paper.paperId}`;
                          const open = expanded === key || (Boolean(paperParam) && paper.paperId === paperParam && expanded !== "__collapsed__");
                          // Grouped by research question, the columns must show that question's own extractions.
                          const highlights = mode === "questions" ? highlightsOf(paper.entries) : paper.highlights ?? highlightsOf(paper.entries);
                          const toCheck = paper.extractionCount - paper.verifiedCount;
                          return (
                            <Fragment key={paper.paperId}>
                              <tr data-paper-id={paper.paperId} className={!paper.eligible ? "evidence-source-ineligible" : undefined}>
                                <th scope="row">
                                  <button
                                    type="button"
                                    className="evidence-paper-toggle"
                                    aria-expanded={open}
                                    onClick={() => void change(() => setExpanded(open ? (paperParam ? "__collapsed__" : null) : key))}
                                  >
                                    {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                                    <span>{paper.title}</span>
                                  </button>
                                  <p className="evidence-meta">
                                    {paper.publicationYear ?? t("Chưa rõ năm")} · {paper.fullTextAvailable ? t("Có toàn văn") : t("No PDF yet")} · {paper.extractionCount} {t("bản trích xuất")}
                                  </p>
                                  {!readOnly && !paper.fullTextAvailable && (
                                    <ProjectPdfUploadButton
                                      projectId={projectId}
                                      paperId={paper.paperId}
                                      label={t("Add PDF")}
                                      variant="outline"
                                      size="xs"
                                      className="mt-1.5"
                                    />
                                  )}
                                  {!paper.eligible && <p className="evidence-warning">{paper.eligibilityReason}</p>}
                                </th>
                                <td>
                                  {paper.questions.length ? (
                                    <ul className="evidence-rq-list">
                                      {paper.questions.map(question => (
                                        <li key={question.id}>{question.text}</li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <CompactText />
                                  )}
                                </td>
                                <td>
                                  <CompactText value={highlights?.methodology} />
                                </td>
                                <td>
                                  {highlights?.findingKind && highlights.findingKind !== "FINDING" && (
                                    <EvidenceKindTag kind={highlights.findingKind} />
                                  )}
                                  <CompactText value={highlights?.finding} />
                                </td>
                                <td>
                                  <CompactText value={highlights?.limitations} />
                                </td>
                                <td>
                                  {paper.extractionCount > 0 ? (
                                    toCheck === 0 ? (
                                      <VerificationBadge status="VERIFIED" />
                                    ) : (
                                      <button
                                        type="button"
                                        className="evidence-check-link"
                                        onClick={() => void change(() => setExpanded(key))}
                                      >
                                        {toCheck} {t("bản cần kiểm chứng")}
                                      </button>
                                    )
                                  ) : paper.autoExtraction === "RUNNING" ? (
                                    <span className="evidence-missing">{t("AI đang tự trích xuất…")}</span>
                                  ) : paper.autoExtraction === "FAILED" ? (
                                    <span className="evidence-missing">{t("Tự trích xuất chưa thành công, sẽ thử lại sau")}</span>
                                  ) : paper.autoExtraction === "UNAVAILABLE" ? (
                                    <span className="evidence-missing">{t("Không đủ nội dung để AI trích xuất")}</span>
                                  ) : (
                                    <span className="evidence-missing">{t("Chưa có trích xuất")}</span>
                                  )}
                                </td>
                              </tr>
                              {open && (
                                <tr className="evidence-expanded">
                                  <td colSpan={6}>
                                    <PaperExtractions projectId={projectId} paper={paper} readOnly={readOnly} onEdit={edit} />
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
              {!paperParam && (
                <div className="research-pagination" aria-label={t("Phân trang bài báo")}>
                  <span>
                    {workspace.data?.total} {t("bài báo · Trang")} {page}
                  </span>
                  <Button
                    variant="ghost"
                    disabled={page === 1}
                    onClick={() =>
                      void change(() => {
                        setPage(value => value - 1);
                        setExpanded(null);
                      })
                    }
                  >
                    {t("Previous")}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={!workspace.data?.hasNext}
                    onClick={() =>
                      void change(() => {
                        setPage(value => value + 1);
                        setExpanded(null);
                      })
                    }
                  >
                    {t("Next")}
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** The per-column summary of a set of overview entries, the first entry that fills each column winning. */
function highlightsOf(entries: ResearchSynthesisPaper["entries"]): ResearchSynthesisPaper["highlights"] {
  if (!entries.length) return undefined;
  const finding = entries.find(entry => !entry.evidenceKind || entry.evidenceKind === "FINDING") ?? entries[0]!;
  return {
    methodology: entries.find(entry => entry.methodology.trim())?.methodology ?? "",
    finding: finding.claim,
    ...(finding.evidenceKind ? { findingKind: finding.evidenceKind } : {}),
    limitations: entries.find(entry => entry.limitations.trim())?.limitations ?? "",
  };
}

function CompactText({ value }: { value?: string }) {
  return value ? <p className="evidence-cell-text">{value}</p> : <span className="evidence-missing">—</span>;
}

function PaperExtractions({
  projectId,
  paper,
  readOnly,
  onEdit,
}: {
  projectId: string;
  paper: ResearchSynthesisPaper;
  readOnly: boolean;
  onEdit: (item?: ProjectEvidence, paperId?: string) => void;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const data = useResearchResource(projectId, ["paper-extractions", paper.paperId, page], () =>
    researchApi.evidence(projectId, { paperId: paper.paperId, page, pageSize: 10 }),
  );
  return (
    <div className="evidence-paper-details">
      <header>
        <h4>{t("Trích xuất của bài báo")}</h4>
        <div className="research-actions">
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(paper.paperId)}`}>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Mở nguồn")}
            </Link>
          </Button>
          {!readOnly && paper.eligible && (
            <Button variant="ghost" size="sm" onClick={() => onEdit(undefined, paper.paperId)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Thêm trích xuất")}
            </Button>
          )}
        </div>
      </header>
      {data.isLoading ? (
        <WorkspaceLoading />
      ) : data.isError ? (
        <WorkspaceError error={data.error} retry={() => void data.refetch()} />
      ) : !data.data?.items.length ? (
        <p className="research-help">{t("Chưa có trích xuất. Bắt đầu với một phát hiện có thể đối chiếu từ nguồn.")}</p>
      ) : (
        <ul className="evidence-quick-list">
          {data.data.items.map(item => (
            <QuickExtraction key={item.id} projectId={projectId} item={item} readOnly={readOnly} onEdit={() => onEdit(item)} />
          ))}
        </ul>
      )}
      {(page > 1 || data.data?.hasNext) && (
        <div className="research-pagination">
          <Button
            variant="ghost"
            disabled={page === 1}
            onClick={async () => {
              if (await canLeaveWorkspace()) setPage(value => value - 1);
            }}
          >
            {t("Trích xuất trước")}
          </Button>
          <span>{page}</span>
          <Button
            variant="ghost"
            disabled={!data.data?.hasNext}
            onClick={async () => {
              if (await canLeaveWorkspace()) setPage(value => value + 1);
            }}
          >
            {t("Trích xuất sau")}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * One extraction, checkable in one click: the claim and its source passage are shown inline, so the reader can
 * compare them and mark the extraction as matching the source (or not) without opening the full review form.
 */
function QuickExtraction({ projectId, item, readOnly, onEdit }: { projectId: string; item: ProjectEvidence; readOnly: boolean; onEdit: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const command = useResearchCommand(projectId);
  const status = item.verificationStatus ?? "NEEDS_VERIFICATION";
  const checkable = !readOnly && status !== "VERIFIED" && status !== "REVISIT";
  const review = (state: "ACCEPTED" | "REJECTED") =>
    void command.mutateAsync(() =>
      researchApi.reviewEvidence(projectId, item.id, {
        expectedVersion: item.version,
        state,
        ...(state === "ACCEPTED" ? { sourceConfirmed: true } : {}),
        rationale: state === "ACCEPTED" ? "Đã đối chiếu nội dung trích xuất với nguồn." : "Nội dung trích xuất không khớp với nguồn.",
      }),
    ).catch(() => undefined);
  return (
    <li className="evidence-quick-record" data-extraction-id={item.id}>
      <div className="evidence-quick-row">
        <div className="evidence-quick-main">
          {item.evidenceKind && <EvidenceKindTag kind={item.evidenceKind} />}
          <p className="evidence-record-claim">{item.claim}</p>
          {item.quotation && (
            <blockquote className="evidence-quick-quote">
              {item.quotation}
              {item.locator && <cite> · {item.locator}</cite>}
            </blockquote>
          )}
        </div>
        <div className="evidence-quick-actions">
          {checkable ? (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={command.isPending || item.sourceNeedsReview}
                title={t("Bạn đã đối chiếu nội dung này với nguồn và thấy khớp")}
                onClick={() => review("ACCEPTED")}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {t("Đúng với nguồn")}
              </Button>
              <Button size="sm" variant="ghost" disabled={command.isPending} onClick={() => review("REJECTED")}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t("Sai")}
              </Button>
            </>
          ) : (
            <VerificationBadge status={status} />
          )}
          <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(value => !value)}>
            {open ? t("Ẩn chi tiết") : t("Chi tiết")}
          </Button>
        </div>
      </div>
      {command.isError && <WorkspaceError error={command.error} />}
      {open && <EvidenceDetail projectId={projectId} item={item} readOnly={readOnly} onEdit={onEdit} />}
    </li>
  );
}

/** One switch for how extractions are shown: a row per paper, grouped by research question, or the comparison matrix. */
export function ExtractionLayoutSwitch({
  active,
  onPick,
  matrixAvailable = true,
}: {
  active: "papers" | "questions" | "matrix";
  onPick: (layout: "papers" | "questions" | "matrix") => void;
  matrixAvailable?: boolean;
}) {
  const { t } = useI18n();
  const options: Array<["papers" | "questions" | "matrix", string]> = [
    ["papers", "Theo bài báo"],
    ["questions", "By research question"],
    ...(matrixAvailable ? [["matrix", "Comparison matrix"] as ["matrix", string]] : []),
  ];
  return (
    <div className="evidence-segment" role="group" aria-label={t("Cách xem trích xuất")}>
      {options.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={active === key} onClick={() => { if (active !== key) onPick(key); }}>
          {t(label)}
        </button>
      ))}
    </div>
  );
}
