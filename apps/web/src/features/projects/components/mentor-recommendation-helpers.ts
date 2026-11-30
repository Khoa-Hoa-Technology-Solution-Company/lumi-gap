import type {
  AvailableMentor,
  LecturerMatchEvidence,
  MentorEvidenceItem,
  MentorEvidenceSourceKind,
  MentorNeedCoverageItem,
  MentorNeedRelationship,
  PublicationAttributionStatus,
  PublicationEvidenceScope,
  ResearchSupportNeedCategory,
  ResearchSupportNeedPriority,
  ResearchSupportNeedSource,
  ResearchSupportType,
} from "@trend/shared-types";

export const NEED_CATEGORY_LABELS: Record<ResearchSupportNeedCategory, { vi: string; en: string }> = {
  DOMAIN_EXPERTISE: { vi: "Chuyên môn lĩnh vực", en: "Domain expertise" },
  RESEARCH_METHOD: { vi: "Phương pháp nghiên cứu", en: "Research method" },
  TECHNICAL_EXPERTISE: { vi: "Kỹ thuật & hệ thống", en: "Technical expertise" },
  RESEARCH_STAGE: { vi: "Định hướng giai đoạn", en: "Research stage" },
  ACADEMIC_WRITING: { vi: "Viết học thuật", en: "Academic writing" },
  EVALUATION: { vi: "Thiết kế & đánh giá", en: "Evaluation" },
  OTHER: { vi: "Nhu cầu khác", en: "Other" },
};

export const NEED_PRIORITY_LABELS: Record<ResearchSupportNeedPriority, { vi: string; en: string }> = {
  ESSENTIAL: { vi: "Thiết yếu", en: "Essential" },
  IMPORTANT: { vi: "Quan trọng", en: "Important" },
  OPTIONAL: { vi: "Tùy chọn", en: "Optional" },
};

export const SUPPORT_TYPE_LABELS: Record<ResearchSupportType, { vi: string; en: string }> = {
  RESEARCH_DIRECTION: { vi: "Định hướng đề tài", en: "Research direction" },
  LITERATURE_REVIEW: { vi: "Tổng quan tài liệu", en: "Literature review" },
  RESEARCH_GAP_VALIDATION: { vi: "Thẩm định khoảng trống nghiên cứu", en: "Research gap validation" },
  RESEARCH_METHODOLOGY: { vi: "Phương pháp nghiên cứu", en: "Research methodology" },
  EXPERIMENT_DESIGN: { vi: "Thiết kế thực nghiệm", en: "Experiment design" },
  DATA_ANALYSIS: { vi: "Phân tích dữ liệu", en: "Data analysis" },
  ACADEMIC_WRITING: { vi: "Viết học thuật & bản thảo", en: "Academic writing" },
  SOFTWARE_TECHNICAL_GUIDANCE: { vi: "Kỹ thuật & triển khai hệ thống", en: "Technical & system guidance" },
};

export const NEED_RELATIONSHIP_ORDER: MentorNeedRelationship[] = [
  "LECTURER_CONFIRMED",
  "RELATED_EVIDENCE",
  "DECLARED_SUPPORT",
  "NEEDS_DISCUSSION",
  "INSUFFICIENT_INFORMATION",
];

export function formatSupportType(type: ResearchSupportType | string, isVi: boolean): string {
  const entry = SUPPORT_TYPE_LABELS[type as ResearchSupportType];
  if (entry) return isVi ? entry.vi : entry.en;
  return type
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, ch => ch.toUpperCase());
}

export function formatNeedOrigin(
  source: ResearchSupportNeedSource,
  status: "SUGGESTED" | "CONFIRMED" | "DISMISSED",
  isVi: boolean,
): { label: string; isConfirmed: boolean } {
  if (source === "LECTURER_CONFIRMED") {
    return {
      label: isVi ? "Giảng viên xác nhận" : "Confirmed by lecturer",
      isConfirmed: true,
    };
  }
  if (status === "CONFIRMED") {
    if (source === "RESEARCH_PLAN") {
      return {
        label: isVi ? "Từ kế hoạch nghiên cứu · Đã xác nhận" : "From research plan · Confirmed",
        isConfirmed: true,
      };
    }
    return {
      label: isVi ? "Nhóm đã xác nhận" : "Confirmed by team",
      isConfirmed: true,
    };
  }
  switch (source) {
    case "RESEARCH_PLAN":
      return { label: isVi ? "Từ kế hoạch nghiên cứu" : "From research plan", isConfirmed: false };
    case "CONTEXT_SUGGESTED":
      return { label: isVi ? "Gợi ý từ dữ liệu dự án (chưa xác nhận)" : "Project-context suggestion (unconfirmed)", isConfirmed: false };
    case "AI_SUGGESTED":
      return { label: isVi ? "Gợi ý từ AI (chưa xác nhận)" : "AI-suggested (unconfirmed)", isConfirmed: false };
    case "GROUP_DECLARED":
    default:
      return { label: isVi ? "Nhóm khai báo" : "Team-declared", isConfirmed: false };
  }
}

