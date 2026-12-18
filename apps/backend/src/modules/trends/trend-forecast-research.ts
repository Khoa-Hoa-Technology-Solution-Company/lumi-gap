import type {
  TrendForecastLanguage,
  TrendForecastResearchDirection,
  TrendForecastResearchKind,
  TrendForecastResearchSignal,
  TrendForecastTopic,
} from "@trend/shared-types";
import { OTHER_SUBFIELD } from "./trend-forecast-field.js";

type ResearchTopic = Pick<TrendForecastTopic, "topicId" | "topicName" | "subfieldName" | "signals" | "flagged">;
type Lens = { kind: TrendForecastResearchKind; basis: [TrendForecastResearchSignal, TrendForecastResearchSignal]; strength: number };
type ResearchCopy = {
  question: (topic: string) => string;
  scope: string;
  evidence: string;
};

const MIN_SHARE_CHANGE = 15;
const MIN_NEIGHBOR_DIVERGENCE = 20;
const MIN_ATTENTION_CHANGE = 20;
const MAX_SHARE_CHANGE_FOR_ATTENTION = 10;
const MAX_DIRECTIONS_PER_LENS_AND_SUBFIELD = 2;

const SEARCH_TERMS: Record<TrendForecastResearchKind, string> = {
  "field-validation": "real-world validation",
  reproducibility: "benchmark replication",
  transfer: "cross-dataset evaluation",
};

const COPY: Record<TrendForecastLanguage, Record<TrendForecastResearchKind, ResearchCopy>> = {
  vi: {
    "field-validation": {
      question: (topic) => `Khi đánh giá ${topic} bằng dữ liệu thu tại nơi triển khai, kết quả thay đổi thế nào so với khi dùng dữ liệu thí nghiệm?`,
      scope: "Khoanh vào một ứng dụng, một phương pháp và một thước đo. Đối chiếu dữ liệu triển khai với dữ liệu thu trong điều kiện kiểm soát.",
      evidence: "Tìm bài đánh giá cùng phương pháp và thước đo trong cả hai bối cảnh. Ưu tiên bài mô tả cách lấy mẫu và điều kiện triển khai.",
    },
    reproducibility: {
      question: (topic) => `Với cùng dữ liệu, thước đo và phương pháp đối chứng, các nhóm độc lập có tái lập được kết quả đã công bố về ${topic} không?`,
      scope: "Chọn một phương pháp và một bộ chuẩn có thể chạy lại. Giữ cố định phiên bản dữ liệu và cách tính chỉ số.",
      evidence: "Tìm bài tái lập độc lập hoặc nghiên cứu báo cáo khác biệt khi dùng cùng cấu hình. Kiểm tra mã, phiên bản dữ liệu và độ bất định của kết quả.",
    },
    transfer: {
      question: (topic) => `Phương pháp nghiên cứu về ${topic} đạt kết quả thế nào trên một bộ dữ liệu độc lập khi giữ nguyên thước đo và cách đánh giá?`,
      scope: "Chọn một công trình có phương pháp và thước đo rõ ràng. Đối chiếu bộ dữ liệu gốc với một bộ khác về nguồn, đối tượng hoặc điều kiện thu thập.",
      evidence: "Tìm bài kiểm định trên nhiều bộ dữ liệu có báo cáo kết quả riêng cho từng bộ. Đối chiếu các nghiên cứu đã thử điều kiện bạn định chọn.",
    },
  },
  en: {
    "field-validation": {
      question: (topic) => `How do results for ${topic} change when evaluated on data collected in deployment compared with data collected under controlled conditions?`,
      scope: "Choose one application, one method and one outcome measure. Compare deployment data with data collected under controlled conditions.",
      evidence: "Look for studies with the same method and outcome measure in both settings. Check how each study sampled and collected its deployment data.",
    },
    reproducibility: {
      question: (topic) => `Have independent groups reproduced the published results for ${topic} using the same data, metric and baseline?`,
      scope: "Choose one method and a benchmark that can be rerun. Hold the dataset version and metric definition fixed.",
      evidence: "Look for independent replications or studies reporting different results with the same setup. Check code, data versions and uncertainty estimates.",
    },
    transfer: {
      question: (topic) => `How do methods in ${topic} perform on an independent dataset when evaluated with the original metric and protocol?`,
      scope: "Choose a study with a clearly defined method and outcome measure. Compare the original dataset with one from a different population, source or setting.",
      evidence: "Look for cross-dataset studies that report results per dataset. Check which studies already test the conditions you intend to study.",
    },
  },
};

