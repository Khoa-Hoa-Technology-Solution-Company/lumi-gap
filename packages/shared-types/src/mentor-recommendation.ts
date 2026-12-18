import type { ISODateString } from "./common.js";
import type { ResearchSupportType } from "./academic-profile.js";

export type ResearchSupportNeedCategory =
  | "DOMAIN_EXPERTISE"
  | "RESEARCH_METHOD"
  | "TECHNICAL_EXPERTISE"
  | "RESEARCH_STAGE"
  | "ACADEMIC_WRITING"
  | "EVALUATION"
  | "OTHER";

export type ResearchSupportNeedPriority = "ESSENTIAL" | "IMPORTANT" | "OPTIONAL";

export type ResearchSupportNeedSource =
  | "GROUP_DECLARED"
  | "AI_SUGGESTED"
  | "CONTEXT_SUGGESTED"
  | "RESEARCH_PLAN"
  | "LECTURER_CONFIRMED";

export type ResearchSupportNeedStatus = "SUGGESTED" | "CONFIRMED" | "DISMISSED";

export type StudentResearchChallengeId =
  | "START_RESEARCH"
  | "RESEARCH_QUESTIONS"
  | "LITERATURE_EVALUATION"
  | "RESEARCH_GAP"
  | "METHODOLOGY_CHOICE"
  | "TECHNICAL_IMPLEMENTATION"
  | "RESULT_EVALUATION"
  | "MANUSCRIPT_FEEDBACK"
  | "UNSURE_SUPPORT"
  | "DATA_COLLECTION"
  | "DATA_ANALYSIS"
  | "RESEARCH_INTEGRITY";

export const RESEARCH_CHALLENGE_STAGES = [
  { id: "DIRECTION", labelVi: "Định hướng nghiên cứu", labelEn: "Research direction" },
  { id: "LITERATURE", labelVi: "Tổng quan tài liệu", labelEn: "Literature review" },
  { id: "METHODOLOGY", labelVi: "Phương pháp nghiên cứu", labelEn: "Methodology" },
  { id: "DATA", labelVi: "Thu thập và phân tích dữ liệu", labelEn: "Data collection and analysis" },
  { id: "IMPLEMENTATION", labelVi: "Triển khai kỹ thuật", labelEn: "Technical implementation" },
  { id: "EVALUATION", labelVi: "Đánh giá kết quả", labelEn: "Evaluation" },
  { id: "WRITING", labelVi: "Viết học thuật", labelEn: "Academic writing" },
  { id: "INTEGRITY", labelVi: "Liêm chính nghiên cứu", labelEn: "Research integrity" },
] as const;

export interface StudentResearchChallengeOption {
  id: StudentResearchChallengeId;
  stage: typeof RESEARCH_CHALLENGE_STAGES[number]["id"];
  labelVi: string;
  labelEn: string;
  descriptionVi: string;
  descriptionEn: string;
  category: ResearchSupportNeedCategory;
  defaultSupportType: ResearchSupportType;
  relatedTerms: readonly string[];
}

