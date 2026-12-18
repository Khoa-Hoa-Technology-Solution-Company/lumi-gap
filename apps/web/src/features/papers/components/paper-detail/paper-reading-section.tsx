import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Globe, Sparkles } from "lucide-react";
import type { Paper, PaperAiAnalysis, PaperTopic } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { formatLanguageName } from "@/utils/language";

export interface PaperReadingSectionProps {
  paper: Paper;
  displayAbstract?: string;
  showTranslation: boolean;
  translationLanguage?: string;
  translationSourceLanguage?: string;
  translationProvider?: string;
  onToggleTranslation: () => void;
}

export function formatTranslationSourceLabel(sourceLanguage?: string): string {
  return sourceLanguage?.trim()
    ? formatLanguageName(sourceLanguage)
    : "the original language";
}

export function PaperReadingSection({
  paper,
  displayAbstract,
  showTranslation,
  translationLanguage,
  translationSourceLanguage,
  translationProvider = "AI Translator",
  onToggleTranslation,
}: PaperReadingSectionProps) {
  const { t } = useI18n();
  const [isAbstractExpanded, setIsAbstractExpanded] = useState(false);

  const abstractText = displayAbstract || paper.abstractText;
  const isLongAbstract = Boolean(abstractText && abstractText.length > 600);
  const aiAnalysis = paper.aiAnalysis;
  const sourceLabel = t(formatTranslationSourceLabel(translationSourceLanguage));

  return (
    <div className="space-y-5">
      {aiAnalysis?.summary && (
        <div className="rounded-xl bg-teal-soft px-5 py-4" data-testid="paper-tldr">
          <div className="mb-1.5 flex items-center gap-2">
            <b className="font-mono text-xs font-medium tracking-wide text-teal">TLDR</b>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Sparkles className="h-3 w-3 text-teal" aria-hidden="true" />
              {t("AI, grounded in the abstract")}
            </span>
          </div>
          <p className="text-[0.9375rem] leading-relaxed text-foreground">{aiAnalysis.summary}</p>
        </div>
      )}

      <Panel aria-labelledby="paper-abstract-title">
        <PanelHeader
          title={<span id="paper-abstract-title">{t("Abstract")}</span>}
          actions={showTranslation ? (
            <span className="text-xs text-muted-foreground">{t("Translated")}</span>
          ) : undefined}
        />
        <PanelBody className="space-y-3">
          {abstractText ? (
            <>
              <p className={`text-[0.9375rem] leading-[1.7] text-foreground-2 ${isLongAbstract && !isAbstractExpanded ? "line-clamp-5" : ""}`}>
                {abstractText}
              </p>
              {isLongAbstract && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsAbstractExpanded((prev) => !prev)}
                  className="-ml-2 text-primary hover:text-primary"
                >
                  {isAbstractExpanded ? (
                    <>{t("Show less")} <ChevronUp /></>
                  ) : (
                    <>{t("Read full abstract")} <ChevronDown /></>
                  )}
                </Button>
              )}
            </>
          ) : (
            <p className="text-sm italic text-muted-foreground">{t("No abstract available for this work.")}</p>
          )}

          {showTranslation && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary-soft p-3 text-xs text-foreground-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 shrink-0 text-primary" />
                <span>
                  {t("Translated from {{source}} to {{target}} by {{provider}}; original available.", {
                    source: sourceLabel,
                    target: formatLanguageName(translationLanguage || "vi"),
                    provider: translationProvider,
                  })}
                </span>
              </div>
              <Button variant="outline" size="sm" onClick={onToggleTranslation}>
                {t("View original {{source}}", { source: sourceLabel })}
              </Button>
            </div>
          )}
        </PanelBody>
      </Panel>

      <StructuredAnalysis aiAnalysis={aiAnalysis} />
      <TopicsAndKeywords paper={paper} />
    </div>
  );
}

function listOrNull(values?: string[] | null): string[] | null {
  return values && values.length > 0 ? values : null;
}

