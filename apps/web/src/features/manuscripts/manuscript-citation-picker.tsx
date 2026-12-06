import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BookMarked, BookOpen, CheckCircle2, ExternalLink, FileCode2, FileText, Search, ShieldAlert } from "lucide-react";
import type { InsertManuscriptCitationInput, ManuscriptCitationPolicy, ManuscriptReference } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";

export type BibliographyMode = "bibtex" | "natbib" | "biblatex" | "manual" | "unconfigured";

export interface BibliographySetupInfo {
  mode: BibliographyMode;
  supportedCommands: Array<"\\cite" | "\\citep" | "\\citet" | "\\autocite" | "\\parencite" | "\\textcite">;
  bibFiles: string[];
  warning: string | null;
}

export function detectBibliographySetup(texSources: string[], bibFilePaths: string[]): BibliographySetupInfo {
  const combined = texSources.join("\n");
  const usesBiblatex = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bbiblatex\b[^}]*\}|\\addbibresource\s*\{|\\printbibliography\b/.test(combined);
  const usesNatbib = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bnatbib\b[^}]*\}|\\bibliographystyle\s*\{\s*(?:plainnat|abbrvnat|unsrtnat|elsarticle-harv|agsm|apa)\s*\}/.test(combined);
  const usesBibtex = /\\bibliography\s*\{[^}]+\}|\\bibliographystyle\s*\{[^}]+\}/.test(combined);
  const usesManualThebibliography = /\\begin\s*\{thebibliography\}/.test(combined);

  if (usesBiblatex) {
    return {
      mode: "biblatex",
      supportedCommands: ["\\cite", "\\autocite", "\\parencite", "\\textcite"],
      bibFiles: bibFilePaths.length ? bibFilePaths : ["references.bib"],
      warning: null,
    };
  }
  if (usesNatbib) {
    return {
      mode: "natbib",
      supportedCommands: ["\\cite", "\\citep", "\\citet"],
      bibFiles: bibFilePaths.length ? bibFilePaths : ["references.bib"],
      warning: null,
    };
  }
  if (usesBibtex) {
    return {
      mode: "bibtex",
      supportedCommands: ["\\cite"],
      bibFiles: bibFilePaths.length ? bibFilePaths : ["references.bib"],
      warning: null,
    };
  }
  if (usesManualThebibliography) {
    return {
      mode: "manual",
      supportedCommands: ["\\cite"],
      bibFiles: bibFilePaths,
      warning:
        "Bản thảo đang sử dụng môi trường \\begin{thebibliography} thủ công. LumiGap vẫn lưu mục BibTeX vào references.bib mà không ghi đè preamble của bạn; để tự động biên dịch từ references.bib, hãy thay bằng \\bibliographystyle{plain} và \\bibliography{references}.",
    };
  }
  return {
    mode: "unconfigured",
    supportedCommands: ["\\cite"],
    bibFiles: bibFilePaths.length ? bibFilePaths : ["references.bib"],
    warning:
      "Tệp LaTeX chưa khai báo \\bibliography{references} hoặc \\printbibliography. LumiGap vẫn chèn lệnh \\cite{...} và cập nhật references.bib an toàn mà không tự ý sửa cấu trúc preamble của bạn.",
  };
}

export function extractCitedKeysFromTex(texSources: string[]): Set<string> {
  const keys = new Set<string>();
  for (const text of texSources) {
    const uncommented = text
      .split(/\r?\n/)
      .map(line => line.replace(/(?<!\\)%.*$/, ""))
      .join("\n");
    for (const match of uncommented.matchAll(/\\(?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]+)\}/g)) {
      for (const raw of match[1]!.split(",")) {
        const key = raw.trim();
        if (key && key !== "*") keys.add(key);
      }
    }
  }
  return keys;
}

