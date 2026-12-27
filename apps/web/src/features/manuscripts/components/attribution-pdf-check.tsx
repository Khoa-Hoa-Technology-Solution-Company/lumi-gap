import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { pdfContactIssues, type AuthorContactIssue } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { inspectPdfIdentity, readPdfIdentity, type AuthorPdfIdentity } from "../attribution-pdf-check";
import { manuscriptsApi } from "../manuscripts.api";

export function ContactWarnings({ issues, source, onSync }: {
  issues: AuthorContactIssue[]; source: "PDF" | "LaTeX"; onSync?: () => void;
}) {
  const vi = useI18n().language === "vi";
  if (!issues.length) return null;
  return <div className="space-y-1 break-words text-sm" role="status">
    {issues.map(({ field, actual, expected, blocking }, i) => {
      const label = field === "email" ? "Email" : field === "orcid" ? "ORCID" : vi ? "Đơn vị" : "Affiliation";
      return <p key={i} className={blocking ? "font-medium text-destructive" : "text-foreground"}>
        {vi ? label + " trong " + source + " (" + actual + ") khác bản khai" : label + " in " + source + " (" + actual + ") differs from the declaration"}
        {expected ? " (" + expected + ")" : ""}. {blocking
          ? (vi ? "Hãy sửa và biên dịch lại trước khi gửi." : "Correct and recompile before sending.")
          : (vi ? "Hãy kiểm tra lại." : "Please review.")}
      </p>;
    })}
    {onSync && <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={onSync}>
      {vi ? "Đồng bộ thông tin từ bản khai" : "Sync details from declaration"}
    </button>}
  </div>;
}

interface SnapshotPdf {
  projectId: string; manuscriptId: string; snapshotId: string; viewerId?: string;
}

function useSnapshotPdf({ viewerId, projectId, manuscriptId, snapshotId }: SnapshotPdf, enabled: boolean) {
  return useQuery({
    queryKey: ["attribution-pdf-check", viewerId, projectId, manuscriptId, snapshotId],
    queryFn: () => manuscriptsApi.attributionDocument(projectId, manuscriptId, snapshotId),
    enabled, gcTime: 0, staleTime: Infinity, retry: false,
  });
}

function usePdfText(blob: Blob | undefined, cacheKey: (string | undefined)[]) {
  return useQuery({
    queryKey: ["attribution-pdf-text", ...cacheKey],
    queryFn: () => readPdfIdentity(blob!),
    enabled: !!blob, gcTime: 0, staleTime: Infinity, retry: false,
  });
}

export function useSubmissionPdfScan(key: SnapshotPdf, enabled: boolean) {
  const pdf = useSnapshotPdf(key, enabled);
  const scan = usePdfText(enabled ? pdf.data : undefined, [key.viewerId, key.projectId, key.manuscriptId, key.snapshotId]);
  return { loading: enabled && (pdf.isFetching || scan.isFetching), firstPage: scan.data?.firstPage };
}

export function AttributionPdfCheck(props: SnapshotPdf & AuthorPdfIdentity & { onSync?: () => void }) {
  const { projectId, manuscriptId, snapshotId, viewerId, anonymous } = props;
  const vi = useI18n().language === "vi";
  const [url, setUrl] = useState<string>();
  const pdf = useSnapshotPdf(props, true);
  useEffect(() => {
    if (!pdf.data) return;
    const link = URL.createObjectURL(pdf.data);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [pdf.data]);
  return <div className="space-y-1.5 rounded-md border bg-muted/40 p-3 text-sm leading-relaxed" role="status">
    {pdf.isFetching && <p>{vi ? "Đang tải PDF…" : "Loading PDF…"}</p>}
    {pdf.isError && <p>{vi ? "Chưa tải được PDF. Hãy kiểm tra thủ công." : "Could not load the PDF. Check it manually."}</p>}
    {pdf.data && <PdfIdentityWarnings blob={pdf.data} cacheKey={[viewerId, projectId, manuscriptId, snapshotId]}
      identity={props} onSync={props.onSync} />}
    <p>{anonymous
      ? (vi ? "Kiểm tra cả hình ảnh, lời cảm ơn và thuộc tính tệp. Chế độ này không tự xóa tên trong PDF." : "Check images, acknowledgments and file properties. This mode does not redact the PDF.")
      : (vi ? "Đối chiếu tên, thứ tự và lời cảm ơn theo mẫu nơi nộp." : "Check names, order and acknowledgments against the venue template.")}</p>
    {url && <a href={url} target="_blank" rel="noreferrer" className="inline-block text-primary underline">{vi ? "Mở PDF của phiên bản này" : "Open this version’s PDF"}</a>}
  </div>;
}

export function PdfIdentityWarnings({ blob, cacheKey, identity, compact = false, onSync }: {
  onSync?: () => void;
  blob: Blob; cacheKey: (string | undefined)[]; identity: AuthorPdfIdentity; compact?: boolean;
}) {
  const vi = useI18n().language === "vi";
  const { anonymous, authors, acknowledged, affiliations } = identity;
  const scan = usePdfText(blob, cacheKey);
  const issues = !anonymous && scan.data ? pdfContactIssues(scan.data.firstPage, identity.declared ?? []) : [];
  const result = scan.data && inspectPdfIdentity(scan.data, authors, acknowledged, affiliations);
  const risks = result && anonymous ? [
    result.name && (vi ? "tên người" : "names"),
    result.contact && (vi ? "email hoặc ORCID" : "email or ORCID"),
    result.institution && (vi ? "đơn vị công tác" : "affiliations"),
    result.acknowledgements && (vi ? "lời cảm ơn" : "acknowledgments"),
    result.metadata && (vi ? "tên tác giả trong thuộc tính PDF" : "PDF author metadata"),
  ].filter(Boolean).join(", ") : "";
  const incomplete = scan.isError || result?.incomplete;
  const missing = !anonymous && authors.length > 0 && result?.bylineUncertain;
  if (!issues.length && !risks && !missing && !incomplete && (!scan.isFetching || compact)) return null;
  return <div role="status" className={compact
    ? "flex-none space-y-1 border-b border-border bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground"
    : "space-y-1.5"}>
    {scan.isFetching && <p>{vi ? "Đang kiểm tra PDF…" : "Checking PDF…"}</p>}
    <ContactWarnings issues={issues} source="PDF" onSync={onSync} />
    {risks && <p className="font-medium text-destructive">{vi ? "PDF có thể lộ danh tính qua " : "Possible identity clues in "}{risks}.</p>}
    {missing && <p className="font-medium">{vi
      ? "Chưa tìm thấy đủ tên theo đúng thứ tự trên trang đầu. Kiểm tra dòng tác giả hoặc trang tiêu đề riêng."
      : "Could not locate all names in order on page one. Check the byline or separate title page."}</p>}
    {incomplete && <p>{vi ? "Không đọc được đầy đủ PDF. Hãy kiểm tra thủ công." : "PDF inspection was incomplete. Check it manually."}</p>}
  </div>;
}
