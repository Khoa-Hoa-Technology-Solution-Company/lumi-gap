import type { AvailableMentor, LecturerAvailabilityState, MentorNeedCoverageItem, MentorNeedRelationship } from "@trend/shared-types";
import { deduplicateStrings, formatNeedRelationship, formatPublicationProvider, formatPublicationScope, formatSupportType, resolveNeedEvidence, type LinkedNeedEvidence } from "./mentor-recommendation-helpers";
import { classifyComparisonExpertise, comparisonTermKey, linkedNeedEvidence, materialNeedKind, uniqueComparisonTerms, type ComparisonTerm, type RelevanceKind } from "./mentor-comparison-relevance";

export type ComparisonPublication = NonNullable<AvailableMentor["representativePublications"]>[number];
export interface ComparisonValue {
  lines: string[];
  note?: string;
  missing?: boolean;
  relationship?: MentorNeedRelationship;
  publications?: ComparisonPublication[];
  evidence?: LinkedNeedEvidence[];
  terms?: ComparisonTerm[];
  relevance?: RelevanceKind;
  /** Semantic grounds for generated guidance; wording/alias order is not a difference. */
  semanticKey?: string;
}
export interface ComparisonRow {
  id: string;
  label: string;
  priority?: MentorNeedCoverageItem["priority"];
  cells: ComparisonValue[];
  shared: boolean;
  preserveWhenFiltered?: boolean;
}
export interface ComparisonGroup { id: string; title: string; rows: ComparisonRow[] }
export interface SharedComparisonNote { text: string; mentorIds: string[] }
export interface ComparisonHighlight { id: string; text: string; kind: RelevanceKind | "condition" }

const normalize = comparisonTermKey;
const sorted = (values: string[]) => [...new Set(values.map(normalize))].sort();
const priorityOrder = { ESSENTIAL: 0, IMPORTANT: 1, OPTIONAL: 2 };

function signature(value: ComparisonValue): string {
  if (value.semanticKey) return value.semanticKey;
  return JSON.stringify({
    lines: sorted(value.lines), note: value.note, missing: value.missing ?? false, relationship: value.relationship,
    publications: value.publications?.map(p => JSON.stringify([normalize(p.title), p.year, p.venue, p.source, p.evidenceScope, p.attributionStatus])).sort(),
    evidence: value.evidence?.map(e => JSON.stringify([e.isPublication ? normalize(e.label) : sorted(e.label.split(/[,;·|\n]/)), e.detail ? normalize(e.detail) : undefined, e.sourceLabel, e.scopeLabel])).sort(),
    terms: value.terms?.map(term => JSON.stringify([normalize(term.text), term.relevance?.kind, [...(term.relevance?.needIds ?? [])].sort()])).sort(),
  });
}

/** These are public availability aggregates, never project identities or private history. */
export function comparisonAvailability(mentor: AvailableMentor): LecturerAvailabilityState {
  const eligibility = mentor.recommendation?.eligibility;
  if (mentor.mentorshipStatus === "ACTIVE" || eligibility?.currentAvailability === "ACTIVE_MENTOR") return "ACTIVE_MENTOR";
  if (mentor.mentorshipStatus === "PENDING" || eligibility?.currentAvailability === "PENDING_REQUEST") return "PENDING_REQUEST";
  if (mentor.verifiedLecturer === false || eligibility?.currentAvailability === "UNVERIFIED") return "UNVERIFIED";
  if (mentor.inCooldown || eligibility?.currentAvailability === "COOLDOWN") return "COOLDOWN";
  if (eligibility?.currentAvailability === "NOT_ACCEPTING") return eligibility.currentAvailability;
  const remaining = eligibility?.remainingSlots ?? mentor.remainingSlots;
  const maximum = eligibility?.maxActiveProjects ?? mentor.maxActiveProjects;
  const active = eligibility?.activeProjectCount ?? mentor.activeProjectCount;
  if (mentor.capacityReached || eligibility?.currentAvailability === "CAPACITY_REACHED" || remaining === 0 ||
    (maximum != null && active != null && active >= maximum)) return "CAPACITY_REACHED";
  return mentor.acceptingMentorships === true ? "ACCEPTING" : "NOT_ACCEPTING";
}

