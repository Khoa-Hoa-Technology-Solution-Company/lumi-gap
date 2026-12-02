import { useI18n } from "@/i18n";
import { googleAuthOutcome } from "@/features/auth/utils/google-auth-outcome";
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { authApi } from "@/features/auth/api/auth.api";
import { resolvePostAuthPath } from "@/features/auth";
import { consumeAuthReturnTo } from "@/features/auth/utils/auth-return";
import { consumePostLogoutProjectPath } from "@/features/projects/utils/project-workspace-navigation";

export function OAuthCallbackPage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const queryClient = useQueryClient();
  const hasProcessed = useRef(false);

  useEffect(() => {
    if (hasProcessed.current) return;
    hasProcessed.current = true;
    const code = searchParams.get("code");
    const error = searchParams.get("error");

    if (error) {
      toast.error(t(googleAuthOutcome(error)!));
      navigate("/login", { replace: true });
      return;
    }

    if (code) {
      hasProcessed.current = true;
      authApi.exchangeOAuthCode(code)
        .then(({ user, tokens, verificationEmailDelivery }) => {
          setAuth({ user, tokens });
          queryClient.clear();
          queryClient.setQueryData(["current-user"], { user });
          const previousProject = consumePostLogoutProjectPath(user.id);
          const requestedPath = consumeAuthReturnTo() ?? (user.academicRole === "LECTURER" ? undefined : previousProject);
          navigate(resolvePostAuthPath(user, requestedPath), { state: { from: requestedPath, verificationEmailDelivery }, replace: true });
        })
        .catch(() => {
          toast.error(t("identity.google.expired"));
          navigate("/login", { replace: true });
        });
    } else {
      navigate("/login", { replace: true });
    }
  }, [searchParams, navigate, setAuth, queryClient, t]);

  return (
    <div className="flex h-screen w-full items-center justify-center">
      <div className="flex flex-col items-center space-y-4">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
        <p className="text-sm text-slate-500">{t("identity.google.completing")}</p>
      </div>
    </div>
  );
}
