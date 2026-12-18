import type {
  LensCoverage,
  ResearchBrief,
  ResearchBriefQuestion,
  ResearchBriefSeedPaper,
  ResearchBriefSelectedQuestion,
  ResearchBriefSourceSnapshot,
  ResearchBriefSummary,
  TrendForecastLanguage,
  TrendForecastResearchDirection,
  TrendForecastResearchKind,
  TrendForecastSignals,
} from "@trend/shared-types";
import { forecastResearchTemplates } from "../trends/trend-forecast-research.js";

export interface BriefRunFacts {
  decisionYear: number;
  horizon: number;
  dataCutoff: Date;
  scopeVersion: string;
}

export interface BriefTopicFacts {
  topicId: string;
  topicName: string;
  subfieldName: string | null;
  probability: number;
  outlook: string;
  signals: unknown;
}

/** The forecast facts copied into the brief so it outlives pruned runs. */
export function buildSourceSnapshot(run: BriefRunFacts, topic: BriefTopicFacts, direction?: TrendForecastResearchDirection): ResearchBriefSourceSnapshot {
  return {
    decisionYear: run.decisionYear,
    horizon: run.horizon,
    dataCutoff: run.dataCutoff.toISOString().slice(0, 10),
    scopeVersion: run.scopeVersion,
    probability: topic.probability,
    outlook: topic.outlook as ResearchBriefSourceSnapshot["outlook"],
    signals: topic.signals as TrendForecastSignals,
    ...(direction
      ? { direction: { kind: direction.kind, researchQuestion: direction.researchQuestion, scope: direction.scope, evidenceToSeek: direction.evidenceToSeek, searchQuery: direction.searchQuery } }
      : {}),
  };
}

export function directionQuestion(direction: Pick<TrendForecastResearchDirection, "kind" | "researchQuestion" | "scope" | "evidenceToSeek">): ResearchBriefQuestion {
  return { question: direction.researchQuestion, scope: direction.scope, evidenceToSeek: direction.evidenceToSeek, whyNow: "", paperIds: [], kind: direction.kind, origin: "template" };
}

/** The starting questions: the direction's template, or one template per lens for a topic without a direction. */
export function buildTemplateQuestions(topicName: string, language: TrendForecastLanguage, direction?: TrendForecastResearchDirection): ResearchBriefQuestion[] {
  if (direction) return [directionQuestion(direction)];
  return forecastResearchTemplates(topicName, language).map((template) => directionQuestion({ ...template }));
}

type SummaryRow = {
  id: string; status: string; topicId: string; topicName: string; subfieldName: string | null; directionKind: string | null;
  projectId: string | null; createdAt: Date; updatedAt: Date; sourceSnapshot: unknown; selectedQuestion: unknown;
};

export function toBriefSummary(row: SummaryRow, projectPublicId: string | null): ResearchBriefSummary {
  const snapshot = (row.sourceSnapshot ?? {}) as Partial<ResearchBriefSourceSnapshot>;
  const selected = row.selectedQuestion as Partial<ResearchBriefSelectedQuestion> | null;
  return {
    id: row.id,
    status: row.status as ResearchBriefSummary["status"],
    topicId: row.topicId,
    topicName: row.topicName,
    subfieldName: row.subfieldName,
    directionKind: row.directionKind as TrendForecastResearchKind | null,
    projectId: projectPublicId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    probability: typeof snapshot.probability === "number" ? snapshot.probability : 0,
    selectedQuestion: selected?.question ?? null,
  };
}

type BriefRow = SummaryRow & {
  sourceKind: string; forecastRunId: string | null; language: string; questions: unknown; coverage?: unknown;
  questionsStatus?: string | null; questionsError?: string | null;
};

export function toBriefDto(
  row: BriefRow,
  extras: { seedPapers: ResearchBriefSeedPaper[]; gapAnalysis: ResearchBrief["gapAnalysis"]; projectPublicId: string | null },
): ResearchBrief {
  return {
    id: row.id,
    status: row.status as ResearchBrief["status"],
    sourceKind: row.sourceKind as ResearchBrief["sourceKind"],
    forecastRunId: row.forecastRunId,
    topicId: row.topicId,
    topicName: row.topicName,
    subfieldName: row.subfieldName,
    directionKind: row.directionKind as TrendForecastResearchKind | null,
    language: row.language as TrendForecastLanguage,
    source: row.sourceSnapshot as ResearchBriefSourceSnapshot,
    seedPapers: extras.seedPapers,
    coverage: Array.isArray(row.coverage) ? (row.coverage as LensCoverage[]) : [],
    questions: Array.isArray(row.questions) ? (row.questions as ResearchBriefQuestion[]) : [],
    selectedQuestion: (row.selectedQuestion as ResearchBriefSelectedQuestion | null) ?? null,
    questionsStatus: (row.questionsStatus ?? "template") as ResearchBrief["questionsStatus"],
    questionsError: row.questionsError ?? null,
    gapAnalysis: extras.gapAnalysis,
    projectId: extras.projectPublicId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Research plan fields a converted project starts with. */
export function planFromBrief(selected: ResearchBriefSelectedQuestion, snapshot: Partial<ResearchBriefSourceSnapshot>, topicName: string, questionId: string) {
  return {
    questions: [{ id: questionId, text: selected.question.slice(0, 1000) }],
    scope: selected.scope,
    searchStrategy: snapshot.direction?.searchQuery ?? topicName,
  };
}

export function starterTaskTitles(language: TrendForecastLanguage): string[] {
  return language === "en"
    ? ["Read the starting papers", "Confirm the gap with evidence", "Write the research plan"]
    : ["Đọc các bài khởi đầu", "Xác nhận khoảng trống với bằng chứng", "Viết kế hoạch nghiên cứu"];
}

export function seedPaperReason(language: TrendForecastLanguage): string {
  return language === "en" ? "Representative paper from the trend forecast" : "Bài tiêu biểu từ dự đoán xu hướng";
}

export function gapEvidencePaperReason(language: TrendForecastLanguage): string {
  return language === "en" ? "Evidence paper approved in the brief's gap analysis" : "Bài bằng chứng đã duyệt trong phân tích khoảng trống của brief";
}

/** Recorded as the screening comment, which becomes the paper's inclusion reason. */
export function gapEvidenceInclusionComment(language: TrendForecastLanguage): string {
  return language === "en"
    ? "Included automatically: approved as evidence in the research brief's gap analysis before the project was created."
    : "Tự động đưa vào: bài đã được duyệt làm bằng chứng trong phân tích khoảng trống của research brief trước khi tạo dự án.";
}

export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; meta?: { code?: string } } | null)?.code;
  return code === "P2002" || code === "23505" || (error as { meta?: { code?: string } } | null)?.meta?.code === "23505";
}

/** Title folded for duplicate detection: case, accents and punctuation ignored (same rule as trend.service titleKey). */
export function seedTitleKey(title: string): string {
  return title.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** One record per work, keeping input order: a preprint and its published version (same title or DOI) count once. */
export function distinctWorks<P extends { title: string; doi?: string | null }>(papers: readonly P[]): P[] {
  const seen = new Set<string>();
  const out: P[] = [];
  for (const paper of papers) {
    const keys = [`t:${seedTitleKey(paper.title)}`, ...(paper.doi ? [`d:${paper.doi.toLowerCase()}`] : [])];
    const duplicate = keys.some((key) => seen.has(key));
    // A skipped duplicate still registers its keys, so a third record matching only its DOI is caught too.
    keys.forEach((key) => seen.add(key));
    if (!duplicate) out.push(paper);
  }
  return out;
}
