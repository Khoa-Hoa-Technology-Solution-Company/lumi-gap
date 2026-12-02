import { BookOpen } from "lucide-react";
import { HomeHeroStage } from "@/features/home/components/home-hero-stage";
import { ResearchSearch } from "@/features/home/components/research-search";
import { HomeDiscovery } from "@/features/home/components/home-discovery";
import { useI18n } from "@/i18n";

export function GuestHomePage() {
  const { t } = useI18n();

  return (
    <div className="research-home mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-7 sm:py-8" data-no-i18n>
      <HomeHeroStage
        eyebrow={(
          <>
            <BookOpen className="size-3.5" aria-hidden="true" />
            {t("A little curiosity. A new possibility.")}
          </>
        )}
        titleId="home-intro"
        title={(
          <>
            <span>{t("Good questions.")}</span>{" "}
            <span className="text-primary">{t("Great discoveries.")}</span>
          </>
        )}
        lede={t("Find the right papers. Connect the evidence. Discover where your research can go.")}
      >
        <ResearchSearch id="guest-literature-search" />
      </HomeHeroStage>
      <HomeDiscovery />
    </div>
  );
}
