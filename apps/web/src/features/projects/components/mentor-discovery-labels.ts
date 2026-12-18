import type { MentorResearchStage, ResearchSupportType } from "@trend/shared-types";

export const mentorStageLabels: Record<MentorResearchStage, { vi: string; en: string }> = {
  DISCOVERY: { vi: "Khám phá đề tài", en: "Exploring a topic" },
  DESIGN: { vi: "Thiết kế nghiên cứu", en: "Designing the study" },
  EXTRACTION: { vi: "Đang thực hiện nghiên cứu", en: "We are doing the research" },
  WRITING: { vi: "Đang viết hoặc hoàn thiện bài", en: "We are writing or finalizing the paper" },
};

export const mentorNeedsLabels: Record<ResearchSupportType, { vi: string; en: string }> = {
  RESEARCH_DIRECTION: { vi: "Giúp nhóm chọn hoặc làm rõ đề tài", en: "Choose or clarify a topic" },
  LITERATURE_REVIEW: { vi: "Giúp nhóm tìm và hiểu tài liệu", en: "Find and understand research papers" },
  RESEARCH_METHODOLOGY: { vi: "Hướng dẫn cách thực hiện nghiên cứu", en: "Plan how to carry out the research" },
  DATA_ANALYSIS: { vi: "Hỗ trợ phân tích dữ liệu và kết quả", en: "Analyze data and results" },
  ACADEMIC_WRITING: { vi: "Góp ý và hoàn thiện bài nghiên cứu", en: "Improve and finalize the paper" },
  RESEARCH_GAP_VALIDATION: { vi: "Kiểm tra đề tài còn gì chưa được nghiên cứu", en: "Check what the literature has left open" },
  EXPERIMENT_DESIGN: { vi: "Thiết kế thí nghiệm", en: "Design an experiment" },
  SOFTWARE_TECHNICAL_GUIDANCE: { vi: "Hướng dẫn phát triển phần mềm", en: "Get software development guidance" },
};

export const suggestedMentorNeeds: Record<MentorResearchStage, ResearchSupportType[]> = {
  DISCOVERY: ["RESEARCH_DIRECTION", "LITERATURE_REVIEW"],
  DESIGN: ["RESEARCH_DIRECTION", "RESEARCH_METHODOLOGY"],
  EXTRACTION: ["RESEARCH_METHODOLOGY", "DATA_ANALYSIS"],
  WRITING: ["ACADEMIC_WRITING", "DATA_ANALYSIS"],
};
