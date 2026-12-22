import { Link } from "react-router-dom";
import type { ResearchBrief, ResearchBriefQuestionGrounding, ResearchBriefStudyAspect } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { NearestPapers } from "./nearest-papers";

const ASPECT_KEYS: Record<ResearchBriefStudyAspect, string> = {
  method: "Brief aspect method",
  data: "Brief aspect data",
  population: "Brief aspect population",
  setting: "Brief aspect setting",
  measure: "Brief aspect measure",
  result: "Brief aspect result",
};

function PaperName({ id, title }: { id: string; title: string | undefined }) {
  const { t } = useI18n();
  if (!title) return <span>{t("Brief paper no longer listed")}</span>;
  return <Link to={`/papers/${id}`} className="break-words font-medium text-primary hover:underline">{title}</Link>;
}

/**
 * What an AI question rests on, folded: passages of the starting papers, the difference from one that did similar work,
 * and the papers closest to it on OpenAlex.
 */
export function QuestionGrounding({ brief, grounding, note }: { brief: ResearchBrief; grounding: ResearchBriefQuestionGrounding; note?: string }) {
  const { t } = useI18n();
  const quotes = grounding.quotes ?? [];
  const difference = grounding.difference;
  const nearest = grounding.nearestPapers;
  if (!quotes.length && !difference && nearest === undefined) return null;
  const titles = new Map(brief.seedPapers.map((paper) => [paper.id, paper.title]));
  return (
    <details className="mt-2 text-xs leading-relaxed text-foreground-2" data-grounding>
      <summary className="w-fit cursor-pointer py-1 font-semibold text-foreground">{t("Brief question grounding")}</summary>
      <div className="mt-1 space-y-3 border-l-2 border-border pl-3">
        {note && <p>{note}</p>}
        {quotes.length > 0 && (
          <div>
            <p className="font-semibold">{t("Brief question quotes")}</p>
            <ul className="mt-1 space-y-2">
              {quotes.map((quote) => (
                <li key={`${quote.paperId}:${quote.text}`}>
                  <q className="break-words italic" data-no-i18n>{quote.text}</q>
                  <p className="mt-0.5">{quote.about && <span>{t(ASPECT_KEYS[quote.about])} · </span>}<PaperName id={quote.paperId} title={titles.get(quote.paperId)} /></p>
                </li>
              ))}
            </ul>
          </div>
        )}
        {difference && (
          <div>
            <p className="font-semibold">{t("Brief question difference")}</p>
            <p className="mt-1">{t("Brief question compared to")} <PaperName id={difference.comparedTo} title={titles.get(difference.comparedTo)} /></p>
            <p className="mt-0.5">{t(ASPECT_KEYS[difference.dimension])}: <span lang={brief.language} data-no-i18n>{difference.text}</span></p>
          </div>
        )}
        {quotes.length > 0 && <p className="text-muted-foreground">{t("Brief question grounding note")}</p>}
        {nearest !== undefined && <NearestPapers brief={brief} papers={nearest} />}
      </div>
    </details>
  );
}