export function formatNeedRelationship(
  relationship: MentorNeedRelationship,
  isVi: boolean,
): {
  label: string;
  shortGroupLabel: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (relationship) {
    case "LECTURER_CONFIRMED":
      return {
        label: isVi ? "Giảng viên xác nhận hỗ trợ" : "Confirmed by lecturer",
        shortGroupLabel: isVi ? "Giảng viên đã xác nhận hỗ trợ" : "Confirmed by lecturer",
        badgeClass:
          "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
        dotClass: "bg-emerald-500",
      };
    case "RELATED_EVIDENCE":
      return {
        label: isVi ? "Có căn cứ học thuật liên quan" : "Related academic evidence",
        shortGroupLabel: isVi ? "Có căn cứ học thuật liên quan" : "Related academic evidence",
        badgeClass:
          "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300",
        dotClass: "bg-blue-500",
      };
    case "DECLARED_SUPPORT":
      return {
        label: isVi ? "Có phạm vi hỗ trợ khai báo" : "Declared support scope",
        shortGroupLabel: isVi ? "Có chuyên môn / phạm vi khai báo" : "Declared expertise or support",
        badgeClass:
          "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300",
        dotClass: "bg-indigo-500",
      };
    case "NEEDS_DISCUSSION":
      return {
        label: isVi ? "Cần trao đổi thêm" : "Needs discussion",
        shortGroupLabel: isVi ? "Cần trao đổi thêm" : "Needs further discussion",
        badgeClass:
          "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
        dotClass: "bg-amber-500",
      };
    case "INSUFFICIENT_INFORMATION":
    default:
      return {
        label: isVi ? "Chưa đủ thông tin" : "Insufficient information",
        shortGroupLabel: isVi ? "Chưa đủ thông tin đối chiếu" : "Insufficient information",
        badgeClass: "border-border bg-muted/60 text-muted-foreground",
        dotClass: "bg-muted-foreground/60",
      };
  }
}

export function formatPublicationScope(scope: PublicationEvidenceScope | undefined, isVi: boolean): string {
  switch (scope) {
    case "FULLTEXT_EXCERPT":
      return isVi ? "Đối chiếu từ trích đoạn toàn văn" : "Matched from full-text excerpt";
    case "ABSTRACT":
      return isVi ? "Đối chiếu từ tóm tắt" : "Matched from abstract";
    case "METADATA":
      return isVi ? "Đối chiếu từ siêu dữ liệu công bố" : "Matched from publication metadata";
    case "TITLE":
    default:
      return isVi ? "Đối chiếu từ tiêu đề" : "Matched from title only";
  }
}

export function formatPublicationAttribution(
  attribution: PublicationAttributionStatus | undefined,
  isVi: boolean,
): string {
  switch (attribution) {
    case "LINKED_IDENTITY":
      return isVi ? "Liên kết qua định danh học thuật" : "Linked via verified academic identity";
    case "UNCERTAIN_ATTRIBUTION":
      return isVi ? "Chưa xác thực quyền tác giả" : "Unverified authorship attribution";
    case "SELF_DECLARED":
    default:
      return isVi ? "Giảng viên tự khai báo" : "Self-declared on profile";
  }
}

export function formatPublicationProvider(source: string | undefined, isVi: boolean): string {
  if (!source) return isVi ? "Hồ sơ học thuật" : "Academic profile";
  const normalized = source.toUpperCase();
  if (normalized === "ORCID_CORPUS") return isVi ? "ORCID & kho học thuật" : "ORCID & academic corpus";
  if (normalized === "ORCID") return "ORCID";
  if (normalized === "OPENALEX") return "OpenAlex";
  if (normalized === "CROSSREF") return "Crossref";
  if (normalized === "SEMANTIC_SCHOLAR") return "Semantic Scholar";
  if (normalized === "ARXIV") return "arXiv";
  if (normalized === "MANUAL" || normalized === "PROFILE") return isVi ? "Hồ sơ công khai" : "Public profile";
  return source;
}

