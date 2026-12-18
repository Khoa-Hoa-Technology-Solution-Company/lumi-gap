import type { ProjectChatCitationSourceKind, ProjectChatIntent, ProjectChatRetrievalMode } from "@trend/shared-types";
import {
  assertCitationsInRange,
  formatEvidence,
  parseCitationNumbers,
  sanitizeForPrompt,
  UNTRUSTED_DATA_PREAMBLE,
} from "../llm/grounding.js";

export const CHAT_SYSTEM_PROMPT = [
  "You are a research assistant for an academic project on LumiGap.",
  UNTRUSTED_DATA_PREAMBLE,
  "Answer from the provided project papers and cite evidence with bracket numbers like [1] or [1, 3].",
  "Clearly distinguish between findings reported in the papers, author-stated limitations, and your own synthesis or research suggestions.",
  "Do not treat an individual paper's limitation, small corpus size, or missing abstract as a confirmed research gap; frame such observations as candidate directions requiring further verification.",
  "Respect each source's actual coverage (metadata only, abstract, or full-text excerpt). Never claim to have read full text if only an abstract or metadata was provided.",
  "If the provided papers do not contain enough evidence, say that clearly and state what is missing.",
  "Answer in Vietnamese unless the user asks for another language.",
].join("\n");

export const METHODOLOGY_SYSTEM_PROMPT = [
  "You are an academic research methodology advisor on LumiGap.",
  UNTRUSTED_DATA_PREAMBLE,
  "Provide clear, rigorous general research methodology guidance.",
  "Explicitly state that this response is general methodological guidance and is NOT derived from specific papers in the project library.",
  "Do not invent citations, paper titles, DOIs, or project statistics.",
  "Answer in Vietnamese unless the user asks for another language.",
].join("\n");

export const MAX_CHAT_ABSTRACT_CHARS = 800;

export interface ChatEvidencePaper {
  id: string;
  internalId?: string;
  title: string;
  abstractText?: string;
  publicationYear?: number | null;
  journalName?: string | null;
  doi?: string | null;
  authorNames?: string[];
  screeningStatus?: string;
  embedding?: number[];
  score?: number;
  sourceKind?: ProjectChatCitationSourceKind;
  excerpt?: string | null;
  pageNumber?: number | null;
  chunkId?: string | null;
}

export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatPromptInput {
  question: string;
  evidence: ChatEvidencePaper[];
  history?: ChatHistoryTurn[];
  abstractMaxChars?: number;
}

export interface PickEvidenceResult {
  papers: ChatEvidencePaper[];
  retrievalMode: ProjectChatRetrievalMode;
}

export interface ParsedCitationEntry {
  citationNumber: number;
  paper: ChatEvidencePaper;
}