function StructuredAnalysis({ aiAnalysis }: { aiAnalysis?: PaperAiAnalysis }) {
  const { t } = useI18n();
  const fields: Array<{ label: string; text?: string | null; items?: string[] | null }> = [
    { label: t("Research questions"), items: listOrNull(aiAnalysis?.researchQuestions) },
    { label: t("Core Methods"), text: aiAnalysis?.methods },
    { label: t("Dataset / Tooling"), text: aiAnalysis?.dataset },
    { label: t("Main Findings"), items: listOrNull(aiAnalysis?.findings) },
    { label: t("Key Contributions"), items: listOrNull(aiAnalysis?.contributions) },
    { label: t("Limitations"), items: listOrNull(aiAnalysis?.limitations) },
    { label: t("Future Work"), items: listOrNull(aiAnalysis?.futureWork) },
  ];
  const present = fields.filter((field) => field.text || field.items);

  return (
    <Panel aria-labelledby="paper-analysis-title">
      <PanelHeader
        title={<span id="paper-analysis-title">{t("Structured paper knowledge")}</span>}
        description={t("Extracted once from the title and abstract. Empty fields remain unavailable rather than inferred.")}
      />
      <PanelBody>
        {present.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            {t("Structured knowledge extractions are not available for this work yet.")}
          </div>
        ) : (
          <>
            <dl className="grid gap-3 md:grid-cols-2">
              {present.map((field) => (
                <div key={field.label} className="min-w-0 rounded-lg bg-surface-2 p-4">
                  <dt className="mb-1.5 text-xs font-medium text-muted-foreground">{field.label}</dt>
                  <dd className="text-sm leading-relaxed text-foreground-2">
                    {field.items && field.items.length > 1 ? (
                      <ul className="list-disc space-y-1 pl-4">
                        {field.items.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    ) : (
                      field.text ?? field.items?.[0]
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {aiAnalysis && (
              <p className="mt-3 text-xs text-muted-foreground">
                {t("Extracted by AI · prompt {{version}}", { version: aiAnalysis.analysisPromptVersion })}
              </p>
            )}
          </>
        )}
      </PanelBody>
    </Panel>
  );
}

function topicHierarchy(topic: PaperTopic): string {
  return [topic.domainName, topic.fieldName, topic.subfieldName].filter(Boolean).join(" › ");
}

function TopicsAndKeywords({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const topics = paper.topics ?? [];
  const keywords = paper.keywords ?? [];

  return (
    <Panel aria-labelledby="paper-topics-title">
      <PanelHeader
        title={<span id="paper-topics-title">{t("Research topics and keywords")}</span>}
        description={t("OpenAlex classification: domain › field › subfield")}
      />
      <PanelBody className="space-y-4">
        {topics.length > 0 && (
          <ul className="grid gap-2.5">
            {topics.map((topic) => {
              const percent = topic.confidence !== undefined ? Math.round(topic.confidence * 100) : undefined;
              const hierarchy = topicHierarchy(topic);
              return (
                <li key={topic.topicId || topic.openalexTopicId || topic.topicName} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/trends/${encodeURIComponent(topic.topicName)}`}
                      className="min-w-0 truncate text-sm font-medium text-foreground hover:text-primary"
                    >
                      {topic.topicName}
                    </Link>
                    {percent !== undefined && <span className="shrink-0 font-mono text-xs text-muted-foreground">{percent}%</span>}
                  </div>
                  {hierarchy && <p className="truncate text-xs text-muted-foreground">{hierarchy}</p>}
                  {percent !== undefined && (
                    <div
                      className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      aria-label={t("Topic confidence")}
                    >
                      <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {keywords.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {keywords.map((keyword) => (
              <Link
                key={keyword.keywordId || keyword.keywordName}
                to={`/home?q=${encodeURIComponent(keyword.keywordName)}`}
                className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground-2 transition-colors hover:border-border-strong hover:text-foreground"
              >
                {keyword.keywordName}
                {keyword.detectedBy === "ai" && <Badge variant="teal" className="px-1.5 py-0 text-[10px]">AI</Badge>}
              </Link>
            ))}
          </div>
        )}

        {topics.length === 0 && keywords.length === 0 && (
          <p className="text-xs italic text-muted-foreground">{t("No topics or keywords recorded for this work.")}</p>
        )}
      </PanelBody>
    </Panel>
  );
}