export function formatEvidenceSourceKind(source: MentorEvidenceSourceKind, isVi: boolean): string {
  switch (source) {
    case "PUBLICATION_FULLTEXT_EXCERPT":
      return isVi ? "Trích đoạn toàn văn công trình" : "Publication full-text excerpt";
    case "PUBLICATION_ABSTRACT":
      return isVi ? "Tóm tắt công trình" : "Publication abstract";
    case "PUBLICATION_TOPIC":
      return isVi ? "Chủ đề công trình" : "Publication topic";
    case "PUBLICATION_TITLE":
      return isVi ? "Tiêu đề công trình" : "Publication title";
    case "MENTORING_PREFERENCE":
      return isVi ? "Phạm vi hỗ trợ khai báo" : "Declared mentoring support";
    case "APPLICATION_DECLARATION":
      return isVi ? "Khai báo khi ứng tuyển" : "Application declaration";
    case "LECTURER_CONFIRMED_SCOPE":
      return isVi ? "Giảng viên xác nhận" : "Confirmed by lecturer";
    case "PLATFORM_RECORDED_ACTIVITY":
      return isVi ? "Hoạt động hướng dẫn đã ghi nhận" : "Recorded mentoring activity";
    case "PROFILE_DECLARATION":
    default:
      return isVi ? "Chuyên môn khai báo trên hồ sơ" : "Profile declaration";
  }
}

export function getLecturerInitials(fullName?: string): string {
  const cleanName =
    fullName
      ?.replace(/\([^)]*\)/g, "")
      .replace(/\b(PGS|GS|TS|ThS|CN|KS|Dr|Prof|Assoc|Asst|Mr|Ms|Mrs)\b\.?/gi, "")
      .replace(/[^A-Za-zÀ-ỹ\s]/g, " ")
      .trim() ||
    fullName?.replace(/[^A-Za-zÀ-ỹ\s]/g, " ").trim() ||
    "";
  const parts = cleanName.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const a = parts[parts.length - 2]?.[0] ?? "";
    const b = parts[parts.length - 1]?.[0] ?? "";
    return `${a}${b}`.toUpperCase() || "?";
  }
  return parts[0]?.slice(0, 2).toUpperCase() || "?";
}

export function getAvatarThemeClass(seed: string): string {
  const themes = [
    "avatar-theme-indigo",
    "avatar-theme-emerald",
    "avatar-theme-amber",
    "avatar-theme-sky",
    "avatar-theme-rose",
    "avatar-theme-purple",
  ];
  const idx =
    Math.abs(seed.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0)) % themes.length;
  return themes[idx] ?? "avatar-theme-indigo";
}

export function isDemoLecturer(mentor: Pick<AvailableMentor, "isDemo" | "fullName">): boolean {
  return Boolean(mentor.isDemo || /\bdemo\b/i.test(mentor.fullName ?? ""));
}

export function formatIdentityProvider(provider: string): string {
  const upper = provider.toUpperCase();
  if (upper === "ORCID") return "ORCID";
  if (upper === "GOOGLE_SCHOLAR") return "Google Scholar";
  if (upper === "OPENALEX") return "OpenAlex";
  if (upper === "SCOPUS") return "Scopus";
  if (upper === "SEMANTIC_SCHOLAR") return "Semantic Scholar";
  if (upper === "RESEARCHGATE") return "ResearchGate";
  return provider;
}

export function extractOrcidId(href: string): string | null {
  const match = href.match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i);
  return match?.[1] ?? null;
}

export interface LinkedNeedEvidence {
  id: string;
  label: string;
  detail?: string;
  sourceLabel: string;
  href?: string;
  scopeLabel?: string;
  isPublication?: boolean;
}

/**
 * Formats a clean, non-repetitive source label for evidence items so UI rows read
 * "Research Gap · Nguồn: Hồ sơ tự khai" instead of repeating "Chuyên môn khai báo" twice.
 */
export function formatConciseEvidenceSource(source: MentorEvidenceSourceKind, isVi: boolean): string {
  switch (source) {
    case "PUBLICATION_FULLTEXT_EXCERPT":
      return isVi ? "Trích đoạn toàn văn" : "Full-text excerpt";
    case "PUBLICATION_ABSTRACT":
      return isVi ? "Tóm tắt công trình" : "Publication abstract";
    case "PUBLICATION_TOPIC":
      return isVi ? "Siêu dữ liệu công trình" : "Publication metadata";
    case "PUBLICATION_TITLE":
      return isVi ? "Tiêu đề công trình" : "Publication title";
    case "MENTORING_PREFERENCE":
      return isVi ? "Phạm vi hỗ trợ khai báo" : "Declared support scope";
    case "APPLICATION_DECLARATION":
      return isVi ? "Khai báo khi ứng tuyển" : "Application declaration";
    case "LECTURER_CONFIRMED_SCOPE":
      return isVi ? "Giảng viên xác nhận" : "Confirmed by lecturer";
    case "PLATFORM_RECORDED_ACTIVITY":
      return isVi ? "Ghi nhận trên LumiGap" : "Recorded on LumiGap";
    case "PROFILE_DECLARATION":
    default:
      return isVi ? "Hồ sơ tự khai" : "Self-declared profile";
  }
}

