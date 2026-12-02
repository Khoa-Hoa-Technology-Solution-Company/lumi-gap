import type { Paper } from "@trend/shared-types";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { stripDoiPrefix, stripOpenAlexPrefix } from "./paper-detail-utils";
import { PaperCopyButton } from "./paper-copy-button";

export function PaperIdentifiersCard({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const ids = paper.externalIds ?? {};
  const rows: Array<{ label: string; value: string; copyLabel: string }> = [];
  if (ids.doi) rows.push({ label: "DOI", value: stripDoiPrefix(ids.doi), copyLabel: t("Copy DOI") });
  if (ids.openalexId) rows.push({ label: "OpenAlex", value: stripOpenAlexPrefix(ids.openalexId), copyLabel: t("Copy OpenAlex ID") });
  if (ids.arxivId) rows.push({ label: "arXiv", value: ids.arxivId, copyLabel: t("Copy arXiv ID") });
  if (ids.pubmedId) rows.push({ label: "PubMed", value: ids.pubmedId, copyLabel: t("Copy PubMed ID") });
  if (ids.semanticScholarId) rows.push({ label: "Semantic Scholar", value: ids.semanticScholarId, copyLabel: t("Copy Semantic Scholar ID") });

  return (
    <Panel aria-labelledby="paper-identifiers-title">
      <PanelHeader level={3} title={<span id="paper-identifiers-title">{t("Identifiers")}</span>} />
      <PanelBody className="space-y-3">
        {rows.length > 0 ? (
          <dl className="space-y-2">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center gap-2 text-xs">
                <dt className="w-16 shrink-0 text-muted-foreground">{row.label}</dt>
                <dd className="min-w-0 flex-1 truncate font-mono text-foreground-2" title={row.value}>{row.value}</dd>
                <PaperCopyButton value={row.value} label={row.copyLabel} />
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-xs italic text-muted-foreground">{t("No external identifiers recorded for this work.")}</p>
        )}
        <p className="text-xs text-muted-foreground">
          {t("Main source: {{source}} · Metadata quality {{score}}", {
            source: paper.primaryProvider === "user" ? t("User upload") : paper.primaryProvider,
            score: paper.dataQualityScore.toFixed(2),
          })}
        </p>
      </PanelBody>
    </Panel>
  );
}