export const STUDENT_RESEARCH_CHALLENGES: readonly StudentResearchChallengeOption[] = [
  {
    id: "START_RESEARCH",
    stage: "DIRECTION",
    labelVi: "Chưa biết bắt đầu nghiên cứu từ đâu",
    labelEn: "Not sure where to start the research",
    descriptionVi: "Chọn một câu hỏi vừa sức và lập lộ trình 2–3 mốc, mỗi mốc có một sản phẩm để xin góp ý.",
    descriptionEn: "Choose a feasible question and plan 2–3 milestones, each with a deliverable for feedback.",
    category: "RESEARCH_STAGE",
    defaultSupportType: "RESEARCH_DIRECTION",
    relatedTerms: ["Research Direction", "Topic Scoping", "Research Planning"],
  },
  {
    id: "RESEARCH_QUESTIONS",
    stage: "DIRECTION",
    labelVi: "Chưa xác định được câu hỏi nghiên cứu",
    labelEn: "Need help formulating research questions",
    descriptionVi: "Viết lại ý tưởng thành câu hỏi có đối tượng, phạm vi và cách kiểm tra; đầu ra là bản nháp câu hỏi để thảo luận.",
    descriptionEn: "Draft a question with a subject, scope and a way to check it, ready for discussion.",
    category: "RESEARCH_STAGE",
    defaultSupportType: "RESEARCH_DIRECTION",
    relatedTerms: ["Research Question Formulation", "Research Problem", "Study Scoping"],
  },
  {
    id: "LITERATURE_EVALUATION",
    stage: "LITERATURE",
    labelVi: "Chưa biết tìm và đánh giá tài liệu",
    labelEn: "Need help finding and evaluating literature",
    descriptionVi: "Lập câu tìm kiếm, tiêu chí chọn bài và bảng tổng hợp những gì mỗi công trình đã làm được.",
    descriptionEn: "Draft search queries, screening criteria and a table summarizing what each study established.",
    category: "RESEARCH_METHOD",
    defaultSupportType: "LITERATURE_REVIEW",
    relatedTerms: ["Literature Review", "Systematic Review", "Evidence Synthesis"],
  },
  {
    id: "RESEARCH_GAP",
    stage: "LITERATURE",
    labelVi: "Chưa biết xác định khoảng trống nghiên cứu",
    labelEn: "Need help identifying a valid research gap",
    descriptionVi: "So sánh các công trình đã đọc và viết lý do câu hỏi vẫn còn bỏ ngỏ, kèm nguồn để kiểm tra.",
    descriptionEn: "Compare reviewed studies and explain why a question remains open, with sources that can be checked.",
    category: "RESEARCH_METHOD",
    defaultSupportType: "RESEARCH_GAP_VALIDATION",
    relatedTerms: ["Research Gap", "Research Gap Validation", "Literature Review"],
  },
  {
    id: "METHODOLOGY_CHOICE",
    stage: "METHODOLOGY",
    labelVi: "Chưa biết chọn phương pháp nghiên cứu",
    labelEn: "Unsure which research methodology fits best",
    descriptionVi: "So sánh các cách thu thập và kiểm tra bằng chứng; đầu ra là quy trình dự kiến và lý do chọn, chưa chốt phương pháp.",
    descriptionEn: "Compare ways to collect and check evidence; draft a procedure and justification without committing to a method.",
    category: "RESEARCH_METHOD",
    defaultSupportType: "RESEARCH_METHODOLOGY",
    relatedTerms: ["Research Methodology", "Research Methods", "Study Design"],
  },
  {
    id: "TECHNICAL_IMPLEMENTATION",
    stage: "IMPLEMENTATION",
    labelVi: "Cần hỗ trợ triển khai kỹ thuật",
    labelEn: "Need technical or system implementation guidance",
    descriptionVi: "Phác thảo luồng đầu vào, đầu ra và phần kỹ thuật cần thử trước; đầu ra là sơ đồ cùng một nguyên mẫu nhỏ.",
    descriptionEn: "Outline inputs, outputs and technical parts to try first; prepare a diagram and a small prototype.",
    category: "TECHNICAL_EXPERTISE",
    defaultSupportType: "SOFTWARE_TECHNICAL_GUIDANCE",
    relatedTerms: ["Software Engineering", "System Architecture", "Technical Implementation"],
  },
  {
    id: "RESULT_EVALUATION",
    stage: "EVALUATION",
    labelVi: "Cần hỗ trợ đánh giá kết quả",
    labelEn: "Need guidance on experimental evaluation and analysis",
    descriptionVi: "Lập bảng đối chứng (cách làm để so sánh), chỉ số đo và cách kiểm tra sai lệch; chưa mặc định thiết kế thí nghiệm hay phép thống kê.",
    descriptionEn: "Draft comparison baselines, measurements and bias checks without assuming an experimental design or statistical test.",
    category: "EVALUATION",
    defaultSupportType: "EXPERIMENT_DESIGN",
    relatedTerms: ["Experimental Design", "Evaluation Metrics", "Data Analysis", "Statistical Analysis"],
  },
  {
    id: "MANUSCRIPT_FEEDBACK",
    stage: "WRITING",
    labelVi: "Cần góp ý bản thảo",
    labelEn: "Need feedback on manuscript or academic writing",
    descriptionVi: "Lập dàn ý nối câu hỏi, cách làm và phần kết quả hiện có; đánh dấu nhận định cần dẫn nguồn hoặc cần thêm bằng chứng.",
    descriptionEn: "Outline the question, method and any existing results; flag claims needing sources or further evidence.",
    category: "ACADEMIC_WRITING",
    defaultSupportType: "ACADEMIC_WRITING",
    relatedTerms: ["Academic Writing", "Manuscript Review", "Scientific Writing"],
  },
  {
    id: "UNSURE_SUPPORT", stage: "DIRECTION",
    labelVi: "Nhóm chưa biết mình cần hỗ trợ gì", labelEn: "We are not sure what support we need",
    descriptionVi: "Rà soát vấn đề, thông tin đang có và sản phẩm tiếp theo để chọn một việc cần cố vấn góp ý.",
    descriptionEn: "Review the problem, available information and next deliverable to choose one task for mentor feedback.",
    category: "RESEARCH_STAGE", defaultSupportType: "RESEARCH_DIRECTION", relatedTerms: ["Research Planning", "Topic Scoping"],
  },
  {
    id: "DATA_COLLECTION", stage: "DATA",
    labelVi: "Chưa biết cần thu thập dữ liệu gì", labelEn: "Unsure which data to collect",
    descriptionVi: "Lập danh sách thông tin cần trả lời câu hỏi nghiên cứu, nguồn có thể tiếp cận và điều kiện được phép sử dụng.",
    descriptionEn: "List the information needed for the research question, accessible sources and permission requirements.",
    category: "RESEARCH_METHOD", defaultSupportType: "DATA_ANALYSIS", relatedTerms: ["Data Collection", "Data Quality", "Research Data Management"],
  },
  {
    id: "DATA_ANALYSIS", stage: "DATA",
    labelVi: "Chưa biết phân tích và giải thích dữ liệu", labelEn: "Need help analyzing and interpreting data",
    descriptionVi: "Chọn cách kiểm tra dữ liệu thiếu, kế hoạch phân tích và cách diễn giải kết quả kèm giới hạn; chưa mặc định phải dùng thống kê.",
    descriptionEn: "Plan missing-data checks, an appropriate analysis and interpretation with limitations; do not assume statistics is required.",
    category: "RESEARCH_METHOD", defaultSupportType: "DATA_ANALYSIS", relatedTerms: ["Data Analysis", "Data Quality", "Research Methods"],
  },
  {
    id: "RESEARCH_INTEGRITY", stage: "INTEGRITY",
    labelVi: "Cần làm rõ trích dẫn, quyền dữ liệu hoặc sử dụng AI", labelEn: "Need guidance on citation, data rights or AI use",
    descriptionVi: "Lập danh mục nguồn, kiểm tra quyền sử dụng dữ liệu và ghi rõ phần có dùng AI; hỏi yêu cầu đồng thuận nếu nghiên cứu có người tham gia.",
    descriptionEn: "Record sources, check data permissions and document AI use; ask about consent requirements if participants are involved.",
    category: "OTHER", defaultSupportType: "RESEARCH_METHODOLOGY", relatedTerms: ["Research Integrity", "Research Ethics", "Data Governance", "Citation Practices"],
  },
] as const;

