import { useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import type { AxiosError } from "axios";
import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { PasswordInput } from "./password-input";
import { authApi, loginSchema, resolvePostAuthPath, useLogin, type LoginFormValues } from "@/features/auth";
import { googleAuthOutcome } from "../utils/google-auth-outcome";
import { storeAuthReturnTo } from "@/features/auth/utils/auth-return";
import { consumePostLogoutProjectPath } from "@/features/projects/utils/project-workspace-navigation";
import { useI18n } from "@/i18n";
import { runLoginLightTransition, type LightTransitionOrigin } from "@/utils/login-light-transition";

interface LoginFormProps {
  redirectTo?: string;
}

interface LocationState {
  from?: { pathname: string; search?: string; hash?: string };
}

export function LoginForm({ redirectTo }: LoginFormProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useLogin();
  const { t } = useI18n();
  const submitOriginRef = useRef<LightTransitionOrigin | null>(null);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);
  const googleOutcome = googleAuthOutcome(new URLSearchParams(location.search).get("error"));

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const startGoogleLogin = () => {
    const previousLocation = (location.state as LocationState | null)?.from;
    const requestedPath = previousLocation
      ? `${previousLocation.pathname}${previousLocation.search ?? ""}${previousLocation.hash ?? ""}`
      : redirectTo;
    storeAuthReturnTo(requestedPath);
    window.location.href = authApi.googleAuthorizationUrl();
  };

  const onSubmit = (values: LoginFormValues) => {
    form.clearErrors("root.server");
    login.mutate({ ...values, email: values.email.trim() }, {
      onSuccess: (data) => {
        const previousLocation = (location.state as LocationState | null)?.from;
        const previousProject = consumePostLogoutProjectPath(data.user.id);
        const requestedPath = previousLocation
          ? `${previousLocation.pathname}${previousLocation.search ?? ""}${previousLocation.hash ?? ""}`
          : redirectTo ?? (data.user.academicRole === "LECTURER" ? undefined : previousProject);
        const target = resolvePostAuthPath(data.user, requestedPath);
        const origin = submitOriginRef.current ?? (() => {
          const rect = submitButtonRef.current?.getBoundingClientRect();
          return rect && (rect.width > 0 || rect.height > 0)
            ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
            : null;
        })();
        submitOriginRef.current = null;
        runLoginLightTransition(origin, () => {
          navigate(target, { state: { from: requestedPath }, replace: true });
        });
      },
      onError: (err) => {
        submitOriginRef.current = null;
        const axiosErr = err as AxiosError<{
          error?: {
            code?: string;
            message?: string;
            details?: { fieldErrors?: Record<string, string[] | undefined> };
          };
          message?: string;
        }>;
        const status = axiosErr?.response?.status;
        if (!axiosErr?.response) {
          form.setError("root.server", {
            type: "server",
            message: t("Unable to connect to the server. Please check your connection and try again."),
          });
          return;
        }
        if (status === 401) {
          form.setError("root.server", {
            type: "server",
            message: t("Invalid email or password. Please try again."),
          });
          return;
        }
        if (status === 429) {
          const rateMsg = axiosErr.response?.data?.error?.message ?? axiosErr.response?.data?.message;
          form.setError("root.server", {
            type: "server",
            message: typeof rateMsg === "string"
              ? t(rateMsg)
              : t("Too many login attempts. Please wait a moment and try again."),
          });
          return;
        }
        const errorCode = axiosErr.response?.data?.error?.code;
        const errorMsg = axiosErr.response?.data?.error?.message ?? axiosErr.response?.data?.message;
        const fieldErrors = axiosErr.response?.data?.error?.details?.fieldErrors;
        if (status === 400 || errorCode === "VALIDATION_ERROR" || errorMsg === "Invalid request payload") {
          let handledField = false;
          if (fieldErrors?.email?.length) {
            form.setError("email", { type: "server", message: "Please enter a valid email address." });
            handledField = true;
          }
          if (fieldErrors?.password?.length) {
            form.setError("password", { type: "server", message: "Please check your password and try again." });
            handledField = true;
          }
          if (!handledField) {
            form.setError("root.server", {
              type: "server",
              message: t("Please check your email and password format and try again."),
            });
          }
          return;
        }
        if (status && status >= 500) {
          form.setError("root.server", {
            type: "server",
            message: t("Sign-in is temporarily unavailable. Please try again in a moment."),
          });
          return;
        }
        form.setError("root.server", {
          type: "server",
          message: typeof errorMsg === "string" ? t(errorMsg) : t("Login failed"),
        });
      },
    });
  };

  return (
    <div className="flex flex-col items-center w-full text-slate-900 dark:text-white">
      <Link to="/home" className="mb-6 flex justify-center" aria-label="Back to LumiGap home">
        <img
          src={logoImage}
          alt="LumiGap"
          className="h-16 w-auto max-w-[260px] object-contain sm:h-20 dark:hidden"
        />
        <img
          src={logoDarkImage}
          alt="LumiGap"
          className="hidden h-16 w-auto max-w-[260px] object-contain sm:h-20 dark:block"
        />
      </Link>

      <Link to="/home" className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition-colors hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400">
        <ArrowLeft className="h-4 w-4" />
        Back to LumiGap home
      </Link>

      {googleOutcome && <p role="alert" className="mb-5 rounded-lg border border-border bg-muted/40 p-4 text-sm leading-6 text-foreground">{t(googleOutcome)}</p>}

      <div className="mb-6 space-y-2 text-center w-full">
        <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">Welcome back!</h1>
      </div>

      <Button
        variant="outline"
        className="h-12 w-full font-bold"
        type="button"
        onClick={startGoogleLogin}
      >
        <svg className="mr-2 h-5 w-5" viewBox="0 0 24 24">
          <path
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            fill="#4285F4"
          />
          <path
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            fill="#34A853"
          />
          <path
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            fill="#FBBC05"
          />
          <path
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            fill="#EA4335"
          />
        </svg>
        {t("Continue with Google")}
      </Button>

      <div className="relative my-8 w-full">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-slate-300 dark:border-white/20" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-slate-50 dark:bg-black px-3 text-slate-400 dark:text-muted-foreground rounded-full">
            Or continue with email
          </span>
        </div>
      </div>

      <div className="glass-strong w-full rounded-3xl p-6 shadow-float sm:p-8">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="w-full space-y-5">
            <FormField
              control={form.control}
              name="email"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel className="text-sm font-bold text-slate-900 dark:text-white">Email <span className="text-red-500">*</span></FormLabel>
                  <FormControl>
                    <Input
                      className="h-12 rounded-2xl text-base"
                      type="text"
                      autoComplete="username"
                      placeholder="example@gmail.com"
                      {...field}
                    />
                  </FormControl>
                  {fieldState.error?.message ? (
                    <p role="alert" data-no-i18n className="text-[0.8rem] font-medium text-destructive">
                      {t(fieldState.error.message)}
                    </p>
                  ) : null}
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel className="text-sm font-bold text-slate-900 dark:text-white">Password <span className="text-red-500">*</span></FormLabel>
                  <FormControl>
                    <PasswordInput
                      className="h-12 rounded-2xl text-base"
                      autoComplete="current-password"
                      maxLength={128}
                      placeholder="********"
                      {...field}
                    />
                  </FormControl>
                  {fieldState.error?.message ? (
                    <p role="alert" data-no-i18n className="text-[0.8rem] font-medium text-destructive">
                      {t(fieldState.error.message)}
                    </p>
                  ) : null}
                </FormItem>
              )}
            />

            {form.formState.errors.root?.server?.message && (
              <p role="alert" data-no-i18n className="text-sm font-medium text-destructive">
                {form.formState.errors.root.server.message}
              </p>
            )}

            <div className="flex w-full justify-end pt-1">
              <Link to="/forgot-password" className="text-sm text-[#42bdf5] hover:text-[#20a5e3] transition-colors">
                {t("Forgot password?")}
              </Link>
            </div>

            <Button
              ref={submitButtonRef}
              type="submit"
              className="mt-2 h-12 w-full text-base font-bold"
              disabled={login.isPending}
              onPointerDown={(event) => {
                submitOriginRef.current = { x: event.clientX, y: event.clientY };
              }}
            >
              {login.isPending ? "Logging in..." : "Login"}
            </Button>
          </form>
        </Form>
      </div>

      <p className="mt-6 text-center text-sm text-slate-600 dark:text-gray-400">
        Don&apos;t have an account?{" "}
        <Link
          to={redirectTo ? `/register?returnTo=${encodeURIComponent(redirectTo)}` : "/register"}
          className="font-bold text-[#42bdf5] hover:text-[#20a5e3] transition-colors"
        >
          Register
        </Link>
      </p>
    </div>
  );
}
