import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AxiosError } from "axios";
import type { InspectAccountInvitationResponse } from "@trend/shared-types";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { authApi } from "@/features/auth";
import { PasswordInput } from "@/features/auth/components/password-input";
import { checkPasswordPolicy } from "@/features/auth/utils/password-policy";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";

type ScreenState =
  | "LOADING"
  | "READY"
  | "SUBMITTING"
  | "ACTIVATED"
  | "ERROR_EXPIRED"
  | "ERROR_USED"
  | "ERROR_REVOKED"
  | "ERROR_INVALID"
  | "ERROR_UNAVAILABLE"
  | "ERROR_NETWORK";

interface ApiErrorPayload {
  error?: { code?: string; message?: string };
}

export function ActivateAccountPage() {
  const { language } = useI18n();
  const isVi = language === "vi";
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const initialQueryToken = params.get("token")?.trim() || "";
  const [capturedToken, setCapturedToken] = useState(initialQueryToken);
  const [screenState, setScreenState] = useState<ScreenState>(() => (initialQueryToken ? "LOADING" : "ERROR_INVALID"));
  const [invitation, setInvitation] = useState<InspectAccountInvitationResponse | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [awaitingAdminConfirmation, setAwaitingAdminConfirmation] = useState(false);
  const completedRef = useRef(false);

  const policy = useMemo(() => checkPasswordPolicy(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmation;

  // Enforce no-referrer policy while activation page is mounted.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  // Immediately strip raw token from the browser URL so it cannot leak to history or Referer headers.
  useEffect(() => {
    const queryToken = params.get("token")?.trim();
    if (!queryToken) return;
    setCapturedToken(queryToken);
    const nextParams = new URLSearchParams(params);
    nextParams.delete("token");
    const nextSearch = nextParams.toString();
    navigate(
      { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : "" },
      { replace: true },
    );
  }, [location.pathname, navigate, params]);

  useEffect(() => {
    if (completedRef.current) return;
    if (!capturedToken) {
      setScreenState("ERROR_INVALID");
      return;
    }
    let cancelled = false;
    setScreenState("LOADING");
    setErrorMessage("");
    void authApi
      .inspectAccountInvitation(capturedToken)
      .then((result) => {
        if (cancelled) return;
        setInvitation(result);
        setScreenState("READY");
      })
      .catch((err) => {
        if (cancelled) return;
        const ax = err as AxiosError<ApiErrorPayload>;
        const status = ax.response?.status;
        const code = ax.response?.data?.error?.code;
        if (!status) {
          setScreenState("ERROR_NETWORK");
          return;
        }
        if (code === "INVITATION_EXPIRED") setScreenState("ERROR_EXPIRED");
        else if (code === "INVITATION_USED") setScreenState("ERROR_USED");
        else if (code === "INVITATION_REVOKED") setScreenState("ERROR_REVOKED");
        else if (code === "ACCOUNT_UNAVAILABLE" || status === 403) setScreenState("ERROR_UNAVAILABLE");
        else setScreenState("ERROR_INVALID");
      });
    return () => {
      cancelled = true;
    };
  }, [capturedToken]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!capturedToken || !policy.valid || !passwordsMatch) return;
    setErrorMessage("");
    setScreenState("SUBMITTING");
    try {
      const result = await authApi.activateAccount(capturedToken, password);
      completedRef.current = true;
      setCapturedToken("");
      setAwaitingAdminConfirmation(result.awaitingAdminConfirmation);
      useAuthStore.getState().clear();
      setScreenState("ACTIVATED");
    } catch (err) {
      const ax = err as AxiosError<ApiErrorPayload>;
      const status = ax.response?.status;
      const code = ax.response?.data?.error?.code;
      if (!status) {
        setErrorMessage(isVi ? "Không thể kết nối máy chủ. Vui lòng thử lại." : "Network error. Please try again.");
        setScreenState("READY");
        return;
      }
      if (code === "INVITATION_EXPIRED") setScreenState("ERROR_EXPIRED");
      else if (code === "INVITATION_USED") setScreenState("ERROR_USED");
      else if (code === "INVITATION_REVOKED") setScreenState("ERROR_REVOKED");
      else if (code === "ACCOUNT_UNAVAILABLE" || status === 403) setScreenState("ERROR_UNAVAILABLE");
      else if (status === 429) {
        setErrorMessage(isVi ? "Quá nhiều lần thử. Vui lòng đợi một lát rồi thử lại." : "Too many attempts. Please wait and try again.");
        setScreenState("READY");
      } else {
        setErrorMessage(ax.response?.data?.error?.message || (isVi ? "Không thể kích hoạt tài khoản." : "Unable to activate account."));
        setScreenState("READY");
      }
    }
  };

  if (screenState === "LOADING") {
    return (
      <div className="w-full rounded-3xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-8 text-center shadow-xl dark:border-white/10" role="status" aria-live="polite">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
        <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
          {isVi ? "Đang kiểm tra liên kết kích hoạt…" : "Checking activation link…"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isVi ? "Vui lòng đợi trong giây lát." : "Please wait a moment."}
        </p>
      </div>
    );
  }

  if (screenState === "ACTIVATED") {
    return (
      <div className="w-full rounded-3xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-8 text-center shadow-xl dark:border-white/10" role="status" aria-live="polite">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-2xl font-black text-slate-900 dark:text-white">
          {isVi ? "Kích hoạt tài khoản thành công" : "Account activated"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
          {isVi
            ? "Email của bạn đã được xác minh và mật khẩu mới đã được thiết lập. Bạn có thể đăng nhập vào LumiGap ngay bây giờ."
            : "Your email address is verified and your password has been set. You can sign in to LumiGap now."}
        </p>
        {awaitingAdminConfirmation && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left text-xs leading-5 text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{isVi ? "Đang chờ xác nhận cấp quyền quản trị" : "Awaiting administrator role confirmation"}</span>
            </div>
            <p className="mt-1">
              {isVi
                ? "Vì lý do bảo mật, quyền quản trị viên sẽ được kích hoạt sau khi quản trị viên có thẩm quyền xác nhận yêu cầu. Sau khi được nâng quyền, bạn sẽ cần đăng nhập lại."
                : "For security, administrator privileges are enabled only after an authorized administrator confirms the elevation. You will be asked to sign in again once promoted."}
            </p>
          </div>
        )}
        <Button className="mt-6 w-full" asChild>
          <Link to="/login">{isVi ? "Đăng nhập ngay" : "Sign in now"}</Link>
        </Button>
      </div>
    );
  }

  if (screenState.startsWith("ERROR_")) {
    const errorCopy: Record<string, { title: string; body: string }> = {
      ERROR_EXPIRED: {
        title: isVi ? "Liên kết kích hoạt đã hết hạn" : "Activation link expired",
        body: isVi
          ? "Liên kết mời thiết lập tài khoản này đã quá hạn. Hãy liên hệ quản trị viên để gửi lại lời mời mới."
          : "This account activation link has expired. Contact your administrator to resend a fresh invitation.",
      },
      ERROR_USED: {
        title: isVi ? "Tài khoản đã được kích hoạt" : "Invitation already used",
        body: isVi
          ? "Liên kết kích hoạt này đã được sử dụng trước đó. Bạn có thể đăng nhập bằng mật khẩu đã thiết lập hoặc sử dụng chức năng quên mật khẩu."
          : "This invitation has already been activated. Sign in with your password or use Forgot Password if needed.",
      },
      ERROR_REVOKED: {
        title: isVi ? "Lời mời đã bị thu hồi" : "Invitation revoked",
        body: isVi
          ? "Quản trị viên đã thu hồi hoặc thay thế lời mời này. Vui lòng kiểm tra email mới nhất hoặc liên hệ quản trị viên."
          : "An administrator revoked or replaced this invitation. Check for a newer email or contact your administrator.",
      },
      ERROR_UNAVAILABLE: {
        title: isVi ? "Tài khoản hiện không khả dụng" : "Account unavailable",
        body: isVi
          ? "Tài khoản này đang bị tạm khóa hoặc vô hiệu hóa nên chưa thể kích hoạt."
          : "This account is currently suspended or disabled and cannot be activated.",
      },
      ERROR_NETWORK: {
        title: isVi ? "Không thể kết nối máy chủ" : "Connection error",
        body: isVi
          ? "Vui lòng kiểm tra kết nối mạng và tải lại trang."
          : "Check your internet connection and reload this page.",
      },
      ERROR_INVALID: {
        title: isVi ? "Liên kết kích hoạt không hợp lệ" : "Invalid activation link",
        body: isVi
          ? "Liên kết bị thiếu mã xác nhận hoặc không còn hợp lệ. Hãy mở đúng liên kết trong email mời từ LumiGap."
          : "The activation token is missing or invalid. Open the full link from your LumiGap invitation email.",
      },
    };
    const copy = errorCopy[screenState] ?? errorCopy.ERROR_INVALID!;
    return (
      <div className="w-full rounded-3xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-8 text-center shadow-xl dark:border-white/10" role="alert">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400">
          {screenState === "ERROR_EXPIRED" ? <Clock className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
        </div>
        <h1 className="mt-5 text-2xl font-black text-slate-900 dark:text-white">{copy.title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{copy.body}</p>
        <div className="mt-6 flex flex-col gap-2">
          <Button asChild className="w-full">
            <Link to="/login">{isVi ? "Đi tới trang đăng nhập" : "Go to sign in"}</Link>
          </Button>
          {screenState === "ERROR_USED" && (
            <Button asChild variant="outline" className="w-full">
              <Link to="/forgot-password">{isVi ? "Đặt lại mật khẩu" : "Reset password"}</Link>
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full rounded-3xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-7 shadow-xl dark:border-white/10 sm:p-8"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-400">
        {invitation?.intendedRole === "ADMIN" ? <ShieldCheck className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
      </div>
      <h1 className="mt-5 text-2xl font-black text-slate-900 dark:text-white">
        {invitation?.intendedRole === "ADMIN"
          ? isVi ? "Kích hoạt lời mời quản trị viên" : "Activate administrator invitation"
          : isVi ? "Kích hoạt tài khoản LumiGap" : "Activate your LumiGap account"}
      </h1>
      <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
        {isVi
          ? `Xin chào ${invitation?.fullName ?? ""}. Hãy thiết lập mật khẩu riêng để xác minh email (${invitation?.maskedEmail ?? ""}) và hoàn tất kích hoạt tài khoản.`
          : `Welcome ${invitation?.fullName ?? ""}. Choose your own password to confirm your email (${invitation?.maskedEmail ?? ""}) and activate your account.`}
      </p>

      {invitation?.intendedRole === "ADMIN" && (
        <div className="mt-4 rounded-xl border border-blue-500/25 bg-blue-500/10 px-3.5 py-2.5 text-xs leading-5 text-blue-900 dark:text-blue-200">
          {isVi
            ? "Sau khi bạn hoàn tất thiết lập mật khẩu, quản trị viên có thẩm quyền sẽ thực hiện bước xác nhận nâng quyền quản trị cuối cùng để đảm bảo an toàn."
            : "After you set your password, an authorized administrator will perform the final audited confirmation to enable administrator access."}
        </div>
      )}

      <div className="mt-6 space-y-2">
        <Label htmlFor="activate-password">{isVi ? "Mật khẩu mới" : "New password"}</Label>
        <PasswordInput
          id="activate-password"
          autoComplete="new-password"
          maxLength={128}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoFocus
        />
      </div>

      <div className="mt-4 space-y-2">
        <Label htmlFor="activate-confirm-password">{isVi ? "Xác nhận mật khẩu" : "Confirm password"}</Label>
        <PasswordInput
          id="activate-confirm-password"
          autoComplete="new-password"
          maxLength={128}
          required
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
      </div>

      <ul className="mt-4 grid gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <Requirement met={policy.checks.minimumLength} label={isVi ? "Ít nhất 10 ký tự" : "At least 10 characters"} />
        <Requirement met={policy.checks.maximumLength} label={isVi ? "Không quá 128 ký tự" : "No more than 128 characters"} />
        <Requirement met={policy.checks.uppercase && policy.checks.lowercase} label={isVi ? "Gồm chữ hoa và chữ thường" : "Uppercase and lowercase letters"} />
        <Requirement met={policy.checks.number} label={isVi ? "Có ít nhất một chữ số" : "At least one number"} />
        {confirmation && <Requirement met={passwordsMatch} label={isVi ? "Mật khẩu xác nhận khớp" : "Passwords match"} />}
      </ul>

      {errorMessage && (
        <p className="mt-4 text-sm font-medium text-red-600 dark:text-red-400" role="alert">
          {errorMessage}
        </p>
      )}

      <Button
        className="mt-5 w-full"
        type="submit"
        disabled={screenState === "SUBMITTING" || !policy.valid || !passwordsMatch}
      >
        {screenState === "SUBMITTING" ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {isVi ? "Đang kích hoạt…" : "Activating…"}
          </>
        ) : (
          isVi ? "Xác minh & kích hoạt tài khoản" : "Verify & activate account"
        )}
      </Button>
    </form>
  );
}

function Requirement({ met, label }: { met: boolean; label: string }) {
  const Icon = met ? Check : X;
  return (
    <li className={met ? "flex items-center gap-2 text-emerald-700 dark:text-emerald-400" : "flex items-center gap-2"}>
      <Icon className="h-3.5 w-3.5" />
      {label}
    </li>
  );
}