export function comparisonCanInvite(mentor: AvailableMentor, canInvite: boolean): boolean {
  return canInvite && comparisonAvailability(mentor) === "ACCEPTING" && !mentor.mentorshipStatus &&
    (mentor.recommendation?.eligibility.canInvite ?? true) &&
    (mentor.academicRelevance?.eligibleForSuggestion !== false);
}

export function comparisonAvailabilityLabel(state: LecturerAvailabilityState, isVi: boolean): string {
  const labels: Record<LecturerAvailabilityState, [string, string]> = {
    ACCEPTING: ["Đang nhận nhóm mới", "Accepting new teams"], CAPACITY_REACHED: ["Đã đủ chỉ tiêu", "Capacity reached"],
    NOT_ACCEPTING: ["Tạm ngưng nhận nhóm", "Not accepting teams"], PENDING_REQUEST: ["Lời mời đang chờ phản hồi", "Invitation pending"],
    ACTIVE_MENTOR: ["Đang hướng dẫn nhóm", "Already mentoring this team"], COOLDOWN: ["Chưa thể gửi lại lời mời", "Invitation cooldown"],
    UNVERIFIED: ["Chưa xác minh giảng viên", "Lecturer verification pending"],
  };
  return labels[state][isVi ? 0 : 1];
}

export function comparisonCondition(value: string | undefined, isVi: boolean): string | undefined {
  if (!value?.trim()) return undefined;
  value = value.trim();
  const labels: Record<string, [string, string]> = {
    WEEKLY: ["Hàng tuần", "Weekly"], BIWEEKLY: ["2 tuần/lần", "Every two weeks"], MONTHLY: ["Hàng tháng", "Monthly"],
    MILESTONE_BASED: ["Theo mốc nghiên cứu", "By research milestone"], MILESTONE: ["Theo mốc nghiên cứu", "By research milestone"],
    "1_SEMESTER": ["1 học kỳ", "1 semester"], "2_SEMESTERS": ["2 học kỳ", "2 semesters"], "1_YEAR": ["1 năm", "1 year"],
    FULL_PROJECT: ["Toàn dự án", "Full project"], ONGOING: ["Dài hạn", "Ongoing"],
    ONLINE: ["Trực tuyến", "Online"], IN_PERSON: ["Trực tiếp", "In person"], HYBRID: ["Kết hợp", "Hybrid"], FLEXIBLE: ["Trao đổi để thống nhất", "To be agreed"],
  };
  const entry = labels[value.toUpperCase()] ?? Object.values(labels).find(pair => pair.some(label => normalize(label) === normalize(value)));
  return entry?.[isVi ? 0 : 1] ?? value;
}

export function comparisonSafeHref(href?: string): string | undefined {
  if (!href) return undefined;
  try { const url = new URL(href); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined; }
  catch { return undefined; }
}

function partitionNotes(notes: string[][], mentors: AvailableMentor[]) {
  const grouped = new Map<string, SharedComparisonNote>();
  notes.forEach((items, index) => {
    for (const text of deduplicateStrings(items)) {
      const key = normalize(text);
      const entry = grouped.get(key) ?? { text, mentorIds: [] };
      entry.mentorIds.push(mentors[index]!._id);
      grouped.set(key, entry);
    }
  });
  const shared = [...grouped.values()].filter(n => n.mentorIds.length > 1);
  const sharedKeys = new Set(shared.map(n => normalize(n.text)));
  return { shared, individual: notes.map(items => deduplicateStrings(items).filter(text => !sharedKeys.has(normalize(text)))) };
}

