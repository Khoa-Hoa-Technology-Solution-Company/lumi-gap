import { Link, useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { isAxiosError } from "axios";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useLogout } from "@/features/auth";
import { authApi } from "@/features/auth/api/auth.api";
import { storeAuthReturnTo } from "@/features/auth/utils/auth-return";
import { useProjectInvitationPreview, useRespondToProjectInvitationToken } from "@/features/projects/hooks/use-projects";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";

function InvitationShell({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-2xl px-5 py-12 sm:py-20" data-no-i18n>{children}</main>;
}

function VerifyInvitationEmail({ email, returnTo }: { email: string; returnTo: string }) {
  const { t, language } = useI18n();
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(0), cooldown * 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  const send = async () => {
    if (lock.current || cooldown) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setFailed(false);
    try {
      storeAuthReturnTo(returnTo);
      const result = await authApi.resendEmailVerification(email, language === "vi" ? "vi" : "en");
      setCooldown(result.retryAfterSeconds || (result.delivery === "SENT" ? 60 : 0));
      setFailed(result.delivery !== "SENT");
      setNotice(result.delivery === "SENT"
        ? "Verification email sent. Open it while signed in to this account, then return here and check again."
        : "Verification email could not be sent. Please try again later.");
    } catch (error) {
      const limited = isAxiosError(error) && error.response?.status === 429;
      if (limited) {
        const retry = error.response?.data?.error?.details?.retryAfterSeconds;
        setCooldown(typeof retry === "number" && retry > 0 ? retry : 60);
      }
      setFailed(true);
      setNotice(limited ? "Please wait before requesting another verification email." : "Verification email could not be sent. Please try again later.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return <div className="mt-6 space-y-3">
    <p className="break-all text-sm">{t("Email to verify")}: <strong>{email}</strong></p>
    <Button disabled={busy || cooldown > 0} onClick={() => void send()}>{t(busy ? "Sending…" : cooldown > 0 ? "Wait before resending" : "Verify invited email")}</Button>
    {notice ? <p role={failed ? "alert" : "status"} className="text-sm leading-6 text-muted-foreground">{t(notice)}</p> : null}
  </div>;
}

export function ProjectInvitationPage() {
  const { t, language } = useI18n();
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate(), logout = useLogout();
  const preview = useProjectInvitationPreview(token), respond = useRespondToProjectInvitationToken(token ?? "");
  const lock = useRef(false);
  const invitation = preview.data;
  const returnTo = `/invitations/${encodeURIComponent(token ?? "")}`;
  const respondTo = async (decision: "accept" | "decline") => {
    if (lock.current || respond.isPending) return;
    lock.current = true;
    try {
      const result = await respond.mutateAsync(decision);
      if (decision === "accept") {
        const targetProjectId = result?.projectId || invitation?.projectId;
        toast.success(t(targetProjectId ? "Invitation accepted. Opening project..." : "Invitation accepted"));
        if (targetProjectId) {
          navigate(`/projects/${encodeURIComponent(targetProjectId)}`, { replace: true });
          return;
        }
      } else {
        toast.success(t("Invitation declined"));
      }
      await preview.refetch();
    } catch { toast.error(t("Could not update this invitation. Refresh its status and try again.")); void preview.refetch(); }
    finally { lock.current = false; }
  };
  const checkAgain = async () => {
    if (useAuthStore.getState().tokens?.accessToken && typeof authApi.me === "function") {
      try {
        const me = await authApi.me();
        if (me?.user) useAuthStore.setState({ user: me.user });
      } catch {
        // Keep preview refetch running even if /auth/me fails transiently.
      }
    }
    await preview.refetch();
  };
  if (preview.isLoading) return <InvitationShell><div role="status" aria-label={t("Loading invitation…")} className="space-y-5"><Skeleton className="h-9 w-2/3" /><Skeleton className="h-28 w-full" /></div></InvitationShell>;
  if (preview.isError || !invitation) return <InvitationShell><Mail className="mb-5 h-8 w-8 text-muted-foreground" /><h1 className="text-2xl font-semibold">{t("This invitation could not be opened")}</h1><p className="mt-3 leading-7 text-muted-foreground">{t("Check your connection and use the latest invitation link. It may have been replaced or cancelled.")}</p><div className="mt-6 flex gap-3"><Button variant="outline" onClick={() => void preview.refetch()}>{t("Try again")}</Button><Button asChild><Link to="/projects">{t("Go to projects")}</Link></Button></div></InvitationShell>;
  const statuses = { PENDING: "Pending", ACCEPTED: "Accepted", DECLINED: "Declined", CANCELLED: "Cancelled", EXPIRED: "Expired" };
  const showDetails = invitation.authenticated && invitation.emailMatches;
  const needsVerification = invitation.authenticated && invitation.identityState === "EMAIL_VERIFICATION_REQUIRED";
  const inactive = invitation.status !== "PENDING" && !invitation.alreadyMember;
  return <InvitationShell>
    <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="h-4 w-4" />{t("Project invitation")}</p>
    <h1 className="break-words text-3xl font-semibold leading-tight">{showDetails ? invitation.projectTitle : t("Join a research project")}</h1>
    <div className="mt-5 flex flex-wrap items-center gap-3"><Badge variant="outline">{t(statuses[invitation.status])}</Badge><span className="text-sm text-muted-foreground">{t("Expires")}: {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(invitation.expiresAt))}</span></div>
    {showDetails ? <div className="my-7 space-y-4 border-y py-5"><p className="break-all text-sm">{t("Invited by")}: <strong>{invitation.inviterName}</strong></p><p className="break-all text-sm">{t("Recipient email")}: {invitation.invitedEmail}</p><p className="text-sm">{t("Project role")}: {t("Member")}</p>{invitation.message ? <p className="whitespace-pre-wrap break-words text-sm leading-7">{invitation.message}</p> : null}</div> : null}
    <p className="mt-5 text-sm leading-7 text-muted-foreground">{t(!invitation.authenticated ? "Sign in or register with the invited email to view this invitation. Private project details are hidden until your identity is verified."
      : inactive ? "This invitation has already been handled or is no longer active. Ask the project owner for a new invitation if needed."
      : needsVerification ? "You are signed in with the invited email. Verify ownership of this mailbox before viewing project details and responding to the invitation."
      : !invitation.emailMatches ? "This invitation is for another verified identity. Use the account that received it, or verify your email in account settings."
      : invitation.alreadyMember ? "You are already a member of this project."
      : invitation.status === "PENDING" ? "Accept to join the project as a member. You can also decline."
      : "This invitation has already been handled or is no longer active. Ask the project owner for a new invitation if needed.")}</p>
    {needsVerification && !inactive && invitation.verificationEmail ? <VerifyInvitationEmail key={`${token}:${invitation.verificationEmail}`} email={invitation.verificationEmail} returnTo={returnTo} /> : null}
    <div className="mt-7 flex flex-col gap-3 sm:flex-row">
      {!invitation.authenticated ? <><Button asChild><Link to={`/login?returnTo=${encodeURIComponent(returnTo)}`}>{t("Sign in")}</Link></Button><Button asChild variant="outline"><Link to={`/register?returnTo=${encodeURIComponent(returnTo)}`}>{t("Create account")}</Link></Button></>
        : inactive ? <Button asChild variant="outline"><Link to="/projects">{t("Go to projects")}</Link></Button>
        : !invitation.emailMatches ? <>{!needsVerification ? <Button variant="outline" disabled={logout.isPending} onClick={() => { void logout.mutateAsync().then(() => navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true })); }}>{t("Switch account")}</Button> : null}<Button asChild variant="outline"><Link to="/settings">{t("Account settings")}</Link></Button><Button variant="ghost" disabled={preview.isFetching} onClick={() => void checkAgain()}>{t("Check again")}</Button></>
        : invitation.alreadyMember ? <Button asChild><Link to={`/projects/${encodeURIComponent(invitation.projectId)}`}><CheckCircle2 className="mr-2 h-4 w-4" />{t("Open project")}</Link></Button>
        : invitation.status === "PENDING" ? <><Button disabled={respond.isPending} onClick={() => void respondTo("accept")}>{t(respond.isPending ? "Updating…" : "Accept invitation")}</Button><Button variant="outline" disabled={respond.isPending} onClick={() => void respondTo("decline")}>{t("Decline invitation")}</Button></>
        : <Button asChild variant="outline"><Link to="/projects">{t("Go to projects")}</Link></Button>}
    </div>
  </InvitationShell>;
}
