import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowLeft, Clock, Inbox, Loader2, Mail, MailCheck, RefreshCw, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi } from "@/features/auth";
import { useI18n } from "@/i18n";

export function ForgotPasswordPage() {
  const { t, language } = useI18n();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [requestMessage, setRequestMessage] = useState("");
  const [requestFailed, setRequestFailed] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const requestResetLink = async () => {
    if (isSubmitting || !email.trim()) return;
    setIsSubmitting(true);
    setRequestMessage("");
    setRequestFailed(false);
    let cooldownSeconds = 60;
    try {
      await authApi.forgotPassword(email.trim(), language === "vi" ? "vi" : "en");
      setRequestMessage(t("If an active account exists for that address, check your inbox and spam folder. Only the newest reset link will work."));
    } catch (error) {
      setRequestFailed(true);
      const response = (error as { response?: { status?: number; headers?: Record<string, unknown> } }).response;
      const status = response?.status;
      const retryAfterSeconds = Number(response?.headers?.["retry-after"]);
      if (status === 429) cooldownSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds) : 3600;
      setRequestMessage(t(status === 429
        ? "For your security, wait before requesting another reset link."
        : "We couldn't process that request right now. Please wait a moment and try again."));
    } finally {
      setSubmitted(true);
      setResendCooldown(cooldownSeconds);
      setIsSubmitting(false);
    }
  };

  const resetToForm = () => {
    setSubmitted(false);
    setRequestMessage("");
    setRequestFailed(false);
    setResendCooldown(0);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void requestResetLink();
  };

  return (
    <div className="w-full rounded-3xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-7 shadow-xl dark:border-white/10 sm:p-8">
      {submitted ? (
        <div>
          <div className="text-center">
            <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${requestFailed ? "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400" : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400"}`}>
              {requestFailed ? <AlertTriangle className="h-7 w-7" /> : <MailCheck className="h-7 w-7" />}
            </div>
            <h1 className="mt-5 text-2xl font-black text-slate-900 dark:text-white">{requestFailed ? t("Request not completed") : t("Check your email")}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300" role="status" aria-live="polite">
              {requestFailed ? requestMessage : t("We sent a password reset link to")}
            </p>
          </div>

          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/5">
            <Mail className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-all text-sm font-bold text-slate-900 dark:text-white" data-testid="reset-email-sent-to">{email.trim()}</span>
            <button
              type="button"
              onClick={resetToForm}
              className="shrink-0 text-sm font-semibold text-primary hover:underline"
              aria-label={t("Try another email")}
            >
              {t("Change")}
            </button>
          </div>
          {!requestFailed && (
            <p className="mt-2 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
              {t("The email only arrives if this address belongs to an active LumiGap account.")}
            </p>
          )}

          <ul className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm leading-6 text-slate-600 dark:border-white/10 dark:text-slate-300">
            <li className="flex gap-3">
              <Clock className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{t("The link expires in 30 minutes and can only be used once.")}</span>
            </li>
            <li className="flex gap-3">
              <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{t("Only the newest link works. Requesting a new one disables older links.")}</span>
            </li>
            <li className="flex gap-3">
              <Inbox className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{t("Can't find it? Check your Spam or Promotions folder.")}</span>
            </li>
          </ul>

          <Button
            type="button"
            variant="outline"
            className="mt-6 w-full"
            disabled={isSubmitting || resendCooldown > 0}
            onClick={() => void requestResetLink()}
          >
            {isSubmitting
              ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("Sending...")}</>
              : resendCooldown > 0
                ? resendCooldown >= 60
                  ? t("Resend in {{minutes}}m", { minutes: Math.ceil(resendCooldown / 60) })
                  : t("Resend in {{seconds}}s", { seconds: resendCooldown })
                : <><RefreshCw className="mr-2 h-4 w-4" />{t("Resend reset link")}</>}
          </Button>
          <Link to="/login" className="mt-5 flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"><ArrowLeft className="h-4 w-4" />{t("Back to sign in")}</Link>
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-400"><Mail className="h-5 w-5" /></div>
          <h1 className="mt-5 text-2xl font-black text-slate-900 dark:text-white">{t("Forgot your password?")}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">{t("Enter your account email and we will send you a secure reset link.")}</p>
          <div className="mt-6 space-y-2">
            <Label htmlFor="reset-email">{t("Email address")}</Label>
            <Input id="reset-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" autoFocus />
          </div>
          <Button className="mt-5 w-full" type="submit" disabled={isSubmitting || !email.trim()}>{isSubmitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("Sending...")}</> : t("Send reset link")}</Button>
          <Link to="/login" className="mt-5 flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"><ArrowLeft className="h-4 w-4" />{t("Back to sign in")}</Link>
        </form>
      )}
    </div>
  );
}