export interface ResearchSupportNeed {
  id: string;
  title: string;
  description: string;
  category: ResearchSupportNeedCategory;
  priority: ResearchSupportNeedPriority;
  taxonomyNodeIds: string[];
  keywordIds?: string[];
  supportType?: ResearchSupportType;
  relatedTerms: string[];
  rationale: string;
  plainExplanation?: string;
  /** Material uncertainty to clarify; never an assertion of a chosen method or result. */
  uncertainty?: string;
  source: ResearchSupportNeedSource;
  status: ResearchSupportNeedStatus;
  sharedWithMentors?: boolean;
  scopeRevision?: string;
  analysisContextKey?: string;
  updatedAt?: ISODateString;
}

export interface ResearchNeedsAnalysisResult {
  projectId: string;
  projectVersion?: number;
  analysisVersion: string;
  mode: "AI_ASSISTED" | "DETERMINISTIC_FALLBACK";
  aiPolicyAllowed: boolean;
  fallbackReason?: string;
  analyzedAt: ISODateString;
  selectedChallenges: StudentResearchChallengeId[];
  needs: ResearchSupportNeed[];
  contextSummary: {
    hasTitle: boolean;
    hasDescription: boolean;
    hasClassification: boolean;
    hasKeywords: boolean;
    hasResearchPlan: boolean;
    hasMethodology: boolean;
    hasDeclaredMentoringNeeds: boolean;
    stage: string;
    completeness: "SUFFICIENT" | "MINIMAL" | "SPARSE";
  };
  missingContextHints: string[];
}

