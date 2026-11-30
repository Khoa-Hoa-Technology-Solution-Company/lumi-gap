import { OrcidConflictResolution } from "@/features/academic-profile/components/orcid-conflict-resolution";
import { orcidConflictFromError } from "@/features/academic-profile/orcid-recovery";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, CheckCircle2, Download, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import type { AcademicIdentityLink, OrcidOwnershipConflict } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicProfileApi } from "@/features/academic-profile/api/academic-profile.api";
import { orcidPendingKey } from "@/features/academic-profile/orcid-authorization";

export function OrcidCallbackPage() {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const cache = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  const [parameters] = useState(() => new URLSearchParams(window.location.search));
  const pending = useRef<{ state?: string; userId?: string; createdAt?: number } | null>();
  const request = useRef<{ userId: string; promise: ReturnType<typeof academicProfileApi.completeOrcid> }>();
  const [outcome, setOutcome] = useState<"pending" | "connected" | "cancelled" | "failed" | "duplicate">("pending");
  const [conflict, setConflict] = useState<OrcidOwnershipConflict>();
  const [connectedIdentity, setConnectedIdentity] = useState<AcademicIdentityLink | null>(null);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (pending.current === undefined) {
      try {
        pending.current = JSON.parse(sessionStorage.getItem(orcidPendingKey) ?? "null");
      } catch {
        pending.current = null;
      }
    }
    const state = parameters.get("state");
    const code = parameters.get("code");
    const error = parameters.get("error");
    if (
      !userId ||
      pending.current?.userId !== userId ||
      pending.current.state !== state ||
      !pending.current.createdAt ||
      Date.now() - pending.current.createdAt >= 600000 ||
      !state ||
      parameters.getAll("state").length !== 1 ||
      parameters.getAll("code").length > 1 ||
      parameters.getAll("error").length > 1 ||
      Boolean(code) === Boolean(error)
    ) {
      setOutcome("failed");
      return;
    }
    if (!request.current) {
      sessionStorage.removeItem(orcidPendingKey);
      request.current = {
        userId,
        promise: academicProfileApi.completeOrcid({ state, ...(error ? { error } : { code: code! }) }),
      };
    }
    if (request.current.userId !== userId) {
      setOutcome("failed");
      return;
    }
    let live = true;
    void request.current.promise
      .then(async (result) => {
        await cache.invalidateQueries({ queryKey: ["academic-profile"] });
        if (!live) return;
        if (result.cancelled) {
          setOutcome("cancelled");
        } else {
          setConnectedIdentity(result.identity ?? null);
          setOutcome("connected");
        }
      })
      .catch((err) => {
        if (live) { const found = orcidConflictFromError(err); setConflict(found); setOutcome(found ? "duplicate" : "failed"); }
      });
    return () => {
      live = false;
    };
  }, [cache, parameters, userId]);

  const labels = {
    pending: "Completing ORCID connection…",
    connected: "ORCID connected. You can manage its visibility in your academic profile.",
    cancelled: "ORCID authorization was cancelled. Your existing profile is unchanged.",
    failed: "ORCID connection failed or expired. Return to your profile and try again with the original LumiGap account.",
    duplicate: "ORCID is already linked or your profile changed. Review your identities and start again.",
  };

  const isSandbox = Boolean(connectedIdentity?.profileUrl?.startsWith("https://sandbox.orcid.org/"));
  const orcidHref =
    connectedIdentity?.profileUrl ??
    (connectedIdentity?.identifier ? `https://orcid.org/${connectedIdentity.identifier}` : undefined);

  if (outcome === "duplicate" && conflict) return <OrcidConflictResolution key={userId} conflict={conflict} />;

  return (
    <main className="mx-auto flex min-h-[65vh] max-w-lg flex-col justify-center px-4 py-8" data-no-i18n>
      <section className="space-y-4 rounded-2xl border border-border/85 bg-card p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#A6CE39] text-sm font-bold text-white"
            aria-hidden="true"
          >
            iD
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {outcome === "connected"
                ? isVi
                  ? "Kết nối ORCID thành công"
                  : t("ORCID account connection")
                : t("ORCID account connection")}
            </h1>
            {isSandbox && outcome === "connected" && (
              <Badge variant="outline" className="mt-0.5 text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300">
                ORCID Sandbox
              </Badge>
            )}
          </div>
        </div>

        <div
          role={outcome === "failed" || outcome === "duplicate" ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm leading-6 ${
            outcome === "connected"
              ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
              : outcome === "failed" || outcome === "duplicate"
                ? "border-destructive/30 bg-destructive/5 text-destructive"
                : "border-border bg-muted/25 text-foreground"
          }`}
        >
          {outcome === "pending" ? (
            <Loader2 className="mt-1 h-4 w-4 shrink-0 animate-spin text-primary" />
          ) : outcome === "connected" ? (
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="mt-1 h-4 w-4 shrink-0" />
          )}
          <div className="min-w-0 space-y-1.5">
            <p>{t(labels[outcome])}</p>
            {outcome === "connected" && orcidHref && (
              <a
                href={orcidHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 break-all font-mono text-xs font-medium text-primary hover:underline"
              >
                <span>{orcidHref}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>
        </div>

        {outcome === "connected" && (
          <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 text-xs leading-5 text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">
              {isVi
                ? "Bạn có muốn nhập công trình và thông tin học thuật công khai từ ORCID?"
                : "Would you like to preview and import public works and profile details from ORCID?"}
            </p>
            <p>
              {isVi
                ? "Bạn sẽ xem trước và chọn từng mục trước khi lưu. LumiGap không tự động ghi đè hồ sơ hay tự công khai dữ liệu."
                : "You will preview and select items before saving. LumiGap never auto-overwrites your profile or auto-publishes imported items."}
            </p>
          </div>
        )}

        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>{t("ORCID ownership does not verify lecturer status, affiliation or research expertise.")}</span>
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {outcome === "connected" ? (
            <>
              <Button asChild size="sm" className="gap-1.5">
                <Link to="/profile?tab=academic&orcidImport=1">
                  <Download className="h-3.5 w-3.5" />
                  <span>{isVi ? "Nhập dữ liệu từ ORCID" : "Import data from ORCID"}</span>
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <Link to="/profile?tab=academic">
                  <span>{isVi ? "Để sau" : "Later"}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link to="/profile">{t("Back to academic profile")}</Link>
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}