function researchLens(signals: ResearchTopic["signals"]): Lens | undefined {
  const {
    firstHalfShareChangePct: recent,
    lastYearShareChangePct: prior,
    neighborShareChangePct: neighbors,
    secondaryAttentionChangePct: attention,
  } = signals;
  if (!Number.isFinite(recent)) return undefined;

  // Secondary mentions and primary share are different measures. Apply separate cutoffs.
  if (Number.isFinite(attention) && attention >= MIN_ATTENTION_CHANGE && recent <= MAX_SHARE_CHANGE_FOR_ATTENTION) {
    return { kind: "field-validation", basis: ["secondaryAttentionChangePct", "firstHalfShareChangePct"], strength: attention };
  }
  if (Number.isFinite(prior) && recent * prior < 0 && Math.min(Math.abs(recent), Math.abs(prior)) >= MIN_SHARE_CHANGE) {
    return { kind: "reproducibility", basis: ["firstHalfShareChangePct", "lastYearShareChangePct"], strength: Math.min(Math.abs(recent), Math.abs(prior)) };
  }
  // Zero neighbor change also represents a missing peer signal in existing forecasts.
  const divergence = Math.abs(recent - neighbors);
  if (Number.isFinite(neighbors) && neighbors !== 0 && Math.abs(recent) >= MIN_SHARE_CHANGE && divergence >= MIN_NEIGHBOR_DIVERGENCE) {
    return { kind: "transfer", basis: ["firstHalfShareChangePct", "neighborShareChangePct"], strength: divergence };
  }
  return undefined;
}

/**
 * Pick questions from independent signal contrasts. Strength orders examples within each subfield and lens.
 * The cutoffs are exploratory heuristics; evidence about the question comes from the literature workflow.
 */
export function buildForecastResearchDirections(topics: readonly ResearchTopic[], language: TrendForecastLanguage): TrendForecastResearchDirection[] {
  const groups = new Map<string, Array<{ direction: TrendForecastResearchDirection; strength: number }>>();
  for (const topic of topics) {
    if (topic.flagged || !topic.signals) continue;
    const lens = researchLens(topic.signals);
    if (!lens) continue;

    const subfieldName = topic.subfieldName?.trim() || OTHER_SUBFIELD;
    const copy = COPY[language][lens.kind];
    const key = JSON.stringify([subfieldName, lens.kind]);
    const group = groups.get(key) ?? [];
    group.push({
      strength: lens.strength,
      direction: {
        topicId: topic.topicId,
        topicName: topic.topicName,
        subfieldName,
        kind: lens.kind,
        signals: lens.basis.map((signal) => ({ signal, changePct: topic.signals[signal] })),
        researchQuestion: copy.question(topic.topicName),
        scope: copy.scope,
        evidenceToSeek: copy.evidence,
        searchQuery: `${topic.topicName} ${SEARCH_TERMS[lens.kind]}`,
      },
    });
    groups.set(key, group);
  }

  return [...groups.values()].flatMap((group) => group
    .sort((a, b) => b.strength - a.strength || a.direction.topicId.localeCompare(b.direction.topicId))
    .slice(0, MAX_DIRECTIONS_PER_LENS_AND_SUBFIELD)
    .map(({ direction }) => direction))
    .sort((a, b) => a.subfieldName.localeCompare(b.subfieldName, "en") || a.kind.localeCompare(b.kind, "en") || a.topicName.localeCompare(b.topicName, "en"));
}

export interface ForecastResearchTemplate {
  kind: TrendForecastResearchKind;
  researchQuestion: string;
  scope: string;
  evidenceToSeek: string;
  searchQuery: string;
}

/** One rule-based question per lens for a topic that has no signal-derived direction; same wording as the directions. */
export function forecastResearchTemplates(topicName: string, language: TrendForecastLanguage): ForecastResearchTemplate[] {
  return (Object.keys(SEARCH_TERMS) as TrendForecastResearchKind[]).map((kind) => {
    const copy = COPY[language][kind];
    return { kind, researchQuestion: copy.question(topicName), scope: copy.scope, evidenceToSeek: copy.evidence, searchQuery: `${topicName} ${SEARCH_TERMS[kind]}` };
  });
}