export type MentorEvidenceSourceKind =
  | "PROFILE_DECLARATION"
  | "APPLICATION_DECLARATION"
  | "PUBLICATION_TITLE"
  | "PUBLICATION_ABSTRACT"
  | "PUBLICATION_TOPIC"
  | "PUBLICATION_FULLTEXT_EXCERPT"
  | "MENTORING_PREFERENCE"
  | "PLATFORM_RECORDED_ACTIVITY"
  | "LECTURER_CONFIRMED_SCOPE";

export type PublicationEvidenceScope = "TITLE" | "METADATA" | "ABSTRACT" | "FULLTEXT_EXCERPT";

/** Ordinal, evidence-based class used by the Project Support Find list. */
export type MentorAcademicRelevanceClass =
  | "DIRECTLY_RELATED"
  | "CLOSELY_RELATED"
  | "SAME_FIELD"
  | "INSUFFICIENT_EVIDENCE";

export type MentorAcademicEvidenceSource = "PROFILE_DECLARATION" | "LINKED_PUBLICATION";

export type MentorAcademicMatchReasonCode =
  | "DIRECT_PROFILE_TOPIC"
  | "DIRECT_LINKED_PUBLICATION_TOPIC"
  | "SHARED_SUBFIELD"
  | "PROJECT_TOPIC_IN_DECLARED_SUBFIELD"
  | "PRIMARY_FIELD_MATCH"
  | "RELATED_FIELD_MATCH"
  | "NO_SUPPORTED_RELATIONSHIP";

export interface MentorAcademicRelevance {
  relevanceClass: MentorAcademicRelevanceClass;
  reasonCodes: MentorAcademicMatchReasonCode[];
  matchedTopics: Array<{
    id: string;
    name: string;
    sources: MentorAcademicEvidenceSource[];
  }>;
  matchedSubfields: Array<{ id: string; name: string }>;
  matchedFields: Array<{
    id: string;
    name: string;
    matchType: "PRIMARY_FIELD_MATCH" | "RELATED_FIELD_MATCH";
  }>;
  /** True only when all current hard eligibility checks pass at list-read time. */
  eligibleForSuggestion: boolean;
}

export type PublicationAttributionStatus =
  | "LINKED_IDENTITY"
  | "SELF_DECLARED"
  | "UNCERTAIN_ATTRIBUTION";

export interface PublicationExpertiseEvidence {
  id: string;
  paperId?: string;
  lecturerId: string;
  title: string;
  year?: number;
  authors?: string[];
  venue?: string;
  doi?: string;
  href?: string;
  source: string;
  relatedNeedIds: string[];
  evidenceScope: PublicationEvidenceScope;
  matchedTopicIds: string[];
  matchedTerms: string[];
  evidenceExcerpt?: string;
  explanation?: string;
  attributionStatus: PublicationAttributionStatus;
  needMatches?: Array<{ needId: string; scope: PublicationEvidenceScope; matchedTerms: string[]; excerpt?: string }>;
}

export type MentorNeedRelationship =
  | "RELATED_EVIDENCE"
  | "DECLARED_SUPPORT"
  | "LECTURER_CONFIRMED"
  | "NEEDS_DISCUSSION"
  | "INSUFFICIENT_INFORMATION";

