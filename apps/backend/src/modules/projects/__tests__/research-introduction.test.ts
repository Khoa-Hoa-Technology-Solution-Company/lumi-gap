import { describe, expect, it } from "vitest";
import { hasMeaningfulResearchText, isMentorDiscoveryBrief, isMentorDiscoveryPlaceholder, isPlaceholderOrInstructionText, researchContextText } from "@trend/shared-types";
describe("research introductions", () => {
  it.each(["12", "For Test 2", "demo-42", "abcabcabcabc", "test demo test demo"])("detects an incidental title or filler: %s", text => {
    expect(isMentorDiscoveryPlaceholder(text)).toBe(true);
    expect(isMentorDiscoveryBrief(text)).toBe(false);
  });
  it("accepts a beginner introduction with no topic or defined needs", () => {
    expect(isMentorDiscoveryBrief("Nhóm em chưa có đề tài và mong được chỉ cách bắt đầu.")).toBe(true);
  });

  it.each(["Study clinical AI.", "Nhờ thầy góp ý phương pháp.", "NLP cho y tế", "癌症治疗研究", "Compare two methods of evaluating medical images."])("accepts concise meaningful content: %s", text => {
    expect(hasMeaningfulResearchText(text)).toBe(true);
    expect(isPlaceholderOrInstructionText(text)).toBe(false);
  });
  it.each([
    "",
    "    ",
    "123456",
    "11111111111111111111111111",
    "!!!!!!!!!!",
    "test",
    "aaaaaaaaaaa",
    "test test test test",
    "https://example.com",
    "Giới thiệu vấn đề, mục tiêu và hướng nghiên cứu. Không cần một abstract hoàn chỉnh.",
    "Introduce the research question, goal and direction. A polished abstract is not required.",
    "Thưa thầy/cô, nhóm em đang nghiên cứu về... Nhóm nhận thấy chuyên môn của thầy/cô phù hợp với đề tài và mong được thầy/cô hỗ trợ về...",
    "Our team is researching… Your expertise in… fits our direction. We would appreciate support with…",
    "Nội dung muốn giảng viên xác nhận (tùy chọn)\nChọn nội dung nhóm muốn xin góp ý. Giảng viên có thể xác nhận từng mục, cần trao đổi thêm hoặc ngoài phạm vi; đây chưa phải cam kết chính thức.",
    "ung muốn giảng viên xác nhận (tùy chọn)\nChọn nội dung nhóm muốn xin góp ý. Giảng viên có thể xác nhận từng mục, cần trao đổi thêm hoặc ngoài phạm vi; đây chưa phải c",
    "Topics for the lecturer to confirm (optional)\nSelect what your group would like guidance on. The lecturer can confirm each item, note what needs discussion or mark what is outside scope; this is not a formal commitment.",
  ])("rejects an obvious empty/placeholder/instruction input: %s", text => {
    expect(hasMeaningfulResearchText(text)).toBe(false);
    if (text.trim()) expect(isPlaceholderOrInstructionText(text)).toBe(true);
  });
});

it.each(["Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.", "Briefly describe your idea. You do not need to identify a research gap or methodology yet."])("excludes application instructions at the shared input/context boundary: %s", instruction => {
  expect(hasMeaningfulResearchText(instruction)).toBe(false);
  expect(researchContextText(instruction)).toBe("");
  expect(researchContextText(`Study water quality.\n${instruction}`)).toBe("Study water quality.");
  expect(hasMeaningfulResearchText("Compare how students describe their research ideas.")).toBe(true);
});
