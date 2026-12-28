import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileCheck2, FileWarning, Loader2, ShieldAlert, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "@/features/manuscripts/manuscripts.api";

const SHA256_RE = /^[a-f0-9]{64}$/i;

async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function formatDateTime(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatCreditRole(role: string): string {
  return role
    .toLowerCase()
    .split("_")
    .map(part => (part ? part[0]!.toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

export function VerifyManuscriptPage() {
  const { t, language } = useI18n();
  const [params, setParams] = useSearchParams();
  const activeHash = (params.get("sha256") ?? "").trim().toLowerCase();
  const [hashInput, setHashInput] = useState(activeHash);
  const [submitted, setSubmitted] = useState<{ sha256: string; fileName?: string } | null>(null);
  const [hashing, setHashing] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const fileRequest = useRef(0);

  useEffect(() => {
    setHashInput(current => activeHash || (SHA256_RE.test(current) ? "" : current));
  }, [activeHash]);

  const verification = useQuery({
    queryKey: ["manuscript-pdf-verify", activeHash],
    queryFn: () => manuscriptsApi.verifyPdfHash(activeHash),
    enabled: SHA256_RE.test(activeHash),
    retry: false,
    staleTime: 60_000,
  });

  const submitHash = (candidate: string, fileName?: string) => {
    const normalized = candidate.trim().toLowerCase();
    setHashInput(normalized);
    if (!SHA256_RE.test(normalized)) {
      setValidationError(t("Please enter a valid 64-character SHA-256 hash."));
      setSubmitted(null);
      setParams({}, { replace: true });
      return;
    }
    setValidationError("");
    setSubmitted({ sha256: normalized, fileName });
    setParams({ sha256: normalized }, { replace: true });
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const request = ++fileRequest.current;
    setSubmitted(null);
    setValidationError("");
    setHashing(true);
    try {
      const digest = await computeFileSha256(file);
      if (request === fileRequest.current) submitHash(digest, file.name);
    } catch {
      if (request === fileRequest.current) {
        setParams({}, { replace: true });
        setValidationError(t("Verification service is temporarily unavailable. Please try again."));
      }
    } finally {
      if (request === fileRequest.current) setHashing(false);
    }
  };

  const result = verification.data;
  const checkedFile = submitted?.sha256 === result?.sha256 ? submitted?.fileName : undefined;

  useEffect(() => {
    if (result && submitted?.sha256 === result.sha256 && !hashing && !verification.isFetching) {
      resultRef.current?.focus();
    }
  }, [result, submitted, hashing, verification.isFetching]);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 sm:py-14" data-no-i18n>
      <header className="mb-6">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>LumiGap · SHA-256</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
          {t("Verify Manuscript Authorship")}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {t("Check whether a PDF matches a verified LumiGap authorship snapshot using its SHA-256 cryptographic fingerprint.")}
        </p>
      </header>

      <section className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <div
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center transition-colors ${
            dragActive
              ? "border-primary bg-primary/5"
              : "border-border bg-muted/25 hover:border-primary/50"
          }`}
          onDragOver={event => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={event => {
            event.preventDefault();
            setDragActive(false);
            const dropped = event.dataTransfer.files?.[0];
            void handleFile(dropped);
          }}
        >
          <Upload className="mb-2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">
            {t("Drop a PDF file here or choose from your device")}
          </p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {t("Computed locally in your browser — your PDF is never uploaded to LumiGap servers.")}
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="sr-only"
            onChange={event => {
              void handleFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3"
            disabled={hashing}
            onClick={() => fileInputRef.current?.click()}
          >
            {hashing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="mr-1.5 h-3.5 w-3.5" />}
            {hashing ? t("Computing SHA-256 locally…") : t("Choose PDF file")}
          </Button>
        </div>

        <form
          className="mt-5 space-y-2"
          onSubmit={event => {
            event.preventDefault();
            submitHash(hashInput);
          }}
        >
          <label htmlFor="verify-sha256-input" className="block text-xs font-medium text-foreground">
            {t("Or enter SHA-256 fingerprint")}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="verify-sha256-input"
              value={hashInput}
              onChange={event => {
                setHashInput(event.target.value);
                if (validationError) setValidationError("");
              }}
              placeholder="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
              className="font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" size="sm" className="h-9 shrink-0 px-4" disabled={hashing || verification.isFetching}>
              {verification.isFetching ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              {t("Check hash")}
            </Button>
          </div>
          {validationError ? (
            <p role="alert" className="text-xs text-destructive">
              {validationError}
            </p>
          ) : null}
        </form>
      </section>

      {hashing || verification.isFetching ? (
        <section role="status" className="mt-5 flex items-center gap-2.5 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>{t("Checking verification record…")}</span>
        </section>
      ) : verification.isError ? (
        <section role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
          <span>{t("Verification service is temporarily unavailable. Please try again.")}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void verification.refetch()}>{t("Try again")}</Button>
        </section>
      ) : result ? (
        <section
          ref={resultRef}
          tabIndex={-1}
          role="status"
          className={`mt-5 rounded-xl border p-5 shadow-sm sm:p-6 ${
            result.status === "VERIFIED"
              ? "border-emerald-500/30 bg-emerald-500/[0.06]"
              : result.status === "UNVERIFIED_DRAFT"
                ? "border-amber-500/30 bg-amber-500/[0.06]"
                : "border-border bg-card"
          }`}
        >
          <div className="flex items-start gap-3">
            {result.status === "VERIFIED" ? (
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : result.status === "UNVERIFIED_DRAFT" ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            ) : (
              <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-foreground">
                {result.status === "VERIFIED"
                  ? t("Verified LumiGap Manuscript")
                  : result.status === "UNVERIFIED_DRAFT"
                    ? t("Unverified Draft Snapshot")
                    : t("No Verified Record Found")}
              </h2>
              {checkedFile && <p className="mt-1 break-all text-xs font-medium text-foreground">{checkedFile}</p>}
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {result.status === "VERIFIED"
                  ? t("This PDF matches an authenticated LumiGap compilation whose co-author list was confirmed by the research team.")
                  : result.status === "UNVERIFIED_DRAFT"
                    ? t("This PDF matches a LumiGap compilation, but co-author attribution was not completed for this version.")
                    : t("No LumiGap manuscript compilation matches this SHA-256 hash. Removing a draft watermark, editing the PDF, or recompiling outside LumiGap produces a different fingerprint.")}
              </p>

              <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {result.sourceVersion !== undefined ? (
                  <div>
                    <dt className="text-muted-foreground">{t("Source revision")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground">v{result.sourceVersion}</dd>
                  </div>
                ) : null}
                {result.compiledAt ? (
                  <div>
                    <dt className="text-muted-foreground">{t("Compiled")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{formatDateTime(result.compiledAt, language)}</dd>
                  </div>
                ) : null}
                {result.verifiedAt ? (
                  <div>
                    <dt className="text-muted-foreground">{t("Verified")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{formatDateTime(result.verifiedAt, language)}</dd>
                  </div>
                ) : null}
              </dl>

              {result.status === "VERIFIED" && result.doubleBlind && (
                <p className="text-sm text-muted-foreground">
                  {language === "vi" ? "Tên tác giả được ẩn trong bản phản biện này." : "Author names are hidden for anonymous review."}
                </p>
              )}
              {result.status === "VERIFIED" && result.authors?.length ? (
                <div className="mt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("Confirmed authors")} ({result.authors.length})
                  </h3>
                  <ol className="mt-2 divide-y divide-border rounded-lg border border-border/80 bg-background/80">
                    {result.authors.map(author => (
                      <li key={`${author.order}-${author.name}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                        <span className="font-medium text-foreground">
                          {author.order}. {author.name}
                        </span>
                        {author.creditRoles.length ? (
                          <span className="flex flex-wrap gap-1">
                            {author.creditRoles.map(role => (
                              <span
                                key={role}
                                className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                              >
                                {formatCreditRole(role)}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {language === "vi" ? "Danh sách được lấy từ bản khai quyền tác giả đã xác nhận của phiên bản này." : "These names come from the confirmed authorship declaration for this version."}
                  </p>
                </div>
              ) : null}
              <details className="mt-4 rounded-md border border-border/80 bg-background/80 px-3 py-2 text-xs">
                <summary className="cursor-pointer font-medium text-foreground">SHA-256</summary>
                <p className="mt-2 break-all font-mono text-muted-foreground">{result.sha256}</p>
              </details>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