export function extractKeysFromBib(bibContent?: string): Set<string> {
  const keys = new Set<string>();
  if (!bibContent) return keys;
  for (const match of bibContent.matchAll(/@[A-Za-z]+\s*\{\s*([^,\s]+)\s*,/g)) {
    const key = match[1]?.trim();
    if (key) keys.add(key);
  }
  return keys;
}

export function resolveReferenceCitationPolicy(ref: ManuscriptReference): ManuscriptCitationPolicy {
  if (ref.citationPolicy) return ref.citationPolicy;
  if (ref.screeningStatus === "BACKGROUND") return "BACKGROUND_REFERENCE";
  if (ref.screeningStatus === "EXCLUDED") return "EXCLUDED_EXCEPTION_REQUIRED";
  if (ref.awaitingFullText || ref.legacyNeedsAudit) return "NEEDS_SCREENING";
  if (ref.eligible === true) return "APPROVED";
  if (ref.eligible === false) return "NEEDS_SCREENING";
  if (ref.screeningStatus === "INCLUDED") return "APPROVED";
  return "NEEDS_SCREENING";
}

function screeningStatusBadge(ref: ManuscriptReference, policy: ManuscriptCitationPolicy, isVi: boolean): { label: string; tone: string } {
  if (policy === "APPROVED") {
    return {
      label: isVi ? "Đã duyệt · Đủ ĐK minh chứng" : "Approved · Evidence-eligible",
      tone: "included",
    };
  }
  if (policy === "BACKGROUND_REFERENCE") {
    return {
      label: isVi ? "Tài liệu nền (tham khảo)" : "Background reference",
      tone: "background",
    };
  }
  if (policy === "EXCLUDED_EXCEPTION_REQUIRED") {
    return {
      label: isVi ? "Đã loại · Không dùng làm minh chứng" : "Excluded · Not study evidence",
      tone: "excluded",
    };
  }
  if (ref.awaitingFullText) {
    return {
      label: isVi ? "Chờ sàng lọc toàn văn" : "Awaiting full-text screening",
      tone: "pending",
    };
  }
  if (ref.legacyNeedsAudit) {
    return {
      label: isVi ? "Dữ liệu cũ · Cần kiểm tra" : "Legacy record · Needs audit",
      tone: "pending",
    };
  }
  if (
    ref.screeningStatus === "NEEDS_RESOLUTION" ||
    ref.screeningStatus === "CONSENSUS_REQUIRED" ||
    ref.screeningStatus === "CONSENSUS_IN_PROGRESS" ||
    ref.screeningStatus === "ADJUDICATING"
  ) {
    return {
      label: isVi ? "Đang bất đồng · Cần thống nhất" : "Conflict · Needs consensus",
      tone: "conflict",
    };
  }
  return {
    label: isVi ? "Chưa duyệt" : "Not approved",
    tone: "undecided",
  };
}

function evidenceLabel(ref: ManuscriptReference, isVi: boolean) {
  const status = ref.evidenceStatus ?? "NOT_STARTED";
  const count = ref.extractionCount ?? 0;
  const verified = ref.verifiedCount ?? 0;
  if (status === "COMPLETED") return isVi ? `Minh chứng: Đã kiểm chứng (${verified}/${count})` : `Evidence: Verified (${verified}/${count})`;
  if (status === "AI_SUGGESTED") return isVi ? `Minh chứng: AI gợi ý · Cần kiểm chứng (${count})` : `Evidence: AI suggested · Needs verification (${count})`;
  if (status === "IN_PROGRESS") return isVi ? `Minh chứng: Đang phân tích (${count})` : `Evidence: In progress (${count})`;
  return isVi ? "Minh chứng: Chưa phân tích" : "Evidence: Not analyzed";
}

export function ManuscriptCitationPicker({
  open,
  onOpenChange,
  projectId,
  references,
  isLoading,
  citedKeys,
  bibKeys,
  compiledSuccess,
  bibSetup,
  canInsert,
  busy,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  references: ManuscriptReference[];
  isLoading: boolean;
  citedKeys: Set<string>;
  bibKeys: Set<string>;
  compiledSuccess: boolean;
  bibSetup: BibliographySetupInfo;
  canInsert: boolean;
  busy: boolean;
  onInsert: (paperId: string, command: string, options?: Omit<InsertManuscriptCitationInput, "paperId">) => Promise<boolean | string | void>;
}) {
  const { t, language } = useI18n();
  const isVi = language !== "en";
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"SELECTED" | "CITED">("SELECTED");
  const [command, setCommand] = useState<string>("\\cite");
  const [insertError, setInsertError] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setInsertError(null);
    }
    onOpenChange(nextOpen);
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return references.filter(ref => {
      const policy = resolveReferenceCitationPolicy(ref);
      const inBib = Boolean(ref.inBib || bibKeys.has(ref.citationKey));
      const inTex = Boolean(ref.citedInTex || citedKeys.has(ref.citationKey));
      if (tab === "SELECTED" && policy !== "APPROVED") return false;
      if (tab === "CITED" && !inBib && !inTex) return false;
      if (!needle) return true;
      const haystack = `${ref.title} ${ref.authors.join(" ")} ${ref.doi ?? ""} ${ref.year ?? ""} ${ref.journalName ?? ""} ${ref.citationKey}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [references, query, tab, bibKeys, citedKeys]);

  const approvedCount = useMemo(
    () => references.filter(r => resolveReferenceCitationPolicy(r) === "APPROVED").length,
    [references],
  );
  const citedCount = useMemo(
    () => references.filter(r => r.inBib || bibKeys.has(r.citationKey) || r.citedInTex || citedKeys.has(r.citationKey)).length,
    [references, bibKeys, citedKeys],
  );

  const setupWarning = bibSetup.warning
    ? isVi
      ? bibSetup.warning
      : bibSetup.mode === "manual"
        ? "This manuscript uses a manual \\begin{thebibliography} environment. LumiGap still saves BibTeX entries into references.bib without overwriting your preamble; to compile automatically from references.bib, replace it with \\bibliographystyle{plain} and \\bibliography{references}."
        : "The LaTeX file does not declare \\bibliography{references} or \\printbibliography yet. LumiGap still inserts \\cite{...} and updates references.bib safely without altering your preamble."
    : null;

  const submitInsert = async (paperId: string, options?: Omit<InsertManuscriptCitationInput, "paperId">) => {
    setInsertError(null);
    const result = await onInsert(paperId, command, options);
    if (result === true || result === undefined) {
      onOpenChange(false);
    } else if (typeof result === "string" && result.trim().length > 0) {
      setInsertError(result);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent closeLabel={isVi ? "Đóng" : "Close"} className="writing-citation-picker-dialog" data-no-i18n>
        <div className="writing-citation-picker-header">
          <DialogTitle>{isVi ? "Trích dẫn tài liệu" : "Cite literature"}</DialogTitle>
          <DialogDescription>
            {isVi ? (
              <>
                Chỉ cho phép trích dẫn các tài liệu <strong>Đã duyệt</strong> bởi nhóm theo kết quả sàng lọc có hiệu lực và đồng bộ BibTeX vào{" "}
                <code>{bibSetup.bibFiles[0] ?? "references.bib"}</code>. Việc nhóm duyệt tài liệu không đồng nghĩa mọi nhận định trong bài đã được kiểm chứng độc lập.
              </>
            ) : (
              <>
                Only <strong>Approved</strong> team-screened papers can be cited, with BibTeX synced into{" "}
                <code>{bibSetup.bibFiles[0] ?? "references.bib"}</code>. Group approval does not automatically verify every scientific claim inside a paper.
              </>
            )}
          </DialogDescription>
        </div>

        <div className="writing-citation-picker-controls">
          <div className="writing-citation-search-wrap">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <Input
              aria-label={isVi ? "Tìm tên bài báo, tác giả hoặc DOI..." : "Search paper title, authors, or DOI..."}
              placeholder={isVi ? "Tìm tên bài báo, tác giả hoặc DOI..." : "Search paper title, authors, or DOI..."}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>

          <div className="writing-citation-filter-bar">
            <div className="writing-citation-tabs" role="tablist" aria-label={isVi ? "Bộ lọc tài liệu trích dẫn" : "Citation literature filter"}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "SELECTED"}
                className={`writing-citation-tab ${tab === "SELECTED" ? "is-active" : ""}`}
                onClick={() => setTab("SELECTED")}
              >
                <span>{isVi ? "Đã duyệt" : "Approved"}</span>
                <small>{approvedCount}</small>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "CITED"}
                className={`writing-citation-tab ${tab === "CITED" ? "is-active" : ""}`}
                onClick={() => setTab("CITED")}
              >
                <span>{isVi ? "Đã trích dẫn" : "Cited"}</span>
                <small>{citedCount}</small>
              </button>
            </div>

            {bibSetup.supportedCommands.length > 1 && (
              <label className="writing-citation-cmd-select">
                <span>{isVi ? "Lệnh LaTeX:" : "LaTeX command:"}</span>
                <select aria-label={isVi ? "Lệnh trích dẫn LaTeX" : "LaTeX citation command"} value={command} onChange={e => setCommand(e.target.value)}>
                  {bibSetup.supportedCommands.map(cmd => (
                    <option key={cmd} value={cmd}>{cmd}&#123;key&#125;</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {setupWarning && (
          <div role="status" className="writing-citation-setup-warning">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{setupWarning}</p>
          </div>
        )}

        {insertError && (
          <div role="alert" className="writing-citation-policy-alert">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{insertError}</p>
          </div>
        )}

        <div className="writing-citation-picker-list" role="region" aria-label={isVi ? "Danh sách tài liệu" : "Paper list"}>
          {isLoading ? (
            <p className="writing-small">{t("Loading references…")}</p>
          ) : !filtered.length ? (
            <div className="writing-citation-empty">
              <BookOpen className="h-6 w-6 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
              <p>
                {references.length === 0
                  ? (isVi ? "Thư viện đề tài chưa có bài báo nào. Hãy thêm tài liệu trong Thư viện trước khi trích dẫn." : "No papers in the Project Library yet. Add references in the Library before citing.")
                  : tab === "SELECTED" && approvedCount === 0 && !query.trim()
                    ? (isVi
                      ? "Chưa có tài liệu nào hoàn tất quy trình sàng lọc để được nhóm duyệt. Hãy đánh giá và duyệt tài liệu trong Thư viện trước khi trích dẫn."
                      : "No papers have completed team screening approval yet. Review and approve papers in the Library before citing.")
                    : (isVi ? "Không tìm thấy bài báo khớp với bộ lọc hiện tại." : "No papers match the current filter.")}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library`} onClick={() => handleOpenChange(false)}>
                    {isVi ? "Đi tới đánh giá tài liệu" : "Go to paper screening"}
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            filtered.map(ref => {
              const policy = resolveReferenceCitationPolicy(ref);
              const badge = screeningStatusBadge(ref, policy, isVi);
              const inBib = Boolean(ref.inBib || bibKeys.has(ref.citationKey));
              const inTex = Boolean(ref.citedInTex || citedKeys.has(ref.citationKey));
              const isCited = inBib || inTex;
              const isResolved = compiledSuccess && inBib && inTex;
              const screeningChangedWhileCited = isCited && (policy !== "APPROVED" || ref.rescreening);
              const screeningLink = `/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(ref.id)}`;

              return (
                <article
                  key={ref.id}
                  className={`writing-citation-card ${policy === "NEEDS_SCREENING" ? "is-blocked" : ""}`}
                  data-paper-id={ref.id}
                  data-citation-policy={policy}
                >
                  <div className="writing-citation-card-main">
                    <div className="writing-citation-card-top">
                      <code className="writing-citation-key">{command}&#123;{ref.citationKey}&#125;</code>
                      <span className={`writing-citation-badge is-screening-${badge.tone}`}>
                        {badge.label}
                      </span>
                      <span className={`writing-citation-badge is-evidence-${(ref.evidenceStatus ?? "NOT_STARTED").toLowerCase()}`}>
                        {evidenceLabel(ref, isVi)}
                      </span>
                      {ref.rescreening && (
                        <span className="writing-citation-badge is-screening-pending">
                          {isVi ? "Đang sàng lọc lại" : "Re-screening"}
                        </span>
                      )}
                      {inBib && (
                        <span className="writing-citation-badge is-in-bib">
                          <FileCode2 className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Có trong .bib" : "In .bib"}
                        </span>
                      )}
                      {inTex && (
                        <span className="writing-citation-badge is-in-tex">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {isVi ? "Đã trích dẫn trong .tex" : "Cited in .tex"}
                        </span>
                      )}
                      {isResolved && (
                        <span className="writing-citation-badge is-compiled">
                          {isVi ? "Đã biên dịch thành công" : "Compiled successfully"}
                        </span>
                      )}
                    </div>

                    <h4>{ref.title}</h4>
                    <p className="writing-citation-meta">
                      {ref.authors.length ? ref.authors.join(", ") : (isVi ? "Chưa rõ tác giả" : "Unknown authors")}
                      {ref.year ? ` (${ref.year})` : (isVi ? " (Chưa rõ năm)" : " (No year)")}
                      {ref.journalName ? ` · ${ref.journalName}` : ""}
                      {ref.doi ? ` · DOI: ${ref.doi}` : ""}
                    </p>

                    {policy === "NEEDS_SCREENING" && (
                      <p className="writing-citation-policy-note" role="status">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          {ref.eligibilityReason
                            ? ref.eligibilityReason
                            : isVi
                              ? "Tài liệu chưa hoàn tất quy trình sàng lọc nên chưa thể chèn qua luồng trích dẫn thông thường."
                              : "This paper has not completed screening and cannot be inserted via the standard citation flow."}
                        </span>
                      </p>
                    )}

                    {screeningChangedWhileCited && (
                      <p className="writing-citation-warning" role="status">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          {policy === "EXCLUDED_EXCEPTION_REQUIRED"
                            ? isVi
                              ? "Tài liệu đã có trong bản thảo nhưng hiện ở trạng thái Đã loại. Bản thảo và mục .bib vẫn được giữ nguyên; hãy rà soát đúng vai trò tham khảo (không dùng làm minh chứng nghiên cứu)."
                              : "This cited paper is currently excluded. Existing manuscript text and .bib entry are preserved; review its contextual role and do not treat it as study evidence."
                            : isVi
                              ? "Trạng thái sàng lọc của tài liệu đã trích dẫn đang mở lại hoặc chưa hoàn tất. Bản thảo được giữ nguyên — hãy rà soát lại sau khi hoàn tất sàng lọc."
                              : "Screening for this cited paper is incomplete or re-opened. Manuscript text is preserved — review after screening completes."}
                        </span>
                      </p>
                    )}

                    {Boolean(ref.metadataWarnings?.length) && (
                      <p className="writing-citation-warning" role="status">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {isVi
                            ? `Cảnh báo metadata: ${ref.metadataWarnings!.join(", ")}. BibTeX sẽ chỉ ghi các trường hiện có, không tự suy diễn dữ liệu thiếu.`
                            : `Metadata warnings: ${ref.metadataWarnings!.join(", ")}. BibTeX writes only available fields without guessing missing values.`}
                        </span>
                      </p>
                    )}

                  </div>

                  <div className="writing-citation-card-actions">
                    {policy === "APPROVED" ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={!canInsert || busy}
                        onClick={() => void submitInsert(ref.id, { citationPurpose: "APPROVED" })}
                      >
                        <BookMarked className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        {isVi ? "Chèn trích dẫn" : "Insert citation"}
                      </Button>
                    ) : (
                      <Button asChild size="sm" variant="outline">
                        <Link to={screeningLink} onClick={() => handleOpenChange(false)}>
                          <ExternalLink className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                          {isVi ? "Đi tới đánh giá tài liệu" : "Go to screening"}
                        </Link>
                      </Button>
                    )}

                    <div className="writing-citation-links">
                      <Link
                        to={screeningLink}
                        className="writing-citation-link"
                        onClick={() => handleOpenChange(false)}
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span>{isVi ? "Bài báo" : "Paper"}</span>
                      </Link>
                      <Link
                        to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&paper=${encodeURIComponent(ref.id)}`}
                        className="writing-citation-link"
                        onClick={() => handleOpenChange(false)}
                      >
                        <FileText className="h-3 w-3" aria-hidden="true" />
                        <span>{isVi ? "Minh chứng" : "Evidence"}</span>
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
