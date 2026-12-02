import { researchContextText } from "@trend/shared-types";
import type { AvailableMentor, LecturerMatchEvidence, MentorEvidenceItem, MentorNeedCoverageItem } from "@trend/shared-types";
import { comparisonTermKey, uniqueComparisonTerms } from "./mentor-comparison-relevance";
import { deduplicateStrings, normalizeEvidenceDisplay } from "./mentor-recommendation-helpers";

type Translation = [string, string];
interface TaskGuide { stage: Translation; task: Translation }
const guides: Record<MentorNeedCoverageItem["category"], TaskGuide> = {
  DOMAIN_EXPERTISE: { stage: ["Xác định vấn đề", "Problem definition"], task: ["thu hẹp câu hỏi nghiên cứu và chọn khái niệm, tài liệu nền cần đọc", "narrow the research question and identify foundational concepts and reading"] },
  RESEARCH_STAGE: { stage: ["Xác định vấn đề", "Problem definition"], task: ["chọn mục tiêu khả thi và chia đề tài thành các mốc có sản phẩm cụ thể", "set feasible objectives and milestones with concrete deliverables"] },
  RESEARCH_METHOD: { stage: ["Phương pháp", "Methodology"], task: ["so sánh cách nghiên cứu, giải thích lý do chọn và lập quy trình có thể kiểm tra lại", "compare study approaches, justify a choice and write a reproducible procedure"] },
  TECHNICAL_EXPERTISE: { stage: ["Triển khai nghiên cứu", "Research implementation"], task: ["chọn cách triển khai, kiểm tra dữ liệu đầu vào và xác định giới hạn kỹ thuật", "choose an implementation, check input data and identify technical limitations"] },
  EVALUATION: { stage: ["Thực nghiệm", "Experiments"], task: ["chọn phương án đối chứng, chỉ số đo và cách kiểm tra kết quả có đáng tin hay không", "choose baselines, measurements and checks for reliable results"] },
  ACADEMIC_WRITING: { stage: ["Viết bản thảo", "Manuscript writing"], task: ["sắp xếp lập luận, trình bày kết quả và phân biệt đóng góp với giới hạn của nghiên cứu", "structure the argument, present results and distinguish contributions from limitations"] },
  OTHER: { stage: ["Làm rõ phạm vi", "Scope discussion"], task: ["xác định sản phẩm cần góp ý và mức phản hồi phù hợp với nhu cầu này", "identify the deliverable and feedback needed for this requirement"] },
};

