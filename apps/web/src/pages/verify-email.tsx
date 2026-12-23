import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { AxiosError } from "axios";
import type { EmailVerificationState } from "@trend/shared-types";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Info,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemeToggle } from "@/components/theme-toggle";
import { PasswordInput } from "@/features/auth/components/password-input";
import { authApi, resolvePostAuthPath, useLogout } from "@/features/auth";
import { consumeAuthReturnTo, safeInternalReturnTo } from "@/features/auth/utils/auth-return";
import { useAuthStore } from "@/stores/auth-store";
import { LanguageSwitcher, useI18n } from "@/i18n";

type VerifyScreenState =
  | "WAITING"
  | "SENDING"
  | "REQUEST_ACCEPTED"
  | "DELIVERY_FAILED"
  | "DELIVERY_DISABLED"
  | "RATE_LIMITED"
  | "CONFIRM_TOKEN"
  | "VERIFYING"
  | "VERIFIED"
  | "ERROR_EXPIRED"
  | "ERROR_INVALID"
  | "ERROR_USED"
  | "ERROR_ACCOUNT_UNAVAILABLE"
  | "SESSION_MISMATCH"
  | "ERROR_LOGIN_REQUIRED"
  | "ERROR_NETWORK";

interface VerifyLocationState {
  from?: string;
  verificationEmailDelivery?: "SENT" | "DISABLED" | "FAILED";
}

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: {
      retryAfterSeconds?: number;
      nextResendAvailableAt?: string;
      remainingHourly?: number;
      remainingDaily?: number;
    };
  };
}