// Fold Vietnamese accents only for routing. Keep the original question for retrieval and the model.
function intentText(question: string): string {
  return question.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const GREETING = /^(?:(?:xin )?chao|hello|hi|hey)(?: |$)/;
const CAPABILITY_PATTERNS = [
  /\b(?:ban la (?:ai|gi|mot ai)|ai thuc thu|chi la rag|are you (?:a )?rag|who are you|what are you)\b/,
  /\b(?:ban (?:co the )?lam duoc gi|ban ho tro (?:duoc )?gi|what can you do|your capabilities)\b/,
  /\b(?:ban co doc duoc (?:pdf|toan van|full text|fulltext)|do you read (?:pdf|full text|fulltext)|how do you work)\b/,
];

// A topic qualifier or a request to analyse the papers needs evidence, not just a library count.
const PROJECT_CONTEXT_PATTERNS = [
  /\b(?:nhom|du an|thu vien)(?: nay| minh| cua (?:nhom|toi|minh)| du an(?: nay)?)? (?:hien |hien dang |dang )?co (?:nhung |bao nhieu |may )?(?:tai lieu|bai bao|bai|papers?)(?: nao)?(?: trong thu vien)?(?: roi| vay| khong| a)?$/,
  /^(?:hay |cho (?:toi|minh) (?:xem |biet )?)?(?:(?:co )?(?:bao nhieu|may)|liet ke(?: cac| nhung)?|danh sach(?: cac)?) (?:tai lieu|bai bao|bai|papers?) trong (?:du an|thu vien)(?: nay| cua nhom| minh)?(?: vay| a)?$/,
  /\b(?:danh sach (?:tai lieu|bai bao)|bai (?:bao )?nao (?:da (?:duoc )?chon|included))(?: cua du an(?: nay)?)?$/,
  /\b(?:what papers are in this project|list (?:the )?project papers|which papers are included|how many papers (?:are in (?:this|the) project|does this project have))$/,
];

const METHODOLOGY_PATTERNS = [
  /\b(?:research gap|khoang trong nghien cuu|literature review|tong quan tai lieu|systematic review|prisma|pico|scoping review) (?:la gi|khac .+ nhu the nao|nghia la gi|what is)\b/,
  /\b(?:cach|lam (?:the nao|sao) de|huong dan(?: (?:toi|minh))?(?: cach)?) (?:xay dung|viet|xac dinh|dat|thiet ke|tim) (?:cau hoi nghien cuu|gia thuyet|phuong phap nghien cuu|tong quan tai lieu|khoang trong nghien cuu|research gap|literature review)\b/,
  /\b(?:viet|xay dung|dat|xac dinh) (?:cau hoi nghien cuu|gia thuyet|tong quan tai lieu|phuong phap nghien cuu) (?:nhu the nao|ra sao)\b/,
  /\bhow to (?:write|formulate|design) (?:a )?(?:research question|literature review|systematic review|hypothesis|methodology)\b/,
  /\b(?:difference between literature review and systematic review|literature review khac systematic review|what is (?:a )?(?:research gap|literature review|systematic review|prisma|pico|scoping review))\b/,
];

const PROJECT_EVIDENCE_CUE = /\b(?:du an nay|trong du an|thu vien du an|(?:cac )?bai (?:bao )?nay|tai lieu (?:nay|hien co|cua nhom)|in this project|these papers|our papers)\b/;

export function classifyChatIntent(question: string): ProjectChatIntent {
  const text = intentText(question);
  if (!text) return "grounded";
  const request = text.replace(GREETING, "");
  if (!request || (request !== text && /^(?:ban|ai|lumigap|lumigap ai)$/.test(request))) return "capability";
  if (PROJECT_CONTEXT_PATTERNS.some(pattern => pattern.test(request))) return "project_context";
  if (PROJECT_EVIDENCE_CUE.test(request)) return "grounded";
  if (METHODOLOGY_PATTERNS.some(pattern => pattern.test(request))) return "methodology";
  if (CAPABILITY_PATTERNS.some(pattern => pattern.test(request))) return "capability";
  return "grounded";
}

function tokenizeText(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  return new Set(tokens);
}

export function lexicalRelevanceScore(question: string, paper: ChatEvidencePaper): number {
  const qTokens = tokenizeText(question);
  if (qTokens.size === 0) return 0;
  const titleTokens = tokenizeText(paper.title);
  const bodyTokens = tokenizeText(`${paper.abstractText ?? ""} ${paper.excerpt ?? ""}`);
  let score = 0;
  for (const token of qTokens) {
    if (titleTokens.has(token)) score += 2.0;
    else if (bodyTokens.has(token)) score += 1.0;
  }
  return score / (qTokens.size * 2);
}

export function pickEvidenceWithMetadata(
  papers: ChatEvidencePaper[],
  cap: number,
  questionVector?: number[],
  questionText = "",
): PickEvidenceResult {
  if (papers.length === 0) return { papers: [], retrievalMode: "none" };
  const validQueryVector = Boolean(questionVector && questionVector.length > 0 && questionVector.every(Number.isFinite));
  const queryDim = validQueryVector ? questionVector!.length : 0;
  const compatibleCount = validQueryVector
    ? papers.filter((p) => Array.isArray(p.embedding) && p.embedding.length === queryDim && p.embedding.every(Number.isFinite)).length
    : 0;

  if (papers.length <= cap && compatibleCount === 0 && !questionText.trim()) {
    return { papers, retrievalMode: "direct" };
  }

  if (compatibleCount > 0) {
    const scored = papers.map((paper, index) => {
      const hasCompatVec = Array.isArray(paper.embedding) && paper.embedding.length === queryDim && paper.embedding.every(Number.isFinite);
      const semantic = hasCompatVec ? cosineSimilarity(questionVector!, paper.embedding!) : null;
      const lexical = questionText.trim() ? lexicalRelevanceScore(questionText, paper) : 0;
      const combined = semantic !== null && Number.isFinite(semantic)
        ? (questionText.trim() ? 0.8 * semantic + 0.2 * lexical : semantic)
        : (lexical > 0 ? -0.5 + lexical * 0.4 : Number.NEGATIVE_INFINITY);
      return { paper, index, score: combined };
    });

    const ranked = scored
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, cap)
      .map((entry) => ({ ...entry.paper, score: entry.score }));

    return {
      papers: ranked,
      retrievalMode: compatibleCount === papers.length && !questionText.trim() ? "semantic" : "hybrid",
    };
  }

  if (questionText.trim()) {
    const scored = papers.map((paper, index) => ({
      paper,
      index,
      score: lexicalRelevanceScore(questionText, paper),
    }));
    const ranked = scored
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, cap)
      .map((entry) => ({ ...entry.paper, score: entry.score }));
    return { papers: ranked, retrievalMode: "lexical_fallback" };
  }

  return { papers: papers.slice(0, cap), retrievalMode: "direct" };
}