export function normalizeEvidenceDisplay(ev: MentorEvidenceItem, isVi: boolean): LinkedNeedEvidence {
  const isPublication = ev.source.startsWith("PUBLICATION_");
  const sourceLabel = formatConciseEvidenceSource(ev.source, isVi);

  if (isPublication) {
    return {
      id: ev.id,
      label: ev.label,
      detail: [ev.venue, ev.year ? String(ev.year) : undefined].filter(Boolean).join(" · ") || undefined,
      sourceLabel,
      href: ev.href,
      scopeLabel: ev.scope ? formatPublicationScope(ev.scope, isVi) : undefined,
      isPublication: true,
    };
  }

  // For profile / mentoring-preference declarations where label is generic ("Chuyên môn khai báo trong hồ sơ")
  // and detail holds the concrete terms ("Research Gap, LLM"), promote detail as the primary label!
  const genericLabelPattern =
    /^(?:chuyên môn khai báo|phạm vi hỗ trợ|phương pháp nghiên cứu khai báo|declared expertise|declared mentoring support|declared research methodology)/i;
  const genericDetailPattern =
    /^(?:khai báo trong|phương pháp nghiên cứu khai báo|declared in)/i;

  let primaryLabel = ev.label;
  let secondaryDetail: string | undefined = ev.detail;

  if (
    genericLabelPattern.test(ev.label.trim()) &&
    ev.detail?.trim() &&
    !genericDetailPattern.test(ev.detail.trim()) &&
    ev.detail.trim().toLowerCase() !== sourceLabel.trim().toLowerCase()
  ) {
    primaryLabel = ev.detail.trim();
    secondaryDetail = undefined;
  } else if (
    ev.detail &&
    (genericDetailPattern.test(ev.detail.trim()) ||
      ev.detail.trim().toLowerCase() === ev.label.trim().toLowerCase() ||
      ev.detail.trim().toLowerCase() === sourceLabel.trim().toLowerCase())
  ) {
    secondaryDetail = undefined;
  }

  return {
    id: ev.id,
    label: primaryLabel,
    detail: secondaryDetail,
    sourceLabel,
    href: ev.href,
    isPublication: false,
  };
}

export function resolveNeedEvidence(
  need: MentorNeedCoverageItem,
  evidenceItems: MentorEvidenceItem[] | undefined,
  publications: LecturerMatchEvidence["publications"] | undefined,
  isVi: boolean,
): LinkedNeedEvidence[] {
  const items: LinkedNeedEvidence[] = [];
  const seen = new Set<string>();
  const evidenceById = new Map((evidenceItems ?? []).map(item => [item.id, item]));

  const pushUnique = (ev: MentorEvidenceItem) => {
    const normalized = normalizeEvidenceDisplay(ev, isVi);
    const key = `${normalized.sourceLabel.toLowerCase()}:${normalized.label.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(normalized);
  };

  for (const id of need.evidenceIds ?? []) {
    const found = evidenceById.get(id);
    if (found) pushUnique(found);
  }

  for (const ev of evidenceItems ?? []) {
    if (ev.relatedNeedIds?.includes(need.needId)) {
      pushUnique(ev);
    }
  }

  for (const pub of publications ?? []) {
    if (!pub.relatedNeedIds?.includes(need.needId)) continue;
    const key = `pub:${pub.title.toLowerCase()}`;
    const alreadyInEvidence = items.some(item => item.label.toLowerCase() === pub.title.toLowerCase());
    if (seen.has(key) || alreadyInEvidence) continue;
    seen.add(key);
    items.push({
      id: pub.paperId ?? key,
      label: pub.title,
      detail: [pub.venue, pub.year].filter(Boolean).join(" · ") || undefined,
      sourceLabel: formatPublicationProvider(pub.source, isVi),
      href: pub.href,
      scopeLabel: formatPublicationScope(pub.evidenceScope, isVi),
      isPublication: true,
    });
  }

  return items;
}

export function groupNeedsByRelationship(
  needs: MentorNeedCoverageItem[],
): Array<{ relationship: MentorNeedRelationship; items: MentorNeedCoverageItem[] }> {
  const byRel = new Map<MentorNeedRelationship, MentorNeedCoverageItem[]>();
  for (const item of needs) {
    const list = byRel.get(item.relationship) ?? [];
    list.push(item);
    byRel.set(item.relationship, list);
  }
  return NEED_RELATIONSHIP_ORDER.filter(rel => (byRel.get(rel)?.length ?? 0) > 0).map(rel => ({
    relationship: rel,
    items: byRel.get(rel)!,
  }));
}

export function deduplicateStrings(values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const clean = raw?.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}
