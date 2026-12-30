import type {
  LensCoverage,
  ResearchBrief,
  ResearchBriefNearestPaper,
  ResearchBriefQuestion,
  ResearchBriefQuestionGrounding,
  ResearchBriefSeedPaper,
  ResearchBriefSeedRole,
  ResearchBriefSeedSource,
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
  questionsStatus?: string | null; questionsError?: string | null; seedsStatus?: string | null; seedSource?: unknown;
};

/** research_briefs.seed_source: what the API shows plus facts keyed by internal paper uuid. */
export interface StoredSeedSource extends ResearchBriefSeedSource {
  /** Why each paper chosen on OpenAlex was picked; other papers have no entry. */
  chosenAs: Record<string, ResearchBriefSeedRole>;
  /** Papers the user added one by one; a new selection keeps them. */
  addedPaperIds: string[];
}

/** True for a paper chosen because it already does a kind of study. */
export function isLensRole(role: ResearchBriefSeedRole | null | undefined): role is TrendForecastResearchKind {
  return Boolean(role) && role !== "topic" && role !== "recent" && role !== "overview";
}

export function storedSeedSource(value: unknown): StoredSeedSource | null {
  if (!value || typeof value !== "object" || !("origin" in value)) return null;
  const source = value as StoredSeedSource;
  return { ...source, chosenAs: source.chosenAs ?? {}, addedPaperIds: source.addedPaperIds ?? [] };
}

function toSeedSourceDto(value: unknown): ResearchBriefSeedSource | null {
  const source = storedSeedSource(value);
  if (!source) return null;
  const { origin, eligiblePapers, yearFrom, yearTo, fallbackReason, rulesVersion, selectedAt } = source;
  return { origin, eligiblePapers, yearFrom, yearTo, fallbackReason, rulesVersion, selectedAt };
}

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
    seedsStatus: (row.seedsStatus ?? "idle") as ResearchBrief["seedsStatus"],
    seedSource: toSeedSourceDto(row.seedSource),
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

/**
 * The selected question with the grounding the server stored for it. The client sends only the question's own fields: the
 * grounding comes from the listed question with the same text, or from the question being edited.
 */
export function withStoredGrounding(
  input: Omit<ResearchBriefSelectedQuestion, keyof ResearchBriefQuestionGrounding>,
  questions: readonly ResearchBriefQuestion[],
  current: ResearchBriefSelectedQuestion | null,
): ResearchBriefSelectedQuestion {
  const source = questions.find((item) => item.question === input.question) ?? (input.edited || current?.question === input.question ? current : null);
  return {
    ...input,
    ...(source?.quotes ? { quotes: source.quotes } : {}),
    ...(source?.difference !== undefined ? { difference: source.difference } : {}),
    ...(source?.searchQuery ? { searchQuery: source.searchQuery } : {}),
    ...(source?.nearestPapers !== undefined ? { nearestPapers: source.nearestPapers } : {}),
  };
}

/**
 * Research plan fields a converted project starts with. The brief's direction rests on a few abstracts, so it becomes the
 * problem to explore. The plan starts without research questions: those are settled in the project, from a supported gap
 * or by the team.
 */
export function planFromBrief(selected: ResearchBriefSelectedQuestion, snapshot: Partial<ResearchBriefSourceSnapshot>, topicName: string, description = "") {
  const intro = description.trim();
  return {
    // The project form offers the direction as its description; keep what the user wrote there, and the direction with it.
    problem: (intro.includes(selected.question) ? intro : [selected.question, intro].filter(Boolean).join("\n\n")).slice(0, 5000),
    scope: selected.scope,
    searchStrategy: snapshot.direction?.searchQuery ?? topicName,
  };
}

export function starterTaskTitles(language: TrendForecastLanguage): string[] {
  return language === "en"
    ? ["Read the starting papers", "Find and screen more papers", "Look for research gaps and check the evidence", "Settle the research question"]
    : ["Đọc các bài khởi đầu", "Tìm thêm và duyệt bài báo", "Tìm khoảng trống nghiên cứu và kiểm tra bằng chứng", "Chốt câu hỏi nghiên cứu"];
}

export function seedPaperReason(language: TrendForecastLanguage, addedByUser = false, chosenAs: ResearchBriefSeedRole | null = null): string {
  if (addedByUser) return language === "en" ? "Added from the papers closest to a starting direction" : "Thêm từ các bài gần nhất với hướng tìm hiểu ban đầu";
  if (chosenAs === "overview") return language === "en" ? "Overview of the topic, to read first" : "Bài tổng quan của chủ đề, nên đọc trước";
  if (chosenAs === "recent") return language === "en" ? "Recent paper of the topic from the trend forecast" : "Bài mới của chủ đề, lấy từ dự đoán xu hướng";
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

/** The closest paper with this id that one of the brief's questions shows; the only papers a user can add by id. */
export function listedNearestPaper(row: { questions: unknown; selectedQuestion: unknown }, openalexId: string): ResearchBriefNearestPaper | undefined {
  const questions = [...(Array.isArray(row.questions) ? row.questions : []), row.selectedQuestion] as Array<ResearchBriefQuestionGrounding | null>;
  return questions.flatMap((question) => question?.nearestPapers ?? []).find((paper) => paper.openalexId === openalexId);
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