/** Educational definitions, never claims about a lecturer's experience or commitments. */
const terminology: Array<{ aliases: string[]; meaning: Translation; guide?: TaskGuide }> = [
  { aliases: ["Systematic Review", "systematic literature review", "Literature Review", "LITERATURE_REVIEW", "Tổng quan tài liệu"], meaning: ["Tổng quan tài liệu là tìm, chọn và tổng hợp bài báo theo tiêu chí rõ ràng; tổng quan hệ thống cần ghi lại quy trình để người khác kiểm tra.", "A literature review finds, selects and synthesizes papers using explicit criteria; a systematic review records the process so others can check it."], guide: { stage: ["Tổng quan tài liệu", "Literature review"], task: ["lập câu tìm kiếm, tiêu chí chọn bài và bảng tổng hợp kết quả từ các bài đã đọc", "draft search queries, screening criteria and an evidence table"] } },
  { aliases: ["Research Gap", "RESEARCH_GAP_VALIDATION", "Xác thực khoảng trống nghiên cứu"], meaning: ["Khoảng trống nghiên cứu là câu hỏi còn chưa được giải quyết đủ rõ trong nhiều công trình, không chỉ là hạn chế của một bài.", "A research gap is an unresolved question across the literature, rather than just a limitation of one paper."], guide: { stage: ["Tổng quan tài liệu", "Literature review"], task: ["đối chiếu các bài đã đọc để giải thích câu hỏi nào còn bỏ ngỏ và vì sao cần nghiên cứu tiếp", "compare papers to explain which question remains open and why it matters"] } },
  { aliases: ["Experimental Design", "EXPERIMENT_DESIGN", "Thiết kế thực nghiệm"], meaning: ["Thiết kế thực nghiệm là chọn điều kiện, đối chứng và cách đo để kiểm tra một giả thuyết công bằng.", "Experimental design chooses conditions, baselines and measurements to test a hypothesis fairly."], guide: guides.EVALUATION },
  { aliases: ["Data Analysis", "DATA_ANALYSIS", "Phân tích dữ liệu", "Statistics", "Statistical Analysis"], meaning: ["Phân tích dữ liệu và thống kê giúp kiểm tra chất lượng dữ liệu, tìm xu hướng và đánh giá mức chắc chắn của kết quả.", "Data analysis and statistics check data quality, reveal patterns and assess uncertainty in results."], guide: { stage: ["Phân tích dữ liệu", "Data analysis"], task: ["kiểm tra dữ liệu thiếu, chọn phép phân tích và giải thích kết quả cùng giới hạn của chúng", "check missing data, choose an analysis and interpret results with their limitations"] } },
  { aliases: ["Machine Learning", "Học máy"], meaning: ["Học máy dùng ví dụ dữ liệu để học cách dự đoán; nhóm cần tách dữ liệu huấn luyện và đánh giá để tránh kết quả quá lạc quan.", "Machine learning learns predictions from examples; training and evaluation data must be separated to avoid optimistic results."] },
  { aliases: ["Data Science", "Khoa học dữ liệu"], meaning: ["Khoa học dữ liệu kết hợp chuẩn bị dữ liệu và phân tích để trả lời một câu hỏi; cần làm rõ dữ liệu nào thực sự đo được điều nhóm quan tâm.", "Data science combines data preparation and analysis to answer a question; clarify whether the data measures what your team wants to study."] },
  { aliases: ["Natural Language Processing", "NLP"], meaning: ["Xử lý ngôn ngữ tự nhiên là xử lý văn bản bằng máy, chẳng hạn tìm thông tin, phân loại hoặc rút trích nội dung từ tài liệu.", "Natural language processing handles text computationally, for example finding information, classifying or extracting content from documents."] },
  { aliases: ["Large Language Models", "LLM", "LLMs"], meaning: ["Mô hình ngôn ngữ lớn tạo hoặc xử lý văn bản; đầu ra có thể sai nên nhóm cần nguồn đối chiếu và cách đánh giá riêng.", "Large language models generate or process text; outputs can be wrong, so your team needs reference sources and an evaluation plan."] },
  { aliases: ["Information Retrieval", "Truy xuất thông tin"], meaning: ["Truy xuất thông tin là tìm tài liệu phù hợp với một câu hỏi; cần kiểm tra cả kết quả tìm được lẫn tài liệu quan trọng bị bỏ sót.", "Information retrieval finds documents for a question; check both retrieved results and important documents that were missed."] },
  { aliases: ["ACADEMIC_WRITING", "Academic Writing", "Viết học thuật & bản thảo"], meaning: ["Viết học thuật là trình bày câu hỏi, cách làm và kết quả bằng lập luận có dẫn nguồn, thay vì chỉ mô tả sản phẩm.", "Academic writing presents the question, method and results as an evidence-backed argument rather than just describing a product."], guide: guides.ACADEMIC_WRITING },
];

export function assessmentLinkedEvidence(need: MentorNeedCoverageItem, evidence: MentorEvidenceItem[]) {
  return evidence.filter(e => e.relatedNeedIds.includes(need.needId) && need.evidenceIds.includes(e.id)).map(e => {
    const match = e.needMatches?.find(item => item.needId === need.needId);
    const sources = { TITLE: "PUBLICATION_TITLE", METADATA: "PUBLICATION_TOPIC", ABSTRACT: "PUBLICATION_ABSTRACT", FULLTEXT_EXCERPT: "PUBLICATION_FULLTEXT_EXCERPT" } as const;
    return match ? { ...e, source: sources[match.scope], scope: match.scope, excerpt: match.excerpt } : e;
  });
}