export interface MentorNeedCoverageItem {
  needId: string;
  needTitle: string;
  category: ResearchSupportNeedCategory;
  priority: ResearchSupportNeedPriority;
  relationship: MentorNeedRelationship;
  evidenceIds: string[];
  explanation: string;
  evidenceLabel: string;
  status?: ResearchSupportNeedStatus;
  source?: ResearchSupportNeedSource;
  alreadyCovered?: boolean;
}

export type LecturerAvailabilityState =
  | "ACCEPTING"
  | "CAPACITY_REACHED"
  | "NOT_ACCEPTING"
  | "PENDING_REQUEST"
  | "ACTIVE_MENTOR"
  | "COOLDOWN"
  | "UNVERIFIED";

export interface LecturerEligibilitySummary {
  canInvite: boolean;
  currentAvailability: LecturerAvailabilityState;
  remainingSlots: number | null;
  maxActiveProjects: number | null;
  activeProjectCount: number;
  reasonCode?: string;
}

export interface MentorEvidenceItem {
  id: string;
  source: MentorEvidenceSourceKind;
  label: string;
  detail: string;
  relatedNeedIds: string[];
  scope?: PublicationEvidenceScope;
  attribution?: PublicationAttributionStatus;
  href?: string;
  year?: number;
  venue?: string;
  authors?: string[];
  excerpt?: string;
  needMatches?: PublicationExpertiseEvidence["needMatches"];
  /** Original lecturer values, never synthesized project requirements. */
  matches?: Array<{
    sourceValue: string;
    sourceField: string;
    requirement: string;
    reason: "EXACT_TERM" | "TERM_OVERLAP" | "TAXONOMY_ID";
    specificity: "SPECIFIC" | "BROAD_DOMAIN";
  }>;
}

export interface MentorUncertaintyItem {
  code:
    | "PROJECT_METHODOLOGY_UNSPECIFIED"
    | "PROJECT_NEEDS_UNCONFIRMED"
    | "LECTURER_SUPPORT_UNDECLARED"
    | "NO_SHARED_TOPICS"
    | "NO_LINKED_PUBLICATIONS"
    | "UNCERTAIN_AUTHORSHIP"
    | "BROAD_TAXONOMY_ONLY"
    | "SPARSE_LECTURER_PROFILE"
    | "CAPACITY_REACHED"
    | "PROFILE_PRIVATE";
  message: string;
}

export interface MentorCollaborationApproach {
  text: string;
  needIds: string[];
  evidenceIds: string[];
}

export interface MentorProposedSupportRequest {
  needId: string;
  requestedSupport: string;
  evidenceIds: string[];
  requiresConfirmation: true;
}

export interface MentorPreparationItem {
  artifact: string;
  purpose: string;
  relatedNeedIds: string[];
}

export interface MentorCriticalDiscussionQuestion {
  question: string;
  reason: string;
  relatedNeedIds: string[];
  relatedUncertaintyCodes: string[];
}

export interface MentorInvitationBriefSuggestion {
  text: string;
  requiresUserReview: true;
}

export interface ValidatedMentorAiExplanation {
  /** Inline interpretation only; never a candidate ranking or invitation recommendation. */
  kind?: "NEED_EVIDENCE_ASSESSMENT";
  summary: string;
  needNotes: Array<{
    needId: string;
    note: string;
    evidenceIds: string[];
    uncertainty?: string;
    supportRequest?: string;
  }>;
  evidenceNotes?: Array<{ evidenceId: string; note: string; uncertainty?: string }>;
  discussionQuestions: string[];
  uncertainties: string[];
  /** Structured decision-preparation workspace sections (v2+). */
  collaborationApproach?: MentorCollaborationApproach;
  proposedSupportRequests?: MentorProposedSupportRequest[];
  preparationItems?: MentorPreparationItem[];
  criticalQuestions?: MentorCriticalDiscussionQuestion[];
  invitationBrief?: MentorInvitationBriefSuggestion;
  /** Hash binding this preparation output to actor/project/lecturer/needs/evidence context. */
  contextHash?: string;
  validated: true;
  source: "AI_VALIDATED" | "DETERMINISTIC_TEMPLATE";
  fallbackReason?: string;
  model?: string;
  promptVersion: string;
  generatedAt: ISODateString;
  provisionalScope?: string;
  researchProfile?: Array<{ text: string; evidenceIds: string[]; uncertainty?: string }>;
  invitationDraft?: { text: string; requiresUserReview: true };
}

