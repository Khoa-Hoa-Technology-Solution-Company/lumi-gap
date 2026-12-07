import { PageHeader } from "@/components/page-header";
import { useI18n } from "@/i18n";
import { ResearchBriefList } from "@/features/research-briefs/components/research-brief-list";

export function ResearchBriefsPage() {
  const { t } = useI18n();
  return (
    <main className="min-w-0">
      <PageHeader title="Saved research directions" lede={t("Turn a forecast into a research question, an evidence-checked gap and a project.")} />
      <ResearchBriefList />
    </main>
  );
}
