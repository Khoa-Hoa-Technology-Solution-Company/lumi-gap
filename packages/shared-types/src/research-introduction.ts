/** Form instructions must never become a research objective or an AI grounding source. */
const researchInstructions = [
  "Giới thiệu vấn đề, mục tiêu và hướng nghiên cứu. Không cần một abstract hoàn chỉnh.",
  "Nhóm đang nghiên cứu vấn đề gì, mục tiêu là gì và dự kiến tiếp cận như thế nào?",
  "Introduce the research question, goal and direction. A polished abstract is not required.",
  "What is the problem, your goal and your proposed approach?",
  "Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.",
  "Briefly describe your idea. You do not need to identify a research gap or methodology yet.",
  "What topic are you interested in? What problem or question do you want to explore or solve?",
  "Bạn quan tâm chủ đề gì? Bạn muốn tìm hiểu hoặc giải quyết vấn đề, câu hỏi nào?",
  "Tại sao nhóm muốn mời giảng viên này và mong muốn được định hướng nội dung nào?",
  "Why would your group like to invite this lecturer, and what guidance are you seeking?",
  "Thưa thầy/cô, nhóm em đang nghiên cứu về... Nhóm nhận thấy chuyên môn của thầy/cô phù hợp với đề tài và mong được thầy/cô hỗ trợ về...",
  "Our team is researching… Your expertise in… fits our direction. We would appreciate support with…",
  "Nội dung muốn giảng viên xác nhận (tùy chọn)",
  "Chọn nội dung nhóm muốn xin góp ý. Giảng viên có thể xác nhận từng mục, cần trao đổi thêm hoặc ngoài phạm vi; đây chưa phải cam kết chính thức.",
  "Topics for the lecturer to confirm (optional)",
  "Select what your group would like guidance on. The lecturer can confirm each item, note what needs discussion or mark what is outside scope; this is not a formal commitment.",
  "Ví dụ: góp ý đạo đức nghiên cứu",
  "Example: research ethics feedback",
  "Chưa có mô tả chi tiết.",
  "No detailed description yet.",
];

const partialInstructionFragments = [
  /nội dung muốn giảng viên xác nhận(?:\s*\(tùy chọn\))?/giu,
  /chọn nội dung nhóm muốn xin góp ý\.?/giu,
  /giảng viên có thể xác nhận từng mục,\s*cần trao đổi thêm hoặc ngoài phạm vi(?:;\s*đây chưa phải cam kết(?: chính thức)?)?\.?/giu,
  /topics for the lecturer to confirm(?:\s*\(optional\))?/giu,
  /select what your group would like guidance on\.?/giu,
  /the lecturer can confirm each item,\s*note what needs discussion or mark what is outside scope(?:;\s*this is not a formal commitment)?\.?/giu,
  /chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu\.?/giu,
  /you do not need to identify a research gap or methodology yet\.?/giu,
  /không cần một abstract hoàn chỉnh\.?/giu,
  /a polished abstract is not required\.?/giu,
];

const normalizeInstruction = (value: string) => value.normalize("NFC").toLocaleLowerCase().replace(/\s+/gu, " ").trim();

/** Remove known application instructions from legacy context without rewriting stored records. */
export function researchContextText(value: string | null | undefined): string {
  let text = value?.normalize("NFC").trim() ?? "";
  for (const instruction of researchInstructions) {
    const escaped = instruction.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    text = text.replace(new RegExp(escaped, "giu"), "").trim();
  }
  for (const fragment of partialInstructionFragments) {
    text = text.replace(fragment, "").trim();
  }
  // Handle truncated leading/trailing copy-paste of the scope-confirmation helper text
  const normalized = normalizeInstruction(text);
  if (
    /muốn giảng viên xác nhận/.test(normalized)
    && /(?:chọn nội dung|xác nhận từng mục|ngoài phạm vi|đây chưa phải)/.test(normalized)
  ) {
    return "";
  }
  if (/^(?:placeholder|tbd|n\/?a|none|chưa xác định|chưa cung cấp|not (?:yet )?specified)[.!?]?$/iu.test(text)) return "";
  // Exact instructional phrasing, not ordinary research statements or short project ideas.
  if (/^(?:briefly describe (?:your|the) (?:research )?idea|mô tả ngắn ý tưởng (?:của bạn|bạn muốn tìm hiểu))[.!?]?$/iu.test(normalizeInstruction(text))) return "";
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** True when text consists solely of known form instructions, helper copy, or obvious placeholders. */
export function isPlaceholderOrInstructionText(value: string | null | undefined): boolean {
  const raw = value?.normalize("NFC").trim() ?? "";
  if (!raw) return false;
  return !hasMeaningfulResearchText(raw);
}

/** Reject obvious placeholders, not short research ideas or particular languages. */
export function hasMeaningfulResearchText(value: string): boolean {
  const text = researchContextText(value);
  if (!text || /^https?:\/\/\S+$/u.test(text)) return false;
  if (/^(?:test(?:ing)?|abc(?:def)?|asdf|qwerty|placeholder|n\/?a|none|tbd|xxx+|123+)(?:[\s.!?\d_-]*)$/i.test(text)) return false;
  const letters = text.toLocaleLowerCase().match(/\p{L}/gu) ?? [];
  if (new Set(letters).size < 3) return false;
  const words = text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length >= 3 && new Set(words).size === 1) return false;
  return words.length >= 2 || /\p{Script=Han}{4}/u.test(text);
}

/** Detect technical names and repeated filler without requiring academic language. */
export function isMentorDiscoveryPlaceholder(value: string): boolean {
  const text = value.normalize("NFKC").trim().toLowerCase();
  if (!text || /^(?:test|testing|demo|draft|project|dự án|thử nghiệm)[\s._-]*\d*$/u.test(text)) return true;
  if (/^(?:for test|dự án test)[\s._-]*\d*$/u.test(text)) return true;
  const compact = text.replace(/[^\p{L}\p{N}]/gu, "");
  if (!/\p{L}/u.test(compact) || /^(?:abc(?:def)?|asdf|qwerty|tbd|placeholder)$/u.test(compact)) return true;
  return /^(?:test|demo|abc|asdf|qwerty){2,}$/u.test(compact) || /^(.{1,4})\1{3,}$/u.test(compact);
}

export function isMentorDiscoveryBrief(value: string): boolean {
  return value.trim().length >= 10 && !isMentorDiscoveryPlaceholder(value) && hasMeaningfulResearchText(value);
}

export const mentorRoleLabelKeys = { UNASSIGNED: "Mentor", PRIMARY: "Mentor", SECONDARY: "Mentor" } as const;