export interface SavedMentorAssessment {
  status: "CURRENT" | "STALE" | "NONE" | "PROCESSING";
  cost: number;
  contextHash: string;
  analysis?: ValidatedMentorAiExplanation;
  transactionId?: string;
  generatedAt?: ISODateString;
  charged?: boolean;
}

/** Existing team-authorized research context, bounded before sending to the AI service. */
export interface MentorAssessmentProjectContext {
  mentor?: { name: string; position?: string; institution?: string; supportTypes: string[]; conditions: string[] };
  title: string;
  stage: string;
  researchContext: string;
  problem?: string;
  objectives?: string[];
  methodology?: string;
  researchQuestions?: string[];
  scope?: string;
  researchGaps?: Array<{ id: string; title: string; description: string; assessmentStatus: string; validationStatus: string; version: number }>;
  literature?: Array<{ paperId: string; title: string; year?: number; scope: "TITLE" }>;
  needs: Array<Pick<ResearchSupportNeed, "id" | "description" | "status" | "source" | "relatedTerms" | "uncertainty">>;
}

export interface MentorRecommendationSummary {
  projectId: string;
  lecturerId: string;
  recommendationVersion: string;
  rankingConfigVersion: string;
  retrievalMode: "HYBRID_SEMANTIC" | "HYBRID_TAXONOMY_LEXICAL";
  tier: "RECOMMENDED" | "EXPLORE" | "INSUFFICIENT_INFO";
  abstained: boolean;
  abstentionReason?: string;
  eligibility: LecturerEligibilitySummary;
  primaryHeadline: string;
  academicEvidenceHighlight?: string;
  declaredSupportHighlight?: string;
  remainingDiscussionHighlight?: string;
  complementaryNote?: string;
  needs: MentorNeedCoverageItem[];
  summary: string;
  suggestedDiscussionTopics: string[];
  uncertainties: MentorUncertaintyItem[];
  evidenceCoverage: {
    availableSignals: string[];
    missingSignals: string[];
    completenessLevel: "RICH" | "PARTIAL" | "SPARSE";
  };
  generatedAt: ISODateString;
}

/** Allowlisted research need approved for an external mentorship profile. */
export interface SharedResearchNeed {
  id: string;
  scopeId: string;
  title: string;
  description: string;
  supportType?: ResearchSupportType;
}

export type NeedScopeConfirmationResponse = "CAN_SUPPORT" | "NEEDS_DISCUSSION" | "OUTSIDE_SCOPE";

export interface NeedScopeConfirmation {
  needId: string;
  needTitle: string;
  response: NeedScopeConfirmationResponse;
  note?: string;
}


/** Preserve human decisions and exact IDs; do not fuzzy-merge different support requirements. */
export function mergeResearchNeedSuggestions(existing: ResearchSupportNeed[], suggestions: ResearchSupportNeed[]): ResearchSupportNeed[] {
  const result = [...existing];
  const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const equivalent = (a: ResearchSupportNeed, b: ResearchSupportNeed) => a.id === b.id ||
    (a.category === b.category && a.supportType === b.supportType && (
      normalize(a.title) === normalize(b.title) ||
      (a.relatedTerms.length > 0 && b.relatedTerms.length > 0 &&
        [...new Set(a.relatedTerms.map(normalize))].sort().join("|") === [...new Set(b.relatedTerms.map(normalize))].sort().join("|"))));
  for (const suggestion of suggestions) {
    const index = result.findIndex(need => equivalent(need, suggestion));
    if (index < 0) {
      if (result.length < 16) result.push(suggestion);
      continue;
    }
    const previous = result[index]!;
    if (previous.status === "SUGGESTED" && previous.analysisContextKey && suggestion.analysisContextKey
      && previous.analysisContextKey !== suggestion.analysisContextKey) {
      result[index] = { ...suggestion, id: previous.id };
    }
  }
  return result;
}