function initialScreenState(
  hasToken: boolean,
  delivery?: string,
): VerifyScreenState {
  if (hasToken) return "CONFIRM_TOKEN";
  if (delivery === "FAILED") return "DELIVERY_FAILED";
  if (delivery === "DISABLED") return "DELIVERY_DISABLED";
  return "WAITING";
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const logout = useLogout();
  const { language } = useI18n();
  const isVi = language === "vi";
  const locale: "vi" | "en" = isVi ? "vi" : "en";

  const user = useAuthStore(state => state.user);
  const accessToken = useAuthStore(state => state.tokens?.accessToken);
  const locState = (location.state as VerifyLocationState | null) ?? null;

  // Capture raw token in component state and immediately remove it from the browser URL
  // so it does not leak via Referer headers, browser history, or telemetry.
  const initialQueryToken = params.get("token")?.trim() || "";
  const [capturedToken, setCapturedToken] = useState<string>(initialQueryToken);
  const [manualEmail, setManualEmail] = useState<string>(() => params.get("email")?.trim() || "");
  const [screenState, setScreenState] = useState<VerifyScreenState>(() =>
    initialScreenState(Boolean(initialQueryToken), locState?.verificationEmailDelivery),
  );
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [serverState, setServerState] = useState<EmailVerificationState | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [checkingStatus, setCheckingStatus] = useState(false);

  // Incorrect registration email recovery state
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [emailUpdateBusy, setEmailUpdateBusy] = useState(false);
  const [emailUpdateError, setEmailUpdateError] = useState<string | null>(null);

  const pollCountRef = useRef(0);
  const returnToRef = useRef<string | undefined>(
    safeInternalReturnTo(locState?.from ?? params.get("returnTo")),
  );

  const destinationEmail = user?.email ?? serverState?.email ?? manualEmail;
  const tokenTtlHours = serverState?.tokenTtlHours ?? 24;
  const isReverification = Boolean(user?.emailVerifiedAt && user?.requiresEmailReverification);
  const onboardingAlreadyDone = Boolean(user?.onboarding?.completed);
  const hasSentVerificationMail = serverState?.deliveryState === "SENT";
  const canCorrectEmail = Boolean(
    accessToken && user && !user.emailVerifiedAt && (serverState ? serverState.canCorrectEmail : user.authProviders?.password !== false),
  );

  // Enforce no-referrer policy while the verification page is active.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  // Capture any newly arrived query token and strip it from the address bar immediately.
  useEffect(() => {
    const queryToken = params.get("token")?.trim();
    if (!queryToken) return;
    setCapturedToken(queryToken);
    setScreenState("CONFIRM_TOKEN");
    setStatusDetail(null);
    const nextParams = new URLSearchParams(params);
    nextParams.delete("token");
    const nextSearch = nextParams.toString();
    navigate(
      { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : "" },
      { replace: true, state: location.state },
    );
  }, [location.pathname, location.state, navigate, params]);

  // Countdown tick synced to server-provided cooldownSeconds.
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const navigateAfterVerification = useCallback(
    (verifiedUser: NonNullable<typeof user>) => {
      const storedReturn = consumeAuthReturnTo();
      const target = resolvePostAuthPath(verifiedUser, returnToRef.current ?? storedReturn);
      navigate(target, { replace: true });
    },
    [navigate],
  );

  const syncServerVerificationState = useCallback(
    async (options: { autoRedirectOnVerified?: boolean; manual?: boolean } = {}) => {
      if (!useAuthStore.getState().tokens?.accessToken) return false;
      if (options.manual) setCheckingStatus(true);
      try {
        const [meResult, verificationState] = await Promise.all([
          authApi.me(),
          authApi.emailVerificationState().catch(() => null),
        ]);
        useAuthStore.setState({ user: meResult.user });
        queryClient.setQueryData(["current-user"], meResult);

        if (verificationState) {
          setServerState(verificationState);
          setCooldownSeconds(verificationState.cooldownSecondsRemaining);
          if (!capturedToken && !meResult.user.emailVerifiedAt) {
            if (verificationState.deliveryState === "FAILED") {
              setScreenState(prev => (prev === "WAITING" ? "DELIVERY_FAILED" : prev));
            } else if (verificationState.deliveryState === "DISABLED") {
              setScreenState(prev => (prev === "WAITING" ? "DELIVERY_DISABLED" : prev));
            }
          }
        }

        if (meResult.user.emailVerifiedAt && !meResult.user.requiresEmailReverification) {
          setScreenState("VERIFIED");
          if (options.autoRedirectOnVerified) {
            navigateAfterVerification(meResult.user);
          }
          return true;
        }
        return false;
      } catch {
        if (options.manual) {
          setScreenState("ERROR_NETWORK");
        }
        return false;
      } finally {
        if (options.manual) setCheckingStatus(false);
      }
    },
    [capturedToken, navigateAfterVerification, queryClient],
  );

  // Initial sync + cross-tab focus/visibility refresh + bounded polling while waiting.
  useEffect(() => {
    if (!accessToken) return;
    const shouldAutoRedirect = !capturedToken;
    void syncServerVerificationState({ autoRedirectOnVerified: shouldAutoRedirect });

    const onVisibleOrFocus = () => {
      if (document.visibilityState === "hidden") return;
      void syncServerVerificationState({ autoRedirectOnVerified: !capturedToken });
    };

    window.addEventListener("focus", onVisibleOrFocus);
    document.addEventListener("visibilitychange", onVisibleOrFocus);

    const pollTimer = !capturedToken
      ? window.setInterval(() => {
          if (document.visibilityState === "hidden") return;
          if (pollCountRef.current >= 20) return;
          pollCountRef.current += 1;
          void syncServerVerificationState({ autoRedirectOnVerified: true });
        }, 15_000)
      : undefined;

    return () => {
      window.removeEventListener("focus", onVisibleOrFocus);
      document.removeEventListener("visibilitychange", onVisibleOrFocus);
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, [accessToken, capturedToken, syncServerVerificationState]);

  const handleConfirmVerification = async () => {
    if (!capturedToken) {
      setScreenState("ERROR_INVALID");
      return;
    }
    setScreenState("VERIFYING");
    setStatusDetail(null);
    try {
      const result = await authApi.verifyEmail(capturedToken);
      setCapturedToken("");

      if (result.sessionMismatch) {
        setScreenState("SESSION_MISMATCH");
        return;
      }

      if (result.purpose === "ADMIN_EMAIL_CHANGE") {
        useAuthStore.getState().clear();
        setStatusDetail(
          isVi
            ? `Email chính của tài khoản đã được cập nhật thành ${result.updatedEmail ?? "địa chỉ mới"}. Các phiên cũ đã được đăng xuất để đảm bảo an toàn — vui lòng đăng nhập lại bằng email mới.`
            : `Your primary email has been updated to ${result.updatedEmail ?? "the new address"}. Previous sessions were signed out for security — please sign in with your new email.`,
        );
        setScreenState("VERIFIED");
        return;
      }

      setScreenState("VERIFIED");
      for (const key of ["academic-profile", "academic-profiles", "academic-support", "mentor-workspace", "project-invitations", "project-invitation-token", "reviews"]) void queryClient.invalidateQueries({ queryKey: [key] });
      if (useAuthStore.getState().tokens?.accessToken) {
        await syncServerVerificationState({ autoRedirectOnVerified: false });
      }
    } catch (err) {
      const axiosErr = err as AxiosError<ApiErrorPayload>;
      const status = axiosErr.response?.status;
      const code = axiosErr.response?.data?.error?.code;
      if (!status) {
        setScreenState("ERROR_NETWORK");
        return;
      }
      if (code === "EMAIL_VERIFICATION_EXPIRED") {
        setCapturedToken("");
        setScreenState("ERROR_EXPIRED");
      } else if (code === "EMAIL_VERIFICATION_USED") {
        setCapturedToken("");
        setScreenState("ERROR_USED");
      } else if (code === "EMAIL_VERIFICATION_LOGIN_REQUIRED") {
        setScreenState("ERROR_LOGIN_REQUIRED");
      } else if (code === "ACCOUNT_UNAVAILABLE" || status === 403) {
        setCapturedToken("");
        setScreenState("ERROR_ACCOUNT_UNAVAILABLE");
      } else {
        setCapturedToken("");
        setScreenState("ERROR_INVALID");
      }
    }
  };

  const handleResend = async () => {
    const emailToSend = destinationEmail.trim();
    if (!emailToSend || cooldownSeconds > 0) return;
    setScreenState("SENDING");
    setStatusDetail(null);
    try {
      const res = await authApi.resendEmailVerification(emailToSend, locale);
      if (typeof res.retryAfterSeconds === "number" && res.retryAfterSeconds > 0) {
        setCooldownSeconds(res.retryAfterSeconds);
      }
      if (res.delivery === "FAILED") {
        setScreenState("DELIVERY_FAILED");
      } else if (res.delivery === "DISABLED") {
        setScreenState("DELIVERY_DISABLED");
      } else {
        setScreenState("REQUEST_ACCEPTED");
        setStatusDetail(
          res.delivery === "SENT"
            ? (isVi
                ? "Máy chủ gửi thư đã tiếp nhận email xác minh mới. Vui lòng kiểm tra hộp thư đến hoặc thư mục Spam."
                : "The mail relay accepted a new verification email. Please check your inbox or spam folder.")
            : (isVi
                ? "Yêu cầu gửi lại email xác minh đã được tiếp nhận. Nếu địa chỉ này có tài khoản chưa xác minh, bạn sẽ sớm nhận được thư."
                : "Your resend request was accepted. If this address has an unverified account, an email will be sent shortly."),
        );
      }
      if (accessToken) {
        void syncServerVerificationState({ autoRedirectOnVerified: false });
      }
    } catch (err) {
      const axiosErr = err as AxiosError<ApiErrorPayload>;
      const status = axiosErr.response?.status;
      const details = axiosErr.response?.data?.error?.details;
      if (!status) {
        setScreenState("ERROR_NETWORK");
        return;
      }
      if (status === 429) {
        const retry = details?.retryAfterSeconds ?? 60;
        setCooldownSeconds(retry);
        setScreenState("RATE_LIMITED");
        return;
      }
      setScreenState("DELIVERY_FAILED");
    }
  };

  const handleUpdateUnverifiedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmailInput.trim().toLowerCase();
    if (!cleaned || !currentPasswordInput) return;
    setEmailUpdateBusy(true);
    setEmailUpdateError(null);
    try {
      const result = await authApi.updateUnverifiedEmail({
        newEmail: cleaned,
        currentPassword: currentPasswordInput,
        locale,
      });
      useAuthStore.setState({ user: result.user });
      queryClient.setQueryData(["current-user"], { user: result.user });
      setServerState(result.verificationState);
      setCooldownSeconds(result.verificationState.cooldownSecondsRemaining);
      setEditingEmail(false);
      setCurrentPasswordInput("");
      setNewEmailInput("");
      if (result.verificationEmailDelivery === "FAILED") {
        setScreenState("DELIVERY_FAILED");
      } else if (result.verificationEmailDelivery === "DISABLED") {
        setScreenState("DELIVERY_DISABLED");
      } else {
        setScreenState("REQUEST_ACCEPTED");
        setStatusDetail(
          isVi
            ? "Đã cập nhật địa chỉ email và gửi liên kết xác minh mới. Liên kết cũ đã bị vô hiệu hóa."
            : "Email address updated and a new verification link was requested. Previous links have been invalidated.",
        );
      }
    } catch (err) {
      const axiosErr = err as AxiosError<ApiErrorPayload>;
      const status = axiosErr.response?.status;
      if (!status) {
        setEmailUpdateError(isVi ? "Mất kết nối mạng. Vui lòng thử lại." : "Network error. Please try again.");
      } else if (status === 401) {
        setEmailUpdateError(isVi ? "Mật khẩu hiện tại không đúng. Vui lòng kiểm tra lại." : "Current password is incorrect.");
      } else if (status === 409) {
        setEmailUpdateError(isVi ? "Địa chỉ email này không thể sử dụng. Vui lòng chọn email khác." : "This email address cannot be used. Please try another address.");
      } else {
        setEmailUpdateError(
          axiosErr.response?.data?.error?.message
            ?? (isVi ? "Không thể cập nhật email lúc này. Vui lòng thử lại." : "Could not update email right now."),
        );
      }
    } finally {
      setEmailUpdateBusy(false);
    }
  };

  const handleContinueAfterVerify = () => {
    const liveUser = useAuthStore.getState().user;
    if (useAuthStore.getState().tokens?.accessToken && liveUser?.emailVerifiedAt && !liveUser.requiresEmailReverification) {
      navigateAfterVerification(liveUser);
      return;
    }
    navigate("/login", { replace: true });
  };

  const handleSignOut = () => {
    void logout.mutateAsync().catch(() => undefined).finally(() => {
      navigate("/login", { replace: true });
    });
  };

  const steps = useMemo(
    () => [
      { id: "create", label: isVi ? "Tạo tài khoản" : "Create account", done: true, active: false },
      { id: "verify", label: isVi ? "Xác minh email" : "Verify email", done: screenState === "VERIFIED", active: screenState !== "VERIFIED" },
      { id: "profile", label: isVi ? "Hồ sơ học thuật" : "Academic profile", done: false, active: false },
    ],
    [isVi, screenState],
  );

  const presentation = useMemo(() => {
    switch (screenState) {
      case "CONFIRM_TOKEN":
        return {
          tone: "primary" as const,
          icon: <ShieldCheck className="h-6 w-6 text-primary" aria-hidden="true" />,
          heading: isVi ? "Xác nhận địa chỉ email của bạn" : "Confirm your email address",
          description: isVi
            ? "Nhấn nút bên dưới để hoàn tất xác minh quyền sở hữu email và kích hoạt tài khoản LumiGap của bạn."
            : "Click the button below to confirm email ownership and activate your LumiGap account.",
          isAlert: false,
        };
      case "VERIFYING":
        return {
          tone: "primary" as const,
          icon: <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />,
          heading: isVi ? "Đang xác minh email…" : "Verifying your email…",
          description: isVi
            ? "Hệ thống đang kiểm tra liên kết xác minh và cập nhật trạng thái tài khoản."
            : "Checking your verification link and updating your account status.",
          isAlert: false,
        };
      case "VERIFIED":
        return {
          tone: "success" as const,
          icon: <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />,
          heading: isVi ? "Email đã được xác minh thành công" : "Email verified successfully",
          description: accessToken && user?.emailVerifiedAt
            ? (onboardingAlreadyDone
                ? (isVi
                    ? "Quyền sở hữu hộp thư của bạn đã được xác nhận. Bạn có thể tiếp tục sử dụng LumiGap."
                    : "Your mailbox ownership is now confirmed. You can continue to LumiGap.")
                : (isVi
                    ? "Tài khoản LumiGap của bạn đã được kích hoạt. Tiếp tục thiết lập hồ sơ học thuật để bắt đầu."
                    : "Your LumiGap account is now active. Continue to complete your academic profile."))
            : (isVi
                ? "Địa chỉ email đã được xác nhận. Bạn có thể quay lại tab ban đầu hoặc đăng nhập để tiếp tục."
                : "Your email address is confirmed. Return to your original tab or sign in to continue."),
          isAlert: false,
        };
      case "SESSION_MISMATCH":
        return {
          tone: "warning" as const,
          icon: <ShieldAlert className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />,
          heading: isVi ? "Đã xác minh email cho một tài khoản khác" : "Email verified for a different account",
          description: isVi
            ? "Liên kết xác minh hợp lệ nhưng thuộc về một tài khoản khác với phiên đang đăng nhập trên trình duyệt này. Phiên hiện tại của bạn không bị thay đổi."
            : "The verification link succeeded for another account, not the session currently signed in here. Your current session was not changed.",
          isAlert: true,
        };
      case "DELIVERY_FAILED":
        return {
          tone: "warning" as const,
          icon: <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />,
          heading: isVi ? "Tài khoản đã tạo, nhưng chưa gửi được email" : "Account created, but email delivery failed",
          description: isVi
            ? "Tài khoản của bạn đã được lưu an toàn, tuy nhiên email xác minh hiện chưa thể gửi đi. Vui lòng thử gửi lại bên dưới — bạn không cần đăng ký lại."
            : "Your account is saved, but the verification email could not be sent right now. Retry below — you do not need to register again.",
          isAlert: true,
        };
      case "DELIVERY_DISABLED":
        return {
          tone: "neutral" as const,
          icon: <Info className="h-6 w-6 text-slate-600 dark:text-slate-300" aria-hidden="true" />,
          heading: isVi ? "Gửi email đang tắt trên môi trường phát triển" : "Email delivery is disabled in this environment",
          description: isVi
            ? "Tài khoản đã được tạo nhưng cấu hình gửi email đang tắt. Tài khoản vẫn yêu cầu xác minh email hợp lệ trước khi truy cập các tính năng nghiên cứu."
            : "Your account was created, but outbound mail delivery is disabled here. Email verification is still required before accessing research features.",
          isAlert: false,
        };
      case "RATE_LIMITED":
        return {
          tone: "warning" as const,
          icon: <Clock className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />,
          heading: isVi ? "Vui lòng chờ trước khi gửi lại" : "Please wait before requesting again",
          description: cooldownSeconds > 0
            ? (isVi
                ? `Bạn vừa yêu cầu gửi email xác minh gần đây hoặc đã chạm giới hạn tạm thời. Vui lòng chờ ${cooldownSeconds} giây trước khi thử lại.`
                : `You recently requested a verification email or reached the temporary limit. Please wait ${cooldownSeconds} seconds before trying again.`)
            : (isVi
                ? "Bạn đã đạt giới hạn gửi email xác minh tạm thời. Vui lòng thử lại sau."
                : "You have reached the temporary verification email limit. Please try again later."),
          isAlert: true,
        };
      case "ERROR_EXPIRED":
        return {
          tone: "danger" as const,
          icon: <Clock className="h-6 w-6 text-destructive" aria-hidden="true" />,
          heading: isVi ? "Liên kết xác minh đã hết hạn" : "Verification link has expired",
          description: isVi
            ? `Liên kết xác minh chỉ có hiệu lực trong ${tokenTtlHours} giờ. Hãy yêu cầu gửi lại một liên kết mới bên dưới.`
            : `Verification links expire after ${tokenTtlHours} hours. Request a fresh verification email below.`,
          isAlert: true,
        };
      case "ERROR_USED":
        return {
          tone: "neutral" as const,
          icon: <MailCheck className="h-6 w-6 text-primary" aria-hidden="true" />,
          heading: isVi ? "Liên kết này đã được sử dụng" : "This verification link was already used",
          description: isVi
            ? "Nếu bạn đã xác minh thành công trước đó, hãy kiểm tra trạng thái hoặc đăng nhập vào tài khoản LumiGap."
            : "If you already verified your email earlier, check your verification status or sign in to LumiGap.",
          isAlert: false,
        };
      case "ERROR_LOGIN_REQUIRED":
        return {
          tone: "warning" as const,
          icon: <ShieldAlert className="h-6 w-6 text-amber-600" aria-hidden="true" />,
          heading: isVi ? "Xác nhận tài khoản Google trước" : "Confirm your Google account first",
          description: isVi
            ? "Đăng nhập Google trên trình duyệt này, rồi mở lại liên kết xác minh trong email. Nếu bạn không khởi tạo tài khoản này, hãy đặt lại mật khẩu để khôi phục quyền kiểm soát."
            : "Sign in with Google in this browser, then reopen the verification email link. If you did not start this registration, reset the password to recover control.",
          isAlert: true,
        };
      case "ERROR_ACCOUNT_UNAVAILABLE":
        return {
          tone: "danger" as const,
          icon: <ShieldAlert className="h-6 w-6 text-destructive" aria-hidden="true" />,
          heading: isVi ? "Tài khoản hiện không khả dụng" : "Account is currently unavailable",
          description: isVi
            ? "Không thể hoàn tất xác minh vì tài khoản đang bị tạm khóa hoặc không còn hoạt động."
            : "Verification could not be completed because this account is disabled or no longer active.",
          isAlert: true,
        };
      case "ERROR_INVALID":
        return {
          tone: "danger" as const,
          icon: <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />,
          heading: isVi ? "Liên kết xác minh không hợp lệ" : "Invalid verification link",
          description: isVi
            ? "Liên kết có thể bị thiếu ký tự, đã bị thay thế bởi một email xác minh mới hơn hoặc địa chỉ email đã thay đổi."
            : "This link may be incomplete, superseded by a newer verification email, or bound to a previous email address.",
          isAlert: true,
        };
      case "ERROR_NETWORK":
        return {
          tone: "danger" as const,
          icon: <WifiOff className="h-6 w-6 text-destructive" aria-hidden="true" />,
          heading: isVi ? "Không thể kết nối đến máy chủ" : "Could not reach LumiGap",
          description: isVi
            ? "Kết nối mạng bị gián đoạn. Vui lòng kiểm tra đường truyền và thử lại."
            : "A network error interrupted the request. Check your connection and try again.",
          isAlert: true,
        };
      case "SENDING":
        return {
          tone: "primary" as const,
          icon: <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />,
          heading: isVi ? "Đang gửi email xác minh…" : "Sending verification email…",
          description: isVi
            ? "Vui lòng chờ trong giây lát khi hệ thống xử lý yêu cầu gửi thư xác minh."
            : "Please wait while we request a fresh verification email.",
          isAlert: false,
        };
      case "REQUEST_ACCEPTED":
        return {
          tone: "primary" as const,
          icon: <MailCheck className="h-6 w-6 text-primary" aria-hidden="true" />,
          heading: isVi ? "Đã tiếp nhận yêu cầu gửi email xác minh" : "Verification email requested",
          description: statusDetail
            ?? (isVi
              ? "Hệ thống đã tiếp nhận yêu cầu gửi liên kết xác minh mới. Vui lòng kiểm tra hộp thư đến của bạn."
              : "A new verification email request has been accepted. Please check your inbox."),
          isAlert: false,
        };
      case "WAITING":
      default:
        if (isReverification) {
          return {
            tone: "primary" as const,
            icon: <ShieldCheck className="h-6 w-6 text-primary" aria-hidden="true" />,
            heading: isVi ? "Xác nhận quyền sở hữu hộp thư" : "Confirm mailbox ownership",
            description: hasSentVerificationMail
              ? (isVi
                  ? `Liên kết xác nhận (hiệu lực ${tokenTtlHours} giờ) đã được gửi tới email bên dưới. Mở liên kết trong hộp thư rồi quay lại đây để tiếp tục.`
                  : `A confirmation link (valid for ${tokenTtlHours} hours) was sent to the email below. Open it in your inbox, then return here to continue.`)
              : (isVi
                  ? "Tài khoản của bạn từng đăng nhập qua Google trước khi hệ thống yêu cầu lưu bằng chứng sở hữu hộp thư. Nhấn nút bên dưới để gửi liên kết xác nhận một lần trước khi xem lời mời dự án (hoặc đăng nhập lại bằng Google)."
                  : "Your account previously signed in with Google before mailbox ownership proof was recorded. Click below to send a one-time confirmation link before accessing project invitations (or sign in with Google again)."),
            isAlert: false,
          };
        }
        return {
          tone: "primary" as const,
          icon: <Mail className="h-6 w-6 text-primary" aria-hidden="true" />,
          heading: isVi ? "Kiểm tra hộp thư để xác minh email" : "Check your inbox to verify your email",
          description: isVi
            ? `Chúng tôi đã yêu cầu gửi liên kết xác minh có hiệu lực trong ${tokenTtlHours} giờ đến địa chỉ email bên dưới.`
            : `We requested a verification link valid for ${tokenTtlHours} hours to the email address below.`,
          isAlert: false,
        };
    }
  }, [accessToken, cooldownSeconds, hasSentVerificationMail, isReverification, isVi, onboardingAlreadyDone, screenState, statusDetail, tokenTtlHours, user?.emailVerifiedAt]);

  const iconWrapClass =
    presentation.tone === "success"
      ? "bg-emerald-50 border-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-800/70"
      : presentation.tone === "warning"
        ? "bg-amber-50 border-amber-200 dark:bg-amber-950/50 dark:border-amber-800/70"
        : presentation.tone === "danger"
          ? "bg-destructive/10 border-destructive/25"
          : presentation.tone === "neutral"
            ? "bg-muted border-border"
            : "bg-primary/10 border-primary/20";

  const showResendControls =
    !["CONFIRM_TOKEN", "VERIFYING", "VERIFIED", "SESSION_MISMATCH", "ERROR_ACCOUNT_UNAVAILABLE", "ERROR_LOGIN_REQUIRED"].includes(screenState);

  return (
    <main
      className="w-full rounded-2xl border border-border/90 bg-[hsl(var(--content-bg))] text-card-foreground shadow-glass"
      data-no-i18n
    >
      {/* Top Brand & Utility Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-border/75 px-6 py-4 sm:px-8">
        <Link to="/home" className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md">
          <img
            src={logoImage}
            alt="LumiGap"
            className="h-8 w-auto max-w-[150px] object-contain dark:hidden"
          />
          <img
            src={logoDarkImage}
            alt="LumiGap"
            className="hidden h-8 w-auto max-w-[150px] object-contain dark:block"
          />
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>

      {/* Compact 3-Step Onboarding Progress (only for new accounts still onboarding) */}
      {!isReverification && !onboardingAlreadyDone && (
        <nav
          aria-label={isVi ? "Tiến trình kích hoạt tài khoản" : "Account activation progress"}
          className="border-b border-border/60 bg-muted/25 px-4 py-3 sm:px-8"
        >
          <ol className="grid grid-cols-3 gap-2 text-[11px] sm:text-xs">
            {steps.map((step, index) => (
              <li key={step.id} className="flex flex-col items-center gap-1 text-center sm:flex-row sm:gap-2 sm:text-left">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    step.done
                      ? "bg-emerald-600 text-white dark:bg-emerald-500"
                      : step.active
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-background text-muted-foreground"
                  }`}
                  aria-hidden="true"
                >
                  {step.done ? <Check className="h-3 w-3" /> : index + 1}
                </span>
                <span
                  className={`leading-tight ${
                    step.active
                      ? "font-semibold text-foreground"
                      : step.done
                        ? "font-medium text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground"
                  }`}
                >
                  {step.label}
                </span>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {/* Main Content Body */}
      <div className="space-y-6 px-6 py-7 sm:px-8">
        {/* Status Header */}
        <div className="space-y-3 text-center">
          <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl border ${iconWrapClass}`}>
            {presentation.icon}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground leading-snug">
              {presentation.heading}
            </h1>
            <p
              role={presentation.isAlert ? "alert" : "status"}
              aria-live="polite"
              className="mx-auto max-w-[46ch] text-sm leading-6 text-muted-foreground"
            >
              {presentation.description}
            </p>
          </div>
        </div>

        {/* Destination Email Callout */}
        {destinationEmail && !["VERIFIED", "SESSION_MISMATCH"].includes(screenState) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/35 px-4 py-3">
            <div className="min-w-0 space-y-0.5 text-left">
              <p className="text-xs font-medium text-muted-foreground">
                {isReverification
                  ? (isVi ? "Địa chỉ email cần xác nhận" : "Email address to confirm")
                  : (isVi ? "Địa chỉ email đang chờ xác minh" : "Verification email address")}
              </p>
              <p className="text-sm font-semibold text-foreground break-all">{destinationEmail}</p>
            </div>
            {canCorrectEmail && !editingEmail && screenState !== "CONFIRM_TOKEN" && screenState !== "VERIFYING" && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 gap-1.5 px-2.5 text-xs font-medium text-primary hover:text-primary shrink-0"
                onClick={() => {
                  setNewEmailInput(destinationEmail);
                  setEmailUpdateError(null);
                  setEditingEmail(true);
                }}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isVi ? "Nhập nhầm email?" : "Wrong email?"}</span>
              </Button>
            )}
          </div>
        )}

        {/* Unauthenticated Email Input (when user opens /verify-email directly without session/query email) */}
        {!destinationEmail && showResendControls && (
          <div className="space-y-2 text-left">
            <Label htmlFor="verify-resend-email" className="text-sm font-medium">
              {isVi ? "Nhập địa chỉ email đăng ký của bạn" : "Enter your registration email address"}
            </Label>
            <Input
              id="verify-resend-email"
              type="email"
              autoComplete="email"
              value={manualEmail}
              onChange={e => setManualEmail(e.target.value)}
              placeholder={isVi ? "vd: ban@university.edu.vn" : "e.g. you@university.edu"}
              className="h-10 text-sm"
            />
          </div>
        )}

        {/* Incorrect Registration Email Recovery Form */}
        {editingEmail && canCorrectEmail && (
          <form
            onSubmit={handleUpdateUnverifiedEmail}
            className="space-y-3.5 rounded-xl border border-primary/25 bg-primary/[0.03] p-4 text-left"
          >
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-foreground">
                {isVi ? "Cập nhật địa chỉ email chưa xác minh" : "Update your unverified email address"}
              </h2>
              <p className="text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Liên kết cũ sẽ lập tức bị vô hiệu hóa và hệ thống sẽ gửi liên kết xác minh mới đến địa chỉ bạn vừa sửa."
                  : "Previous verification links will be invalidated immediately and a new link will be sent to the corrected address."}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="correct-new-email" className="text-xs font-medium">
                {isVi ? "Địa chỉ email mới" : "New email address"}
              </Label>
              <Input
                id="correct-new-email"
                type="email"
                required
                autoComplete="email"
                value={newEmailInput}
                onChange={e => setNewEmailInput(e.target.value)}
                className="h-9 bg-background text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="correct-current-password" className="text-xs font-medium">
                {isVi ? "Xác nhận mật khẩu hiện tại" : "Confirm your current password"}
              </Label>
              <PasswordInput
                id="correct-current-password"
                required
                autoComplete="current-password"
                value={currentPasswordInput}
                onChange={e => setCurrentPasswordInput(e.target.value)}
                className="h-9 bg-background text-sm"
              />
            </div>

            {emailUpdateError && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {emailUpdateError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={emailUpdateBusy}
                onClick={() => {
                  setEditingEmail(false);
                  setEmailUpdateError(null);
                  setCurrentPasswordInput("");
                }}
              >
                {isVi ? "Hủy" : "Cancel"}
              </Button>
              <Button type="submit" size="sm" disabled={emailUpdateBusy || !newEmailInput.trim() || !currentPasswordInput}>
                {emailUpdateBusy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{isVi ? "Cập nhật & gửi lại email" : "Update & resend email"}</span>
              </Button>
            </div>
          </form>
        )}

        {/* Primary & Secondary Action Area */}
        <div className="space-y-3">
          {/* Anti-Scanner Explicit Confirmation CTA */}
          {screenState === "CONFIRM_TOKEN" && (
            <Button
              type="button"
              className="h-11 w-full gap-2 text-sm font-semibold"
              onClick={handleConfirmVerification}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{isVi ? "Xác nhận email" : "Confirm email"}</span>
            </Button>
          )}

          {/* Post-Verification Continue CTA */}
          {screenState === "VERIFIED" && (
            <Button
              type="button"
              className="h-11 w-full gap-2 text-sm font-semibold"
              onClick={handleContinueAfterVerify}
            >
              <span>
                {accessToken && user?.emailVerifiedAt
                  ? (onboardingAlreadyDone
                      ? (isVi ? "Tiếp tục" : "Continue")
                      : (isVi ? "Tiếp tục thiết lập hồ sơ học thuật" : "Continue to academic profile"))
                  : (isVi ? "Đăng nhập vào LumiGap" : "Sign in to LumiGap")}
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          {/* Session Mismatch CTA */}
          {screenState === "ERROR_LOGIN_REQUIRED" && <div className="flex flex-wrap gap-3">
            <Button asChild><Link to="/login">{isVi ? "Đăng nhập Google" : "Sign in with Google"}</Link></Button>
            <Button asChild variant="outline"><Link to="/forgot-password">{isVi ? "Đặt lại mật khẩu" : "Reset password"}</Link></Button>
          </div>}
          {screenState === "SESSION_MISMATCH" && (
            <Button
              type="button"
              className="h-11 w-full gap-2 text-sm font-semibold"
              disabled={logout.isPending}
              onClick={handleSignOut}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{isVi ? "Đăng xuất và đăng nhập đúng tài khoản" : "Sign out and sign in to that account"}</span>
            </Button>
          )}

          {/* Network Error Retry CTA */}
          {screenState === "ERROR_NETWORK" && capturedToken && (
            <Button
              type="button"
              className="h-11 w-full gap-2 text-sm font-semibold"
              onClick={handleConfirmVerification}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{isVi ? "Thử xác minh lại" : "Retry verification"}</span>
            </Button>
          )}

          {/* Resend + Status Check Actions */}
          {showResendControls && (
            <>
              <Button
                type="button"
                variant={screenState === "DELIVERY_FAILED" || screenState === "ERROR_EXPIRED" || screenState === "ERROR_INVALID" ? "default" : "default"}
                className="h-11 w-full gap-2 text-sm font-semibold"
                disabled={screenState === "SENDING" || cooldownSeconds > 0 || !destinationEmail.trim()}
                onClick={handleResend}
              >
                {screenState === "SENDING" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Mail className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {cooldownSeconds > 0
                    ? (isVi ? `Gửi lại sau ${cooldownSeconds} giây` : `Resend available in ${cooldownSeconds}s`)
                    : screenState === "DELIVERY_FAILED"
                      ? (isVi ? "Thử gửi lại email xác minh" : "Retry sending verification email")
                      : isReverification && !hasSentVerificationMail && screenState === "WAITING"
                        ? (isVi ? "Gửi email xác nhận" : "Send confirmation email")
                        : (isVi ? "Gửi lại email xác minh" : "Resend verification email")}
                </span>
              </Button>

              {accessToken && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-full gap-2 text-sm font-medium"
                  disabled={checkingStatus}
                  onClick={() => void syncServerVerificationState({ autoRedirectOnVerified: true, manual: true })}
                >
                  <RefreshCw className={`h-4 w-4 ${checkingStatus ? "animate-spin" : ""}`} aria-hidden="true" />
                  <span>{isVi ? "Tôi đã xác minh — kiểm tra trạng thái" : "I've verified — check status"}</span>
                </Button>
              )}
            </>
          )}
        </div>

        {/* Concise Spam & Missing-Email Guidance (Directly Visible) */}
        {showResendControls && (
          <div className="rounded-xl border border-border/75 bg-muted/25 px-4 py-3.5 text-left space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              {isVi ? "Không thấy email trong hộp thư đến?" : "Can't find the email?"}
            </p>
            <ul className="space-y-1 text-xs leading-5 text-muted-foreground list-disc pl-4">
              <li>
                {isVi
                  ? "Kiểm tra thư mục Spam, Quảng cáo hoặc Thư rác và tìm từ khóa \"LumiGap\"."
                  : "Check your Spam, Junk, or Promotions folder and search for \"LumiGap\"."}
              </li>
              <li>
                {isVi
                  ? "Chờ 1–2 phút vì một số máy chủ email trường học có thể lọc thư chậm hơn."
                  : "Allow 1–2 minutes, as university mail servers may delay automated verification messages."}
              </li>
              <li>
                {isVi
                  ? "Nếu bạn mở liên kết xác minh trên điện thoại hoặc tab khác, trang này sẽ tự động cập nhật."
                  : "If you confirm the link on another device or tab, this page will refresh automatically."}
              </li>
            </ul>
          </div>
        )}

        {/* Footer Session Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-xs">
          {user ? (
            <div className="flex items-center gap-3">
              {isReverification && (
                <Link
                  to="/home"
                  className="font-medium text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
                >
                  {isVi ? "Về trang chủ" : "Back to home"}
                </Link>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                disabled={logout.isPending}
                onClick={handleSignOut}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isVi ? "Đăng xuất" : "Sign out"}</span>
              </Button>
            </div>
          ) : (
            <Link
              to="/login"
              className="font-medium text-muted-foreground hover:text-foreground hover:underline underline-offset-4"
            >
              {isVi ? "Quay lại đăng nhập" : "Back to sign in"}
            </Link>
          )}

          {serverState && !user?.emailVerifiedAt && (
            <span className="text-muted-foreground tabular-nums">
              {isVi
                ? `Còn ${serverState.remainingHourly} lượt gửi trong giờ này`
                : `${serverState.remainingHourly} resends left this hour`}
            </span>
          )}
        </div>
      </div>
    </main>
  );
}
