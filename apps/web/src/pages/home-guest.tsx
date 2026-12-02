import { BookOpen } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ResearchSearch } from "@/features/home/components/research-search";
import { HomeDiscovery } from "@/features/home/components/home-discovery";
import { useI18n } from "@/i18n";

export function GuestHomePage() {
  const { t } = useI18n();

  return <div className="research-home mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-7" data-no-i18n>
    <PageHeader
      eyebrow={<><BookOpen className="size-3.5" aria-hidden="true" />{t("A little curiosity. A new possibility.")}</>}
      title="Good questions. Great discoveries."
      lede={t("Find the right papers. Connect the evidence. Discover where your research can go.")}
    />
    <div id="home-research-heading" className="scroll-mt-[calc(var(--app-header-height)+16px)]"><ResearchSearch id="guest-literature-search" /></div>
    <HomeDiscovery />
  </div>;
}
