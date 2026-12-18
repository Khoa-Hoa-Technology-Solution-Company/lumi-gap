import { DOCS_SECTIONS as S, docsPath } from "../../docs-section-ids";
import type { DocsModuleContent } from "../../docs.types";
import type { PaperScoresSectionId } from "./index";

export const paperScoresEn: DocsModuleContent<PaperScoresSectionId> = {
  groupHeading: "Paper scores",
  sections: {
    [S.paperQuality]: {
      heading: "Quality: metadata completeness",
      summary: "The **Quality** figure on search result cards tells you whether a paper's record has its descriptive fields. It does **not** judge the scientific quality of the paper.",
      body: [
        { kind: "heading", id: "fields", text: "The seven fields checked" },
        {
          kind: "table",
          columns: ["Field", "Counts as present when"],
          rows: [
            ["Title", "Not empty."],
            ["Abstract", "At least **250 characters** long. A short citation line that OpenAlex sometimes stores instead of an abstract does not count."],
            ["DOI", "Not empty."],
            ["Journal / venue", "Not empty."],
            ["Publication year", "A positive whole number."],
            ["Authors", "At least one author."],
            ["Open-access link", "An open-access URL is available."],
          ],
        },
        {
          kind: "formula",
          lines: ["Quality = (fields present) / 7 × 100%"],
          legendHeading: "Where:",
          legend: [{ symbol: "7", meaning: "The number of fields in the table above. Every field has the same weight." }],
        },
        {
          kind: "example",
          heading: "Example",
          blocks: [
            { kind: "paragraph", text: "A paper with a title, a 1,200-character abstract, a DOI, a journal name, the year 2021 and 4 authors, but no open-access link: 6 / 7 fields, **Quality = 86%**." },
          ],
        },
        { kind: "heading", id: "colors", text: "The coloured dot" },
        {
          kind: "callout",
          tone: "convention",
          text: "**Green** when Quality ≥ 80% (6 or 7 fields), **amber** below that. The 80% threshold is a project choice that separates nearly complete records from records missing several fields.",
        },
        { kind: "heading", id: "when", text: "When the score is computed" },
        {
          kind: "list",
          items: [
            "Papers imported from OpenAlex are scored again **on every import** (sync, topic import, topic watch, …).",
            "Papers uploaded by users use a separate rubric when the request is submitted (metadata, DOI, duplicates, topic classification, …). That rubric also sets the download credit cost, so the two kinds of paper cannot be compared directly.",
          ],
        },
        {
          kind: "callout",
          tone: "limitation",
          items: [
            "It only checks whether a field **is there**, not whether its content is correct.",
            "A paper without an open-access link can still be excellent; it only loses 1 / 7.",
            "High Quality does **not** mean a paper is highly cited. See [Research signal](" + docsPath(S.paperResearchSignal) + ") for impact.",
          ],
        },
      ],
    },
    [S.paperResearchSignal]: {
      heading: "Research signal (Overall Signal)",
      summary: "The **Overall Signal** on the paper detail page combines citation impact, recency and metadata completeness. It is a fixed formula and **does not use AI**.",
      body: [
        {
          kind: "formula",
          lines: ["Overall = 0.75 × Citation impact + 0.20 × Recency + 0.05 × Metadata"],
          caption: "Each component is between 0 and 1; the result is shown out of 100.",
          legendHeading: "Where:",
          legend: [
            { symbol: "Citation impact", meaning: "See [how it is computed](" + docsPath(S.paperResearchSignal, "impact") + ") below." },
            { symbol: "Recency", meaning: "See [how it is computed](" + docsPath(S.paperResearchSignal, "recency") + ") below." },
            { symbol: "Metadata", meaning: "The [Quality](" + docsPath(S.paperQuality) + ") score written as 0–1." },
          ],
        },
        {
          kind: "callout",
          tone: "convention",
          text: "The 75% / 20% / 5% weights are a project choice (version `paper-score-v3`): citation impact is the strongest signal, recency still matters, and metadata only slightly penalises incomplete records.",
        },
        { kind: "heading", id: "impact", text: "Citation impact" },
        { kind: "paragraph", text: "The field-normalised OpenAlex indicators are used when available; raw citation counts are used only when they are not:" },
        {
          kind: "table",
          columns: ["Available data", "Citation impact"],
          rows: [
            ["Percentile and FWCI", "0.7 × percentile + 0.3 × FWCI'"],
            ["Percentile only", "percentile"],
            ["FWCI only", "FWCI'"],
            ["Neither", "log₁₀(citations per year + 1) / log₁₀(101)"],
          ],
        },
        {
          kind: "formula",
          lines: ["FWCI' = FWCI / (FWCI + 1)", "citations per year = citations / max(1, current year − publication year)"],
          legendHeading: "Where:",
          legend: [
            { symbol: "percentile", meaning: "OpenAlex `citation_normalized_percentile` (0–1): the share of works of the same type, year and field that this paper out-cites." },
            { symbol: "FWCI", meaning: "Field-Weighted Citation Impact. FWCI = 1 is the world average, which gives FWCI' = 0.5. Very high FWCI approaches 1 without exceeding it." },
            { symbol: "101", meaning: "100 citations per year or more gives the maximum of 1. Dividing by age keeps new papers from being penalised against papers that have had years to collect citations." },
          ],
        },
        { kind: "sources", ids: ["openalex-works"] },
        { kind: "heading", id: "recency", text: "Recency" },
        {
          kind: "formula",
          lines: ["Recency = max(0, 1 − (current year − publication year) / 10)"],
          legendHeading: "Where:",
          legend: [{ symbol: "10", meaning: "A 10-year window: this year's papers score 1, papers older than 10 years score 0. A future-dated (in-press) paper scores 1." }],
        },
        {
          kind: "example",
          heading: "Worked example (current year 2026)",
          blocks: [
            { kind: "paragraph", text: "A 2021 paper with 120 citations, no OpenAlex percentile or FWCI, and Quality = 6 / 7." },
            {
              kind: "formula",
              lines: [
                "Citations per year = 120 / 5 = 24",
                "Impact   = log₁₀(25) / log₁₀(101) = 1.398 / 2.004 ≈ 0.70",
                "Recency  = 1 − 5 / 10 = 0.50",
                "Metadata = 6 / 7 ≈ 0.86",
                "Overall  = 0.75 × 0.70 + 0.20 × 0.50 + 0.05 × 0.86 ≈ 0.67  →  67 / 100",
              ],
            },
            { kind: "paragraph", text: "If the same paper had percentile 0.90 and FWCI 1.5, Impact = 0.7 × 0.90 + 0.3 × 0.60 = **0.81**." },
          ],
        },
        {
          kind: "callout",
          tone: "limitation",
          items: [
            "This is a signal from metadata, **not** an assessment of whether the paper is scientifically correct.",
            "It does not depend on your search: relevance to a query is computed separately during search.",
            "The score is recomputed when the paper is imported again. Between imports, citation counts and recency can be out of date.",
          ],
        },
      ],
    },
  },
};
