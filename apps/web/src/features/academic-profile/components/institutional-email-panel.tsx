import { useEffect, useId, useRef, useState } from "react";
import type { InstitutionalEmailVerificationStatus } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useInstitutionalEmailStatus, useRemoveInstitutionalEmail, useRequestInstitutionalEmailChallenge, useVerifyInstitutionalEmail } from "../hooks/use-academic-profile";
import { institutionalEmailIssue } from "../utils/lecturer-verification-form";

function errorKey(error: unknown, verifying = false) {
  const code = (error as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;
  if (code === "INSTITUTIONAL_EMAIL_DOMAIN_UNAPPROVED" || code === "INSTITUTIONAL_EMAIL_VERIFICATION_UNAVAILABLE") return "identity.email.unsupported";
  if (code === "INSTITUTIONAL_EMAIL_UNAVAILABLE") return "identity.email.unavailable";
  if (code === "INVALID_INSTITUTIONAL_EMAIL") return "identity.email.invalid";
  if (code === "VALIDATION_ERROR") return verifying ? "identity.email.badCode" : "identity.email.invalid";
  if (code === "INSTITUTIONAL_EMAIL_COOLDOWN") return "identity.email.cooldown";
  if ((error as { response?: { status?: number } })?.response?.status === 429) return "identity.email.rateLimited";
  return verifying ? "identity.email.badCode" : "identity.email.failed";
}

/** Shared optional mailbox ownership UI; Lecturer employment remains a separate workflow. */
export function InstitutionalEmailPanel({ requiredInstitutionId, institutionName, disabled = false, onBusyChange, onVerified }: {
  requiredInstitutionId?: string;
  institutionName?: string;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onVerified?: (status: InstitutionalEmailVerificationStatus) => void;
}) {
  const { t } = useI18n(), id = useId();
  const actorId = useAuthStore(state => state.user?.id);
  const query = useInstitutionalEmailStatus(), challenge = useRequestInstitutionalEmailChallenge(), verify = useVerifyInstitutionalEmail(), remove = useRemoveInstitutionalEmail();
  const status = query.data;
  const [editing, setEditing] = useState(Boolean(requiredInstitutionId));
  const [email, setEmail] = useState(""), [code, setCode] = useState("");
  const [sent, setSent] = useState(false), [expiresAt, setExpiresAt] = useState(0), [resendAt, setResendAt] = useState(0), [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const initialized = useRef(false);
  const busy = challenge.isPending || verify.isPending || remove.isPending;
  const emailIssue = requiredInstitutionId && email.trim() ? institutionalEmailIssue(email, status) : undefined;
  useEffect(() => {
    initialized.current = false;
    setEmail(""); setCode(""); setSent(false); setError(""); setExpiresAt(0); setResendAt(0); setEditing(Boolean(requiredInstitutionId));
  }, [actorId, requiredInstitutionId]);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!status || initialized.current) return;
    initialized.current = true;
    setEmail(status.email ?? "");
    if (!status.verified && status.email && (status.pending || status.expiresAt)) {
      setEditing(true); setSent(true);
      setExpiresAt(Date.parse(status.expiresAt ?? "") || 0);
      setResendAt(Date.parse(status.resendAt ?? "") || 0);
    }
  }, [status]);
  useEffect(() => {
    if (!editing || !sent && resendAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= Math.max(resendAt, sent ? expiresAt : 0)) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [editing, sent, resendAt, expiresAt]);

  async function send() {
    if (busy || disabled || now < resendAt) return;
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError(t("identity.email.invalid"));
    if (emailIssue) return setError(t(emailIssue, { institution: institutionName ?? status?.institutionName ?? "" }));
    try {
      const result = await challenge.mutateAsync(email.trim().toLowerCase());
      if (result.alreadyVerified) { const refreshed = await query.refetch(); if (refreshed.data) onVerified?.(refreshed.data); setEditing(false); }
      else { setSent(true); setCode(""); setNow(Date.now()); setExpiresAt(Date.parse(result.expiresAt ?? "") || 0); setResendAt(Date.parse(result.resendAt ?? "") || Date.now() + 60_000); }
    } catch (failure) { setError(t(errorKey(failure), { seconds: 60 })); }
  }
  async function confirm() {
    if (busy || disabled || code.length !== 6 || expiresAt && now >= expiresAt) return;
    setError("");
    try {
      const result = await verify.mutateAsync({ code, email: email.trim().toLowerCase() });
      setEditing(false); setSent(false); setCode(""); onVerified?.(result);
    } catch (failure) { setError(t(errorKey(failure, true))); }
  }
  async function unlink() {
    setError("");
    try { await remove.mutateAsync(); setEmail(""); setSent(false); setEditing(false); }
    catch (failure) { setError(t(errorKey(failure))); }
  }

  if (query.isLoading) return <p role="status" className="py-3 text-sm text-muted-foreground">{t("Loading...")}</p>;
  if (query.isError) return <div role="alert" className="space-y-2 text-sm"><p>{t("identity.email.failed")}</p><Button type="button" variant="outline" onClick={() => void query.refetch()}>{t("Try again")}</Button></div>;
  const verified = status?.verified && (!requiredInstitutionId || status.institutionId === requiredInstitutionId);
  const waiting = sent || status?.pending;
  return <section className="space-y-4 py-2" aria-labelledby={`${id}-title`} data-no-i18n>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h3 id={`${id}-title`} className="text-sm font-semibold">{t("identity.email.title")}</h3>
        <p className={`text-sm ${verified ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>{t(verified ? "identity.email.verified" : status?.email && !status.trustedInstitution ? "identity.email.unsupported" : waiting ? "identity.email.pending" : "identity.email.optional")}</p>
        {status?.email && <p className="break-all text-sm">{status.email}</p>}
      </div>
      {!editing && <Button type="button" variant="outline" size="sm" disabled={busy || disabled} onClick={() => { setEditing(true); setError(""); }}>{t(verified ? "identity.email.replace" : "identity.email.add")}</Button>}
    </div>
    {!requiredInstitutionId && <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{t("identity.email.description")}</p>}
    {verified && status?.source === "ACCOUNT" && <p className="text-xs text-muted-foreground">{t("identity.email.primary")}</p>}
    {verified && status?.matchesSelectedInstitution === false && <p className="text-sm leading-6 text-muted-foreground">{t("identity.email.otherInstitution", { institution: status.institutionName ?? "" })}</p>}
    {verified && <p className="text-xs leading-5 text-muted-foreground">{t("identity.email.scope")}</p>}
    {editing && <div className="max-w-xl space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-email`}>{t("identity.email.title")}</Label>
        <Input id={`${id}-email`} type="email" autoComplete="email" maxLength={320} value={email} disabled={busy || disabled} placeholder={t("identity.email.placeholder")} onChange={event => { setEmail(event.target.value); setSent(false); setCode(""); setError(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void send(); } }} />
        {requiredInstitutionId && <p className="text-xs leading-5 text-muted-foreground">{t("Use an email issued by {{institution}}.", { institution: institutionName ?? status?.institutionName ?? "" })}</p>}
        {requiredInstitutionId && <p className="text-xs text-muted-foreground">{t("identity.email.loginUnchanged")}</p>}
        {requiredInstitutionId && emailIssue && <p role="status" className="text-xs text-destructive">{t(emailIssue, { institution: institutionName ?? status?.institutionName ?? "" })}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy || disabled || !email.trim() || now < resendAt || !status?.accountEmailVerified || Boolean(emailIssue)} onClick={() => void send()}>{challenge.isPending ? t("Sending...") : now < resendAt ? t("identity.email.cooldown", { seconds: Math.ceil((resendAt - now) / 1000) }) : t(sent ? "identity.email.resend" : "identity.email.send")}</Button>
        {!requiredInstitutionId && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>{t("Cancel")}</Button>}
      </div>
      {!status?.accountEmailVerified && <p className="text-sm text-muted-foreground">{t("identity.email.accountRequired")}</p>}
      {sent && <div className="space-y-2">
        <Label htmlFor={`${id}-code`}>{t("identity.email.code")}</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input id={`${id}-code`} className="w-40" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} disabled={busy || disabled} onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setError(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void confirm(); } }} />
          <Button type="button" disabled={busy || disabled || code.length !== 6 || Boolean(expiresAt && now >= expiresAt)} onClick={() => void confirm()}>{t("identity.email.verify")}</Button>
        </div>
        {Boolean(expiresAt) && <p role="status" className="text-xs text-muted-foreground">{t(now >= expiresAt ? "identity.email.expired" : "identity.email.expires", { minutes: Math.max(1, Math.ceil((expiresAt - now) / 60_000)) })}</p>}
      </div>}
    </div>}
    {status?.canRemove && !requiredInstitutionId && <Button type="button" size="sm" variant="ghost" className="text-destructive" disabled={busy || disabled} onClick={() => void unlink()}>{t("identity.email.remove")}</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
