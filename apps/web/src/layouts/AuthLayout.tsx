import { lazy, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

// Keep Three.js out of the critical login/register render path so auth forms appear immediately.
const ThreePrismBackground = lazy(() =>
  import("@/components/ui/three-prism-background").then((m) => ({
    default: m.ThreePrismBackground,
  })),
);

/**
 * Sign-in, registration and verification: renders the interactive Three.js
 * optical prism background behind auth pages (except /verify-email) with an
 * icon-only toggle to temporarily hide the form and explore the canvas.
 */
export function AuthLayout() {
  const { pathname } = useLocation();
  const isVerifyEmailRoute = pathname === "/verify-email" || pathname === "/activate-account";
  const [isFormHidden, setIsFormHidden] = useState(false);

  useEffect(() => {
    setIsFormHidden(false);
  }, [pathname]);

  useEffect(() => {
    if (!isFormHidden) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsFormHidden(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFormHidden]);

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-x-clip overflow-y-auto px-4 py-12 [padding-bottom:max(3rem,env(safe-area-inset-bottom))] [padding-top:max(3rem,env(safe-area-inset-top))]">
      {!isVerifyEmailRoute && (
        <Suspense fallback={null}>
          <ThreePrismBackground />
        </Suspense>
      )}
      <div className="fixed right-3 top-3 z-20 flex items-center gap-1 rounded-full border border-border/60 bg-background/65 p-1 shadow-sm backdrop-blur-md sm:right-6 sm:top-5">
        {!isVerifyEmailRoute && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={isFormHidden ? "Show form" : "Hide form"}
            aria-pressed={isFormHidden}
            title={isFormHidden ? "Show form" : "Hide form"}
            className="shrink-0 rounded-full text-foreground/70 hover:text-foreground"
            onClick={() => setIsFormHidden((prev) => !prev)}
          >
            {isFormHidden ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
          </Button>
        )}
        <ThemeToggle />
      </div>
      <div
        aria-hidden={isFormHidden || undefined}
        className={`${isVerifyEmailRoute ? "w-full max-w-[540px]" : "w-full max-w-sm"} relative z-10 transition-all duration-300 ${
          isFormHidden ? "pointer-events-none scale-[0.97] select-none opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <Suspense
          fallback={(
            <div className="glass-strong min-h-80 space-y-4 rounded-xl p-6" role="status" aria-live="polite" aria-busy="true">
              <Skeleton className="mx-auto h-7 w-36" />
              <Skeleton className="mx-auto h-4 w-52" />
              <div className="space-y-3 pt-3">
                <Skeleton className="h-10 w-full rounded-md" />
                <Skeleton className="h-10 w-full rounded-md" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          )}
        >
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