/** Deterministic comparison of the already-authorized search DTOs; no extra requests or ranking. */
export function buildMentorComparison(mentors: AvailableMentor[], isVi: boolean) {
  const text = (vi: string, en: string) => isVi ? vi : en;
  const missing = text("Chưa có thông tin được chia sẻ", "No shared information available");
  const declared = text("Tự khai trên hồ sơ", "Self-declared on profile");
  const value = (lines: Array<string | undefined>, note?: string): ComparisonValue => {
    const clean = uniqueComparisonTerms(deduplicateStrings(lines));
    return clean.length ? { lines: clean, ...(note ? { note } : {}) } : { lines: [missing], missing: true };
  };
  const row = (id: string, label: string, cells: ComparisonValue[], priority?: ComparisonRow["priority"]): ComparisonRow => ({
    id, label, cells, priority, shared: cells.length > 1 && cells.every(cell => signature(cell) === signature(cells[0]!)),
  });
  const expertise = mentors.map(classifyComparisonExpertise);
  const list = (id: keyof ReturnType<typeof classifyComparisonExpertise>, label: string) => row(id, label, expertise.map(profile => ({ ...value(profile[id].map(term => term.text)), terms: profile[id] })));
  const needs = new Map<string, MentorNeedCoverageItem>();
  for (const mentor of mentors) for (const need of mentor.recommendation?.needs ?? []) {
    const previous = needs.get(need.needId);
    if (!previous || priorityOrder[need.priority] < priorityOrder[previous.priority]) needs.set(need.needId, need);
  }
  const orderedNeeds = [...needs.values()].sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
  const findNeed = (m: AvailableMentor, id: string) => m.recommendation?.needs.find(n => n.needId === id);
  const alignment = orderedNeeds.map(need => ({ ...row(`need:${need.needId}`, need.needTitle, mentors.map((m, index) => {
    const match = findNeed(m, need.needId);
    if (!match) return { ...value([]), relevance: "unresolved" as const };
    const evidence = resolveNeedEvidence(match, m.recommendationEvidence, [], isVi);
    for (const pub of m.representativePublications ?? []) {
      if (!pub.relatedNeedIds.includes(need.needId) || evidence.some(item => normalize(item.label) === normalize(pub.title))) continue;
      evidence.push({ id: pub.title, label: pub.title, sourceLabel: formatPublicationProvider(pub.source, isVi), scopeLabel: formatPublicationScope(pub.evidenceScope, isVi), href: pub.href, isPublication: true });
    }
    return { lines: evidence.length ? [] : deduplicateStrings([match.explanation]), evidence, relationship: match.relationship, relevance: materialNeedKind(match),
      terms: Object.values(expertise[index]!).flat().filter(term => term.relevance?.needIds.includes(need.needId)),
      note: formatNeedRelationship(match.relationship, isVi).label };
  }), need.priority), preserveWhenFiltered: need.priority === "ESSENTIAL" || mentors.some(m => ["NEEDS_DISCUSSION", "INSUFFICIENT_INFORMATION"].includes(findNeed(m, need.needId)?.relationship ?? "")) }));

  const uncertainty = partitionNotes(mentors.map(m => (m.recommendation?.uncertainties ?? []).map(u => u.message)), mentors);
  const essential = orderedNeeds.filter(n => n.priority === "ESSENTIAL");
  const questions = partitionNotes(mentors.map(m => {
    const unresolved = essential.filter(n => !["LECTURER_CONFIRMED", "RELATED_EVIDENCE"].includes(findNeed(m, n.needId)?.relationship ?? ""));
    const suggested = m.recommendation?.suggestedDiscussionTopics ?? [];
    return deduplicateStrings([
      ...unresolved.filter(n => !suggested.some(question => normalize(question).includes(normalize(n.needTitle)))).map(n => text(`Thầy/cô có thể hỗ trợ cụ thể phần “${n.needTitle}” ở phạm vi nào?`, `What specific support could you offer for “${n.needTitle}”?`)),
      ...suggested,
      ...((!m.expectedFrequency || !m.expectedDuration || !m.communicationMode) && !suggested.some(q => /tần suất|lịch (?:trao đổi|làm việc)|schedule|cadence|meeting frequency/i.test(q))
        ? [text("Tần suất gặp, thời gian đồng hành và hình thức trao đổi nào phù hợp với lịch của thầy/cô?", "What meeting frequency, mentoring duration and communication mode fit your schedule?")] : []),
    ]);
  }), mentors);
  const guidance = mentors.map((m, index) => {
    const state = comparisonAvailability(m);
    if (state !== "ACCEPTING") return value([comparisonAvailabilityLabel(state, isVi)]);
    const need = essential[0] ?? orderedNeeds[0];
    if (!need) return value([text("Chốt câu hỏi nghiên cứu và phần cần hỗ trợ trước khi liên hệ.", "Define the research question and support needed before contacting a mentor.")]);
    const match = findNeed(m, need.needId);
    const terms = uniqueComparisonTerms(Object.values(expertise[index]!).flat().filter(term => term.relevance?.needIds.includes(need.needId)).map(term => term.text));
    if (match?.relationship === "LECTURER_CONFIRMED") return value([text(`Với “${need.needTitle}”, thống nhất sản phẩm và mốc phản hồi trong phạm vi đã xác nhận.`, `For “${need.needTitle}”, agree deliverables and feedback dates within the confirmed scope.`)]);
    if (match?.relationship === "RELATED_EVIDENCE") return value([text(`Với “${need.needTitle}”, hỏi cách áp dụng căn cứ học thuật vào đề tài và xác nhận phần có thể hướng dẫn.`, `For “${need.needTitle}”, ask how the academic evidence applies to this project and confirm mentoring scope.`)]);
    return value([terms.length
      ? text(`Nếu ưu tiên “${need.needTitle}”, hỏi cách áp dụng ${terms.join(", ")} và xác nhận phạm vi hỗ trợ.`, `If “${need.needTitle}” is a priority, ask how ${terms.join(", ")} would be applied and confirm support.`)
      : text(`Xác nhận thầy/cô có thể hỗ trợ cụ thể phần “${need.needTitle}” trước khi gửi lời mời.`, `Confirm specific support for “${need.needTitle}” before sending an invitation.`)]);
  }).map((cell, index) => ({ ...cell, semanticKey: JSON.stringify([
    comparisonAvailability(mentors[index]!),
    (essential[0] ?? orderedNeeds[0])?.needId,
    findNeed(mentors[index]!, (essential[0] ?? orderedNeeds[0])?.needId ?? "")?.relationship,
    sorted(Object.values(expertise[index]!).flat().filter(term => term.relevance?.needIds.includes((essential[0] ?? orderedNeeds[0])?.needId ?? "")).map(term => term.text)),
  ]) }));

  const groups: ComparisonGroup[] = [
    { id: "alignment", title: text("Đối chiếu nhu cầu nghiên cứu", "Research alignment"), rows: alignment.length ? alignment : [row("no-needs", text("Nhu cầu của dự án", "Project needs"), mentors.map(() => value([])))] },
    { id: "expertise", title: text("Chuyên môn & phương pháp", "Expertise & methodology"), rows: [
      list("areas", text("Lĩnh vực nghiên cứu", "Research areas")),
      list("specializations", text("Chuyên môn chuyên sâu", "Research specializations")),
      list("skills", text("Kỹ năng chuyên môn", "Domain skills")),
      list("tools", text("Ngôn ngữ & công cụ", "Languages & tools")),
      list("methods", text("Phương pháp nghiên cứu", "Research methods")),
      list("interests", text("Hướng quan tâm nghiên cứu", "Research interests")),
      row("support", text("Phạm vi hỗ trợ", "Support scope"), mentors.map(m => value((m.supportTypes ?? []).map(type => formatSupportType(type, isVi))))),
    ] },
    { id: "academic", title: text("Căn cứ học thuật", "Academic evidence"), rows: [
      row("publications", text("Công trình liên quan", "Relevant publications"), mentors.map(m => m.representativePublications?.length
        ? { lines: [], publications: m.representativePublications }
        : { lines: [text("Chưa có công trình liên kết", "No linked publications")], missing: true })),
      // The search DTO does not supply authorized mentoring history; do not infer it from workload counts.
    ] },
    { id: "conditions", title: text("Điều kiện hướng dẫn", "Mentoring conditions"), rows: [
      row("availability", text("Trạng thái tiếp nhận", "Availability"), mentors.map(m => value([comparisonAvailabilityLabel(comparisonAvailability(m), isVi)]))),
      row("capacity", text("Suất còn trống", "Remaining capacity"), mentors.map(m => {
        const count = m.recommendation?.eligibility.remainingSlots ?? m.remainingSlots;
        return value([count != null ? text(`${count} suất`, `${count} slots`) : undefined]);
      })),
      row("workload", text("Số nhóm đang hướng dẫn", "Active mentoring workload"), mentors.map(m => {
        const count = m.recommendation?.eligibility.activeProjectCount ?? m.activeProjectCount;
        return value([count != null ? text(`${count} nhóm`, `${count} teams`) : undefined]);
      })),
      ...([ ["frequency", "Tần suất trao đổi", "Meeting frequency", "expectedFrequency"], ["duration", "Thời gian đồng hành", "Mentoring duration", "expectedDuration"], ["mode", "Hình thức trao đổi", "Communication mode", "communicationMode"] ] as const)
        .map(([id, vi, en, field]) => row(id, text(vi, en), mentors.map(m => value([comparisonCondition(m[field], isVi)], declared)))),
    ] },
    { id: "decision", title: text("Chuẩn bị quyết định", "Decision support"), rows: [
      row("guidance", text("Nên trao đổi trước khi mời", "Discuss before inviting"), guidance),
      row("essential", text("Nhu cầu thiết yếu cần xác nhận", "Essential needs to confirm"), mentors.map(m => {
        if (!essential.length) return value([text("Nhóm chưa xác định nhu cầu thiết yếu", "The team has not defined essential needs")]);
        const open = essential.filter(n => findNeed(m, n.needId)?.relationship !== "LECTURER_CONFIRMED").map(n => n.needTitle);
        return value(open.length ? open : [text("Đã có xác nhận hỗ trợ cho các nhu cầu thiết yếu được liệt kê", "Support confirmed for the listed essential needs")]);
      })),
      ...(uncertainty.individual.some(items => items.length) ? [row("uncertainties", text("Điểm cần làm rõ riêng", "Candidate-specific uncertainties"), uncertainty.individual.map(items => value(items.length ? items : ["—"])))] : []),
      ...(questions.individual.some(items => items.length) ? [row("questions", text("Câu hỏi trước khi mời", "Questions before inviting"), questions.individual.map(items => value(items.length ? items : ["—"])))] : []),
    ] },
  ];
  for (const group of groups) {
    for (const item of group.rows) {
      if (["essential", "guidance", "uncertainties"].includes(item.id)) item.preserveWhenFiltered = true;
      if (["frequency", "duration", "mode"].includes(item.id) && item.cells.some(cell => cell.missing)) item.preserveWhenFiltered = true;
    }
    // One shared missing-data line instead of repeating a placeholder for each absent field.
    const missingRows = group.rows.filter(item => item.shared && item.cells.every(cell => cell.missing));
    if (missingRows.length > 1) {
      const combined = row(`${group.id}:missing`, text("Chưa chia sẻ", "Not supplied"), mentors.map(() => ({ lines: [missingRows.map(r => r.label).join(" · ")], missing: true })));
      combined.preserveWhenFiltered = missingRows.some(r => r.preserveWhenFiltered);
      group.rows = [...group.rows.filter(item => !missingRows.includes(item)), combined];
    }
  }

  const notableDifferences: ComparisonHighlight[] = [];
  for (const need of orderedNeeds.filter(n => n.priority !== "OPTIONAL")) {
    const item = alignment.find(r => r.id === `need:${need.needId}`)!;
    if (item.shared) continue;
    const concrete = mentors.some((m, index) => linkedNeedEvidence(m, findNeed(m, need.needId) ?? need).length > 0 ||
      (m.representativePublications ?? []).some(pub => pub.relatedNeedIds.includes(need.needId)) ||
      item.cells[index]?.relationship === "LECTURER_CONFIRMED");
    if (!concrete) continue;
    const descriptions = mentors.map((m, index) => {
      const cell = item.cells[index]!;
      const terms = uniqueComparisonTerms((cell.terms ?? []).filter(term => term.relevance?.needIds.includes(need.needId)).map(term => term.text)).slice(0, 2);
      const detail = cell.relationship === "LECTURER_CONFIRMED" ? text("hỗ trợ đã xác nhận", "support confirmed")
        : cell.relationship === "RELATED_EVIDENCE" ? text("có công trình liên quan", "related academic evidence")
          : cell.relationship === "DECLARED_SUPPORT" ? (terms.length ? text(`tự khai ${terms.join(", ")}`, `declares ${terms.join(", ")}`) : text("khai báo phạm vi hỗ trợ", "declared support"))
            : text("cần xác nhận phạm vi", "scope needs confirmation");
      return `${m.fullName}: ${detail}`;
    });
    notableDifferences.push({ id: need.needId, text: text(`Nếu ưu tiên “${need.needTitle}”: ${descriptions.join("; ")}.`, `If “${need.needTitle}” is a priority: ${descriptions.join("; ")}.`), kind: "unresolved" });
    if (notableDifferences.length >= 2) break;
  }
  const conditionDifference = groups.find(g => g.id === "conditions")?.rows.find(r => !r.shared && ["availability", "frequency", "duration", "mode", "capacity"].includes(r.id));
  if (conditionDifference) {
    if (notableDifferences.length > 1) notableDifferences.pop();
    notableDifferences.push({ id: conditionDifference.id, kind: "condition", text: `${conditionDifference.label}: ${mentors.map((m, i) => `${m.fullName}: ${conditionDifference.cells[i]!.lines.join(", ")}`).join("; ")}.` });
  }
  const hasEvidence = (m: AvailableMentor) => orderedNeeds.some(n => findNeed(m, n.needId)?.relationship === "LECTURER_CONFIRMED" ||
    (m.representativePublications ?? []).some(p => p.relatedNeedIds.includes(n.needId) && p.attributionStatus === "LINKED_IDENTITY"));
  const unconfirmedNeeds = mentors.some(m => m.recommendation?.uncertainties.some(u => u.code === "PROJECT_NEEDS_UNCONFIRMED"));
  const insufficient = unconfirmedNeeds || !mentors.every(hasEvidence) || !alignment.some(r => !r.shared);
  return { groups, sharedUncertainties: uncertainty.shared, sharedQuestions: questions.shared,
    insufficient, unconfirmedNeeds, notableDifferences, differenceCount: groups.reduce((count, group) => count + group.rows.filter(r => !r.shared).length, 0),
    sharedCount: groups.reduce((count, group) => count + group.rows.filter(r => r.shared).length, 0) };
}

export function comparisonVisibleRows(group: ComparisonGroup, differencesOnly: boolean): ComparisonRow[] {
  return group.rows.filter(row => !differencesOnly || !row.shared || row.preserveWhenFiltered);
}
