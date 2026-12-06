import { useEffect, useMemo, useState } from "react";
import type { ResearchVersion } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { diffContent } from "../content-diff";
import { submissionsApi } from "../api/submissions.api";

function ComparisonPdf({ id, version, heightClass }: {
  id: string;
  version: ResearchVersion;
  heightClass: string;
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<{ url: string } | { failed: true }>();
  const [retry, setRetry] = useState(0);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const { id: revisionId, revisionNumber } = version;

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    submissionsApi.revisionBlob(id, revisionId, controller.signal)
      .then(blob => {
        if (controller.signal.aborted) return;
        if (blob.type !== "application/pdf") {
          setResult({ failed: true });
          return;
        }
        url = URL.createObjectURL(blob);
        setResult({ url });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ failed: true });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, revisionId, retry]);

  return (
    <div className="min-w-0">
      <h4 className="text-sm font-medium">v{revisionNumber}</h4>
      {result && "url" in result ? (
        <iframe
          title={t("Nội dung PDF v") + revisionNumber}
          src={result.url + "#view=FitH&navpanes=0"}
          className={`mt-2 w-full rounded-md border ${heightClass}`}
        />
      ) : result ? (
        <div className="mt-2 space-y-2 rounded-md border p-4 text-sm" role="alert">
          <p className="text-destructive">{t("Không thể mở PDF.")}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setResult(undefined);
            setRetry(value => value + 1);
          }}>
            {t("Retry")}
          </Button>
        </div>
      ) : (
        <div className={`mt-2 grid place-items-center rounded-md border bg-muted/30 text-sm text-muted-foreground ${heightClass}`} role="status">
          {t("Đang tải PDF…")}
        </div>
      )}
      <Button
        type="button"
        className="mt-2"
        size="sm"
        variant="ghost"
        onClick={() => {
          setDownloadFailed(false);
          void submissionsApi.downloadRevision(id, revisionId, revisionNumber).catch(() => setDownloadFailed(true));
        }}
      >
        {t("Tải PDF v")}{revisionNumber}
      </Button>
      {downloadFailed && <p role="alert" className="text-xs text-destructive">{t("Không thể tải tệp PDF. Vui lòng kiểm tra quyền truy cập và thử lại.")}</p>}
    </div>
  );
}

export function ContentComparison({
  id, before, after, expanded = false,
}: { id: string; before?: ResearchVersion; after?: ResearchVersion; expanded?: boolean }) {
  const { t } = useI18n();
  const actor = useAuthStore(state => state.user?.id);
  const diff = useMemo(() => before?.contentSnapshot != null && after?.contentSnapshot != null
    ? diffContent(before.contentSnapshot, after.contentSnapshot)
    : undefined, [before?.contentSnapshot, after?.contentSnapshot]);
  if (!before || !after) return null;

  const textHeightClass = expanded ? "max-h-[max(14rem,calc(100cqh-4rem))]" : "max-h-96";
  if (diff) {
    return (
      <section aria-label={t("Thay đổi nội dung Markdown")} className={`overflow-auto rounded-md border font-mono text-xs leading-6 ${textHeightClass}`}>
        <p className="sticky top-0 bg-background px-3 py-2 font-sans text-xs">+ Thêm · − Xóa · = Giữ nguyên</p>
        {diff.map((line, index) => (
          <div key={index} className={`whitespace-pre-wrap break-words px-3 ${line.kind === "added"
            ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
            : line.kind === "removed"
              ? "bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200"
              : "text-muted-foreground"}`}>
            {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "= "}{line.text || " "}
          </div>
        ))}
      </section>
    );
  }

  if (before.hasPdf && after.hasPdf) {
    const gridClass = expanded ? "md:grid-cols-2" : "lg:grid-cols-2";
    const heightClass = expanded ? "h-[max(18rem,calc(100cqh-5rem))]" : "h-[500px]";
    return (
      <div className={`grid min-w-0 grid-cols-1 gap-4 ${gridClass}`}>
        <ComparisonPdf key={JSON.stringify([actor, id, before.id, "before"])} id={id} version={before} heightClass={heightClass} />
        <ComparisonPdf key={JSON.stringify([actor, id, after.id, "after"])} id={id} version={after} heightClass={heightClass} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{diff === null
        ? "Tài liệu dài. Hai bản được hiển thị cạnh nhau để đối chiếu."
        : "Hai bản có loại nội dung khác nhau."}</p>
      {diff === null && (
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          {[before, after].map((version, index) => (
            <pre key={`${version.id}-${index}`} className={`overflow-y-auto whitespace-pre-wrap break-words rounded-md border p-3 text-xs ${textHeightClass}`}>
              {version.contentSnapshot}
            </pre>
          ))}
        </div>
      )}
    </div>
  );
}