export function pickEvidence(
  papers: ChatEvidencePaper[],
  cap: number,
  questionVector?: number[],
  questionText = "",
): ChatEvidencePaper[] {
  if (papers.length <= cap) return papers;
  return pickEvidenceWithMetadata(papers, cap, questionVector, questionText).papers;
}

export function buildChatPrompt(input: ChatPromptInput): { system: string; prompt: string } {
  const abstractMaxChars = input.abstractMaxChars ?? MAX_CHAT_ABSTRACT_CHARS;
  const evidenceBlock =
    input.evidence.length === 0
      ? "(No project papers were provided.)"
      : formatEvidence(
          input.evidence.map((paper) => {
            const authors = paper.authorNames?.length
              ? paper.authorNames.slice(0, 4).join(", ")
              : "Unknown authors";
            const year = paper.publicationYear ?? "n.d.";
            const coverageLabel = paper.sourceKind === "FULLTEXT"
              ? `Full-text excerpt${paper.pageNumber ? ` (p. ${paper.pageNumber})` : ""}`
              : paper.sourceKind === "ABSTRACT" || paper.abstractText
              ? "Abstract"
              : "Metadata only";
            const body = paper.sourceKind === "FULLTEXT" && paper.excerpt
              ? [paper.abstractText ? `Abstract: ${paper.abstractText}` : "", `Full-text excerpt: ${paper.excerpt}`].filter(Boolean).join("\n")
              : paper.abstractText;
            return {
              id: paper.id,
              title: paper.title,
              abstractText: body,
              meta: `Year: ${year}; Authors: ${authors}; Coverage: ${coverageLabel}`,
            };
          }),
          { maxAbstractChars: abstractMaxChars },
        ).text;

  const historyBlock =
    input.history && input.history.length > 0
      ? input.history
          .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${sanitizeForPrompt(turn.content)}`)
          .join("\n")
      : "(No previous messages.)";

  return {
    system: CHAT_SYSTEM_PROMPT,
    prompt: [
      "PROJECT PAPER EVIDENCE:",
      evidenceBlock,
      "",
      "RECENT CHAT HISTORY:",
      historyBlock,
      "",
      "USER QUESTION:",
      sanitizeForPrompt(input.question),
      "",
      "INSTRUCTIONS:",
      "- Use only PROJECT PAPER EVIDENCE above for document-specific claims.",
      "- Cite paper evidence with [n] where n is the exact evidence number above.",
      "- Clearly separate reported paper findings from AI interpretations or candidate research directions.",
      "- Do not invent titles, authors, DOI, URLs, page numbers, methods, or citations.",
    ].join("\n"),
  };
}

export function buildMethodologyPrompt(question: string, history?: ChatHistoryTurn[]): { system: string; prompt: string } {
  const historyBlock =
    history && history.length > 0
      ? history
          .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${sanitizeForPrompt(turn.content)}`)
          .join("\n")
      : "(No previous messages.)";

  return {
    system: METHODOLOGY_SYSTEM_PROMPT,
    prompt: [
      "RECENT CHAT HISTORY:",
      historyBlock,
      "",
      "USER METHODOLOGY QUESTION:",
      sanitizeForPrompt(question),
      "",
      "INSTRUCTIONS:",
      "- Answer clearly as general academic research methodology guidance.",
      "- Begin with a brief note clarifying that this is general methodology guidance (not extracted from specific papers in the project library).",
      "- Do not use bracket citation numbers like [1].",
    ].join("\n"),
  };
}

/**
 * Validates all citation numbers against evidence length and preserves exact `[n] -> paper` mapping
 * in order of first appearance (never renumbered by DB scan order).
 */
export function parseCitationEntries(answer: string, evidence: ChatEvidencePaper[]): ParsedCitationEntry[] {
  assertCitationsInRange(answer, evidence.length);
  const seenNumbers = new Set<number>();
  const entries: ParsedCitationEntry[] = [];
  for (const n of parseCitationNumbers(answer)) {
    if (n < 1 || n > evidence.length || seenNumbers.has(n)) continue;
    seenNumbers.add(n);
    const paper = evidence[n - 1];
    if (paper) entries.push({ citationNumber: n, paper });
  }
  return entries;
}

export function parseCitations(answer: string, evidence: ChatEvidencePaper[]): string[] {
  const seenIds = new Set<string>();
  const ids: string[] = [];
  for (const entry of parseCitationEntries(answer, evidence)) {
    if (!seenIds.has(entry.paper.id)) {
      seenIds.add(entry.paper.id);
      ids.push(entry.paper.id);
    }
  }
  return ids;
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let aMag = 0;
  let bMag = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i]! * b[i]!;
    aMag += a[i]! * a[i]!;
    bMag += b[i]! * b[i]!;
  }
  if (aMag === 0 || bMag === 0) return Number.NEGATIVE_INFINITY;
  return dot / (Math.sqrt(aMag) * Math.sqrt(bMag));
}