export function buildMentorAssessment(mentor: AvailableMentor, detail: LecturerMatchEvidence | undefined, isVi: boolean) {
  const text = (pair: Translation) => pair[isVi ? 0 : 1];
  const rec = detail?.recommendation ?? mentor.recommendation;
  const evidence = detail?.evidenceItems ?? mentor.recommendationEvidence ?? [];
  const ordered = [...(rec?.needs ?? [])].sort((a, b) => ({ ESSENTIAL: 0, IMPORTANT: 1, OPTIONAL: 2 }[a.priority] - { ESSENTIAL: 0, IMPORTANT: 1, OPTIONAL: 2 }[b.priority]));
  const rows = ordered.map(need => {
    const linked = assessmentLinkedEvidence(need, evidence);
    // Do not extract expertise from a paper title, free prose or unlinked profile fields.
    const declarations = linked.filter(e => ["PROFILE_DECLARATION", "APPLICATION_DECLARATION", "MENTORING_PREFERENCE", "LECTURER_CONFIRMED_SCOPE"].includes(e.source));
    const declaredTerms = uniqueComparisonTerms(declarations.flatMap(e => e.matches?.map(match => match.sourceValue) ?? [normalizeEvidenceDisplay(e, isVi).label, ...e.detail.split(/[,;·|\n]/)]));
    const publicationTerms = linked.filter(ev => ev.source.startsWith("PUBLICATION_")).flatMap(ev =>
      ev.needMatches?.find(match => match.needId === need.needId)?.matchedTerms
      ?? (detail?.publications ?? []).filter(pub => pub.title === ev.label && pub.relatedNeedIds?.includes(need.needId)).flatMap(pub => pub.matchedTerms));
    const terms = uniqueComparisonTerms([...declaredTerms, ...publicationTerms]);
    const profileTerms = [...(mentor.expertiseAreas ?? []), ...(mentor.researchSpecializations ?? []), ...(mentor.researchMethods ?? []), ...(mentor.skills ?? []), ...(mentor.researchInterests ?? [])];
    const definitions = terminology.filter(entry => entry.aliases.some(alias => terms.some(term => comparisonTermKey(term) === comparisonTermKey(alias))));
    const relevantTerms = uniqueComparisonTerms(terms.filter(term =>
      definitions.some(entry => entry.aliases.some(alias => comparisonTermKey(alias) === comparisonTermKey(term))) ||
      profileTerms.some(profileTerm => comparisonTermKey(profileTerm) === comparisonTermKey(term)) || publicationTerms.includes(term)));
    const unexplainedTerms = relevantTerms.filter(term => !definitions.some(entry => entry.aliases.some(alias => comparisonTermKey(alias) === comparisonTermKey(term))));
    // Stage hints describe the proposed task, not inferred lecturer competence.
    const specificGuides = definitions.flatMap(entry => entry.guide ? [entry.guide] : []);
    const tasks = specificGuides.length ? specificGuides : [guides[need.category]];
    const broadOnly = linked.length > 0 && linked.every(ev => ev.matches?.length && ev.matches.every(match => match.specificity === "BROAD_DOMAIN"));
    const supported = need.relationship === "LECTURER_CONFIRMED" ||
      (["RELATED_EVIDENCE", "DECLARED_SUPPORT"].includes(need.relationship) && linked.length > 0 && !broadOnly);
    const hasPublications = linked.some(e => e.source.startsWith("PUBLICATION_"));
    const specificTerms = terms.filter(term => definitions.some(entry => entry.aliases.some(alias => comparisonTermKey(alias) === comparisonTermKey(term))) || profileTerms.some(profileTerm => comparisonTermKey(profileTerm) === comparisonTermKey(term)));
    const basis = [
      ...(need.relationship === "LECTURER_CONFIRMED" ? [isVi ? "Giảng viên xác nhận nhu cầu này" : "Lecturer confirmed this need"] : []),
      ...(hasPublications ? [isVi ? "Công trình liên quan" : "Related publication"] : []),
      ...(linked.some(e => ["PROFILE_DECLARATION", "APPLICATION_DECLARATION"].includes(e.source)) ? [isVi ? "Chuyên môn tự khai" : "Declared expertise"] : []),
      ...(linked.some(e => e.source === "MENTORING_PREFERENCE") ? [isVi ? "Phạm vi hướng dẫn tự khai" : "Declared mentoring scope"] : []),
    ];
    return {
      need, linked, supported, basis,
      broadOnly,
      supportRequest: researchContextText(detail?.assessmentContext?.needs.find(item => item.id === need.needId)?.description),
      relevance: broadOnly
        ? (isVi ? `Có giao thoa lĩnh vực ở ${declaredTerms.join(", ")}; chưa xác lập chuyên môn cho công việc cụ thể này.` : `Domain overlap in ${declaredTerms.join(", ")}; expertise for this specific task is not established.`)
        : supported ? (isVi ? `${basis.join(" · ")}. Có thể trao đổi cách áp dụng vào nhu cầu này.` : `${basis.join(" · ")}. Discuss how it may apply to this need.`)
        : (isVi ? "Chưa có căn cứ trực tiếp; hãy hỏi về sản phẩm nhóm cần được góp ý." : "No direct evidence; ask about the deliverable your team needs reviewed."),
      terms: relevantTerms,
      definitions: [...definitions.map(entry => text(entry.meaning)), ...unexplainedTerms.map(term => isVi
        ? `“${term}” chưa mô tả rõ công việc cụ thể trong dữ liệu này. Hãy hỏi thuật ngữ đó áp dụng vào bước nào của đề tài và nhóm cần chuẩn bị sản phẩm gì để xin góp ý.`
        : `“${term}” does not specify a concrete task in these records. Ask which step of your project it applies to and what deliverable to prepare for feedback.`)],
      tasks: tasks.map(guide => ({ stage: text(guide.stage), text: `${isVi ? "Có thể đề nghị góp ý cách " : "You could request feedback on how to "}${text(guide.task)}.` })),
      question: need.relationship === "LECTURER_CONFIRMED"
        ? (isVi ? `Với “${need.needTitle}”, nhóm cần chuẩn bị sản phẩm nào và thống nhất mốc phản hồi ra sao trong phạm vi đã xác nhận?` : `For “${need.needTitle}”, which deliverables and feedback dates should we agree within the confirmed scope?`)
        : hasPublications
          ? (isVi ? `Công trình liên quan gợi mở cách làm nào cho “${need.needTitle}”, và phần nào thầy/cô có thể góp ý cho nhóm?` : `Which approach from the related publication could inform “${need.needTitle}”, and which parts could you advise on?`)
          : specificTerms.length && supported
            ? (isVi ? `Với chuyên môn/phạm vi tự khai về ${specificTerms.slice(0, 2).join(", ")}, thầy/cô có thể góp ý sản phẩm nào cho “${need.needTitle}”?` : `Given your declared expertise/scope in ${specificTerms.slice(0, 2).join(", ")}, which deliverable could you advise on for “${need.needTitle}”?`)
            : (isVi ? `Với “${need.needTitle}”, thầy/cô có thể góp ý sản phẩm cụ thể nào, phần nào cần trao đổi thêm hoặc nằm ngoài phạm vi?` : `For “${need.needTitle}”, which deliverable could you advise on, and which parts need discussion or fall outside your scope?`),
    };
  });
  const opportunities = rows.filter(row => row.supported);
  const unresolved = rows.filter(row => !row.supported);
  const unconfirmed = rec?.uncertainties.some(u => u.code === "PROJECT_NEEDS_UNCONFIRMED") ?? false;
  const clarify = deduplicateStrings((rec?.uncertainties ?? []).filter(u => ["PROJECT_NEEDS_UNCONFIRMED", "PROJECT_METHODOLOGY_UNSPECIFIED"].includes(u.code)).map(u => u.code === "PROJECT_NEEDS_UNCONFIRMED"
    ? (isVi ? "Nhóm cần xác nhận nhu cầu nào thật sự thiết yếu trước khi thống nhất phạm vi hướng dẫn." : "Confirm which needs are essential before agreeing a mentoring scope.")
    : (isVi ? "Nhóm chưa xác định phương pháp nghiên cứu. Hãy chuẩn bị câu hỏi, dữ liệu dự kiến và cách kiểm chứng kết quả để trao đổi." : "The research method is not defined. Prepare your question, expected data and a way to check results for discussion.")));
  const uncertainties = deduplicateStrings((rec?.uncertainties ?? []).filter(u => !["NO_LINKED_PUBLICATIONS", "PROJECT_NEEDS_UNCONFIRMED", "PROJECT_METHODOLOGY_UNSPECIFIED"].includes(u.code)).map(u => u.message));
  const headline = opportunities.length
    ? (isVi ? `Có căn cứ liên quan đến “${opportunities[0]!.need.needTitle}”. ${unresolved.some(r => r.need.priority === "ESSENTIAL") ? "Một số nhu cầu thiết yếu vẫn chưa có căn cứ trực tiếp." : "Phạm vi chưa được giảng viên xác nhận vẫn cần làm rõ."}` : `Available evidence relates to “${opportunities[0]!.need.needTitle}”. ${unresolved.some(r => r.need.priority === "ESSENTIAL") ? "Some essential needs still lack direct evidence." : "Any scope not confirmed by the lecturer remains uncertain."}`)
    : (isVi ? "Chưa đủ căn cứ trực tiếp để đối chiếu các nhu cầu. Thiếu dữ liệu không có nghĩa giảng viên thiếu năng lực." : "Direct evidence is insufficient to assess these needs. Missing data does not indicate insufficient competence.");
  return { rec, evidence, rows, opportunities, unresolved, unconfirmed, clarify, uncertainties, headline };
}
