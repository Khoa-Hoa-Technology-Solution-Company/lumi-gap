import { lazy, Suspense, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { BookOpen, Search } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { HomeHeroStage } from "@/features/home/components/home-hero-stage";
import { ResearchComposer } from "@/features/home/components/research-composer";
import { HomeDiscovery } from "@/features/home/components/home-discovery";
import { HomeAgentChat } from "@/features/agent/components/home-agent-chat";
import { LumiOwlMascot } from "@/features/agent/components/lumi-owl-mascot";
import { cn } from "@/utils/cn";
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

const HOME_ENTRY_MODES = [
  { value: "agent", label: "Ask LumiGap Agent" },
  { value: "search", label: "Search papers" },
] as const;
type HomeEntryMode = (typeof HOME_ENTRY_MODES)[number]["value"];

// The agent chat (default) and paper search stay usable independently of the lower section's library data.
export function ResearchEntry() {
  const { t } = useI18n();
  const name = useAuthStore((state) => state.user?.fullName);
  const [mode, setMode] = useState<HomeEntryMode>("agent");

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
        <div className="mb-3.5 flex justify-center">
          <div
            role="tablist"
            aria-label={t("Home entry mode")}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-card/90 p-1 shadow-glass"
          >
            {HOME_ENTRY_MODES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  mode === value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-foreground-2 hover:bg-surface-3/70 hover:text-foreground",
                )}
              >
                {value === "agent" ? (
                  <LumiOwlMascot size="xs" staticOnly className="h-4 w-4" />
                ) : (
                  <Search className="size-3.5" aria-hidden="true" />
                )}
                {t(label)}
              </button>
            ))}
          </div>
        </div>
        {mode === "agent" ? <HomeAgentChat /> : <ResearchComposer canRerank />}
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
