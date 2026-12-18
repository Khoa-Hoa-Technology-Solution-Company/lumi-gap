import type {
  MentorshipHistoryEvent,
  MentorshipInitialAgreement,
  MentorshipRequest,
} from "@trend/shared-types";
import {
  supervisorInvitationEn,
  supervisorInvitationVi,
} from "@/i18n/locales/supervisor-invitation";

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;
export type DossierKey = keyof typeof supervisorInvitationVi;

/** Resolves a dossier translation key via i18n, falling back to bundled VI/EN locale tables
 * when tests use a passthrough `t: k => k` mock. */
export function dt(t: TranslateFn, isVi: boolean, key: DossierKey): string {
  const translated = t(key);
  if (translated !== key) return translated;
  return isVi ? supervisorInvitationVi[key] : supervisorInvitationEn[key];
}

export function createDossierTranslator(t: TranslateFn, isVi: boolean): TranslateFn {
  return (key: string, params?: Record<string, string | number>) => {
    const translated = t(key, params);
    if (translated !== key) return translated;
    if ((key.startsWith("dossier.") || key.startsWith("supervisor.")) && key in supervisorInvitationVi) {
      const k = key as DossierKey;
      return isVi ? supervisorInvitationVi[k] : supervisorInvitationEn[k];
    }
    return translated;
  };
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTimeExact(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${min} ${formatDateShort(iso)}`;
}

const ACADEMIC_TITLE_PREFIX = /^(?:pgs|gs|ts|ths|cn|ks|bs|dr|prof|assoc|mr|ms|mrs)\.?$/i;

export function personInitials(name?: string | null): string {
  const cleaned = (name ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .trim();
  const rawParts = cleaned.split(/\s+/).filter(Boolean);
  const meaningful = rawParts.filter(part => !ACADEMIC_TITLE_PREFIX.test(part));
  const parts = meaningful.length > 0 ? meaningful : rawParts;
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] ?? "").replace(/\./g, "").slice(0, 2).toUpperCase();
  const lastTwo = parts.slice(-2);
  const firstChar = (lastTwo[0] ?? "").replace(/\./g, "")[0] ?? "";
  const secondChar = (lastTwo[1] ?? "").replace(/\./g, "")[0] ?? "";
  return `${firstChar}${secondChar}`.toUpperCase() || "?";
}

export function roleLabel(t: TranslateFn, role?: string | null, historical = false): string {
  if (historical && role === "PRIMARY") return t("dossier.rolePrimary");
  if (historical && role === "SECONDARY") return t("dossier.roleSecondary");
  return t("Mentor");
}

export function stageLabel(t: TranslateFn, stage?: string | null): string {
  switch (stage) {
    case "PLANNING":
      return t("dossier.stagePlanning");
    case "ACTIVE":
      return t("dossier.stageActive");
    case "COMPLETED":
      return t("dossier.stageCompleted");
    case "ARCHIVED":
      return t("dossier.stageArchived");
    default:
      return stage ?? "";
  }
}

export function supportAreaLabel(t: TranslateFn, code: string): string {
  const key = `supervisor.support.${code}`;
  const translated = t(key);
  if (translated !== key) return translated;
  return code
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, ch => ch.toUpperCase());
}

export function availabilitySummary(
  t: TranslateFn,
  availability?: MentorshipInitialAgreement["availability"] | null,
): string {
  if (!availability) return "";
  const freqMap: Record<string, string> = {
    WEEKLY: t("dossier.freqWeekly"),
    BIWEEKLY: t("dossier.freqBiweekly"),
    MONTHLY: t("dossier.freqMonthly"),
    FLEXIBLE: t("dossier.freqFlexible"),
  };
  const durMap: Record<string, string> = {
    "1_SEMESTER": t("dossier.durSemester"),
    "1_YEAR": t("dossier.durYear"),
    MILESTONE: t("dossier.durMilestone"),
    ONGOING: t("dossier.durOngoing"),
  };
  const modeMap: Record<string, string> = {
    ONLINE: t("dossier.modeOnline"),
    IN_PERSON: t("dossier.modeInPerson"),
    HYBRID: t("dossier.modeHybrid"),
  };
  const parts = [
    availability.frequency ? (freqMap[availability.frequency] ?? availability.frequency) : "",
    availability.duration ? (durMap[availability.duration] ?? availability.duration) : "",
    availability.mode ? (modeMap[availability.mode] ?? availability.mode) : "",
    availability.note ?? "",
  ].filter(Boolean);
  return parts.join(" · ");
}

export function permissionLabel(t: TranslateFn, perm: string, isVi = true): string {
  const map: Record<string, string> = {
    OVERVIEW_VIEW: t("dossier.permOverview"),
    PAPERS_VIEW: t("dossier.permPapers"),
    PAPERS_COMMENT: isVi ? "Nhận xét tài liệu chia sẻ" : "Comment on shared papers",
    PAPERS_SUGGEST: isVi ? "Đề xuất tài liệu bổ sung" : "Suggest additional papers",
    GAPS_VIEW: isVi ? "Xem khoảng trống nghiên cứu" : "View shared research gaps",
    GAPS_COMMENT: isVi ? "Nhận xét khoảng trống nghiên cứu" : "Comment on research gaps",
    GAPS_RECOMMEND: isVi ? "Đề xuất hướng nghiên cứu mới" : "Recommend research directions",
    TASKS_VIEW: isVi ? "Xem công việc và cột mốc chia sẻ" : "View shared tasks and milestones",
    TASKS_ASSIGN: isVi ? "Giao việc trực tiếp cho thành viên" : "Assign tasks directly to project members",
    TASKS_SUGGEST: isVi ? "Đề xuất điều chỉnh kế hoạch" : "Suggest plan adjustments",
    DRAFTS_VIEW: t("dossier.permDrafts"),
    MANUSCRIPTS_VIEW: t("dossier.permManuscriptsView"),
    MANUSCRIPTS_COMMENT: t("dossier.permManuscriptsComment"),
    MANUSCRIPTS_SUGGEST: isVi ? "Đề xuất chỉnh sửa bản thảo" : "Suggest manuscript edits",
    MANUSCRIPTS_REVIEW: t("dossier.permReviews"),
    SUBMISSIONS_VIEW: isVi ? "Xem hồ sơ nộp bài chia sẻ" : "View shared submissions",
    CONTRIBUTIONS_VIEW: isVi ? "Xem đóng góp và phân công nhóm" : "View team contributions",
    PLANS_VIEW: t("dossier.permPlansView"),
    PLANS_COMMENT: t("dossier.permPlansComment"),
    MENTOR_CHAT: t("dossier.permChat"),
    REVIEWS_PERFORM: t("dossier.permReviews"),
  };
  return (
    map[perm] ??
    perm
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/^\w/, ch => ch.toUpperCase())
  );
}

export function provenanceLabel(t: TranslateFn, source?: string | null): string {
  switch (source) {
    case "INVITATION_SNAPSHOT":
      return t("dossier.sourceSnapshot");
    case "CURRENT_AUTHORIZED_DATA":
      return t("dossier.sourceCurrent");
    case "ACCEPTED_REVISION":
      return t("dossier.sourceAcceptedRevision");
    case "ORIGINAL_REQUEST_RECORD":
      return t("dossier.sourceOriginalRecord");
    default:
      return t("dossier.sourceUnavailable");
  }
}

export function timelineEventTitle(t: TranslateFn, event: MentorshipHistoryEvent): string {
  const ver = event.proposalVersion && event.proposalVersion > 1 ? ` (v${event.proposalVersion})` : "";
  switch (event.type) {
    case "INVITATION_CREATED":
      return t("dossier.eventInvitationCreated");
    case "PROPOSAL_CREATED":
      return t("dossier.eventProposalCreated");
    case "REVISION_SENT":
      return `${t("dossier.eventRevisionSent")}${ver}`;
    case "CLARIFICATION_RECORDED":
      return t("dossier.eventClarification");
    case "REQUEST_ACCEPTED":
      return t("dossier.eventAccepted");
    case "REQUEST_DECLINED":
      return t("dossier.eventDeclined");
    case "REQUEST_WITHDRAWN":
      return t("dossier.eventWithdrawn");
    case "REQUEST_EXPIRED":
      return t("dossier.eventExpired");
    case "RELATIONSHIP_STARTED":
      return t("dossier.eventRelationshipStarted");
    case "ROLE_CHANGED":
      return t("dossier.eventRoleChanged");
    case "ACCESS_POLICY_UPDATED":
      return t("dossier.eventAccessUpdated");
    case "ACCESS_REVOKED":
      return t("dossier.eventAccessRevoked");
    case "RELATIONSHIP_ENDED":
      return t("dossier.eventRelationshipEnded");
    default:
      return event.title || event.type;
  }
}

export function timelineEventDescription(
  t: TranslateFn,
  event: MentorshipHistoryEvent,
  isVi = true,
): string {
  if (!event.description) return "";
  if (event.type === "ROLE_CHANGED" && event.description.includes("->")) {
    const [from, to] = event.description.split("->").map(s => s.trim());
    return `${roleLabel(t, from, true)} → ${roleLabel(t, to, true)}`;
  }
  if (event.type === "CLARIFICATION_RECORDED" && /^\d+$/.test(event.description.trim())) {
    const count = event.description.trim();
    return isVi ? `${count} tin nhắn đã lưu` : `${count} archived messages`;
  }
  return event.description;
}

export function isMentorPerspective(item: MentorshipRequest): boolean {
  if (item.viewer === "RECIPIENT" && item.direction === "PROJECT_TO_LECTURER") return true;
  if (item.viewer === "SENDER" && item.direction === "LECTURER_TO_PROJECT") return true;
  return false;
}

export function isWorkspaceAccessible(item: MentorshipRequest): boolean {
  if (item.status !== "ACCEPTED") return false;
  const rel = item.currentRelationship;
  if (rel) {
    if (rel.status !== "ACTIVE") return false;
    if (rel.accessEffective === false) return false;
  }
  const access = item.currentAccess;
  if (access) {
    if (access.effective === false || access.state !== "ACTIVE") return false;
  }
  return Boolean(item.actions?.openProject);
}

export function hasOriginalProjectSnapshot(item: MentorshipRequest): boolean {
  if (item.provenance?.projectSummarySource) {
    return item.provenance.projectSummarySource === "INVITATION_SNAPSHOT";
  }
  return Boolean(!item.legacyPreview && item.dossier?.project);
}

export function hasTimestampAnomaly(item: MentorshipRequest): boolean {
  if (item.provenance?.timestampAnomaly) return true;
  if (!item.createdAt || !item.respondedAt) return false;
  const created = new Date(item.createdAt).getTime();
  const responded = new Date(item.respondedAt).getTime();
  if (Number.isNaN(created) || Number.isNaN(responded)) return false;
  return created > responded + 1000;
}

export function resolveEffectiveAccessState(
  item: MentorshipRequest,
): "ACTIVE" | "EXPIRED" | "REVOKED" | "INELIGIBLE" | "NONE" {
  const rel = item.currentRelationship;
  if (rel?.status === "ENDED") {
    return item.currentAccess?.state === "REVOKED" || rel.accessRevokedAt ? "REVOKED" : "NONE";
  }
  if (item.currentAccess?.state) {
    if (
      item.currentAccess.state === "ACTIVE" ||
      item.currentAccess.state === "EXPIRED" ||
      item.currentAccess.state === "REVOKED" ||
      item.currentAccess.state === "INELIGIBLE"
    ) {
      return item.currentAccess.state;
    }
    return "NONE";
  }
  if (rel) {
    if (rel.accessRevokedAt) return "REVOKED";
    if (rel.accessExpiresAt && new Date(rel.accessExpiresAt).getTime() <= Date.now()) return "EXPIRED";
    if (rel.status === "ACTIVE" && rel.accessEffective) return "ACTIVE";
    return "NONE";
  }
  if (item.accessPolicy?.effective) return "ACTIVE";
  return item.status === "ACCEPTED" && item.actions?.openProject ? "ACTIVE" : "NONE";
}

export function collectRequestedSupportAreas(item: MentorshipRequest): string[] {
  const raw = [
    ...(item.project?.supportTypes ?? []),
    ...(item.dossier?.expectations?.supportAreas ?? []),
  ];
  return Array.from(new Set(raw.filter(Boolean)));
}

export function blockedReasonMessage(code: string | undefined, isVi: boolean): string | null {
  if (!code) return null;
  const map: Record<string, { vi: string; en: string }> = {
    PROSPECTIVE_ACCESS_NOT_CONFIGURED: {
      vi: "Nhóm chưa thiết lập phạm vi truy cập dự kiến cho vai trò cố vấn.",
      en: "The team has not configured prospective mentor access yet.",
    },
    LECTURER_NOT_VERIFIED: {
      vi: "Tài khoản giảng viên cần được xác minh học thuật trước khi chấp nhận.",
      en: "Verified lecturer status is required before accepting.",
    },
    POSITION_FILLED: {
      vi: "Vị trí cố vấn này đã được phân công.",
      en: "This mentoring position has already been filled.",
    },
    PROJECT_CAPACITY_REACHED: {
      vi: "Dự án đã có đủ 2 người hướng dẫn. Lời mời được giữ để phản hồi khi còn chỗ.",
      en: "Two mentors are active. This request is preserved and can be accepted when capacity opens.",
    },
    CAPACITY_REACHED: {
      vi: "Dự án đã đạt số lượng cố vấn tối đa.",
      en: "This project has reached its maximum number of active mentors.",
    },
    PROJECT_NOT_ACTIVE: {
      vi: "Dự án hiện không còn ở trạng thái hoạt động.",
      en: "This project is no longer active.",
    },
  };
  return map[code]?.[isVi ? "vi" : "en"] ?? null;
}
