import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ResearchComposer } from "@/features/home/components/research-composer";
import { HomeDiscovery } from "@/features/home/components/home-discovery";
import { hasHomeSearch, LITERATURE_PATH } from "@/features/home/utils/home-search";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import "@/features/home/home.css";

const GuestHomePage = lazy(() => import("./home-guest").then((module) => ({ default: module.GuestHomePage })));

export function HomePage() {
  const authenticated = useAuthStore((state) => Boolean(state.tokens?.accessToken));
  const location = useLocation();
  if (hasHomeSearch(new URLSearchParams(location.search))) {
    return <Navigate to={{ pathname: LITERATURE_PATH, search: location.search, hash: location.hash }} replace />;
  }
  return authenticated ? <ResearchHome /> : <Suspense fallback={<HomeSkeleton />}><GuestHomePage /></Suspense>;
}

// Search remains usable independently of the lower section's library data.
export function ResearchEntry() {
  const { t } = useI18n();
  const name = useAuthStore((state) => state.user?.fullName);

  return <div className="research-home mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-7" data-no-i18n>
    <PageHeader
      eyebrow={name ? t("Good to see you, {{name}}", { name }) : t("Research workspace")}
      title="What are you researching today?"
      lede={t("Pick up a thought. Follow the evidence. See where it leads.")}
    />
    <div id="home-research-heading" className="scroll-mt-[calc(var(--app-header-height)+16px)]"><ResearchComposer canRerank /></div>
    <HomeDiscovery authenticated />
  </div>;
}

function ResearchHome() {
  return <ResearchEntry />;
}

function HomeSkeleton() {
  const { t } = useI18n();
  return <div className="mx-auto grid w-full max-w-[1320px] gap-6 px-4 py-6 sm:px-7" role="status" aria-label={t("Loading research workspace")}>
    <Skeleton className="h-12 w-3/4" />
    <Skeleton className="h-36 w-full" />
  </div>;
}
