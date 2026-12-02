import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { HomeHeroStage } from "@/features/home/components/home-hero-stage";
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

  return (
    <div className="research-home mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-7 sm:py-8" data-no-i18n>
      <HomeHeroStage
        eyebrow={(
          <>
            <BookOpen className="size-3.5" aria-hidden="true" />
            {name ? t("Good to see you, {{name}}", { name }) : t("Research workspace")}
          </>
        )}
        titleId="home-research-title"
        title={t("What are you researching today?")}
        lede={t("Pick up a thought. Follow the evidence. See where it leads.")}
      >
        <ResearchComposer canRerank />
      </HomeHeroStage>
      <HomeDiscovery authenticated />
    </div>
  );
}

function ResearchHome() {
  return <ResearchEntry />;
}

function HomeSkeleton() {
  const { t } = useI18n();
  return (
    <div className="mx-auto grid w-full max-w-[1180px] gap-6 px-4 py-8 sm:px-7" role="status" aria-label={t("Loading research workspace")}>
      <Skeleton className="mx-auto h-12 w-2/3" />
      <Skeleton className="mx-auto h-32 w-full max-w-[820px]" />
    </div>
  );
}
