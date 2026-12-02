import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Sign-in, registration and verification: the page (which renders its own
 * brand) centred on the misted page ground (components/layout/mist-background.tsx).
 */
export function AuthLayout() {
  const { pathname } = useLocation();
  const isVerifyEmailRoute = pathname === "/verify-email";

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-x-clip overflow-y-auto px-4 py-12 [padding-bottom:max(3rem,env(safe-area-inset-bottom))] [padding-top:max(3rem,env(safe-area-inset-top))]">
      <div className="absolute right-3 top-3 z-20 sm:right-6 sm:top-5">
        <ThemeToggle />
      </div>
      <div className={isVerifyEmailRoute ? "z-10 w-full max-w-[540px]" : "z-10 w-full max-w-sm"}>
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
