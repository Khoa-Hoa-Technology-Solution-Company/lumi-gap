import type { Prisma } from "../../src/generated/prisma/client.js";

export async function ensureQaReviewTemplate(
  tx: Prisma.TransactionClient,
  input: { templateId: string; versionId: string; name: string; publishedAt: Date; id: (key: string) => string },
) {
  if (await tx.reviewTemplateVersion.findUnique({ where: { id: input.versionId } })) return;
  await tx.reviewTemplate.create({ data: {
    id: input.templateId, name: input.name, submissionType: "RESEARCH_PAPER", artifactType: "RESEARCH_PAPER",
    source: "SYSTEM", status: "DRAFT", active: true,
  } });
  await tx.reviewTemplateVersion.create({ data: {
    id: input.versionId, templateId: input.templateId, versionNumber: 1,
    reviewMode: "RUBRIC_ASSESSMENT", status: "DRAFT",
    description: "Rubric kiểm thử local với 4 tiêu chí, trọng số tổng 100 và thang điểm 1–5.",
    guidelines: ["Đây là bản thảo và dữ liệu giả lập để kiểm thử.", "Đánh giá dựa trên nội dung và bằng chứng có trong phiên bản được giao."],
  } });
  const criteria = [
    ["research_question", "Câu hỏi nghiên cứu", "Câu hỏi rõ ràng, có phạm vi và có thể kiểm chứng."],
    ["methodology", "Phương pháp và khả năng tái lập", "Thiết kế, dữ liệu và quy trình được mô tả đủ để kiểm chứng."],
    ["evidence", "Bằng chứng và lập luận", "Kết luận được hỗ trợ bằng dữ liệu và có nêu giới hạn."],
    ["presentation", "Trình bày học thuật", "Bố cục, ngôn ngữ và trích dẫn nhất quán, dễ theo dõi."],
  ] as const;
  const labels = ["Không đạt", "Cần sửa nhiều", "Đạt cơ bản", "Tốt", "Rất tốt"];
  for (const [order, [key, title, description]] of criteria.entries()) {
    const criterionId = input.id(`criterion:${input.versionId}:${key}`);
    await tx.reviewCriterion.create({ data: {
      id: criterionId, templateId: input.templateId, versionId: input.versionId,
      key, label: title, description, weight: 25, order: order + 1, required: true,
    } });
    await tx.reviewCriterionLevel.createMany({ data: labels.map((label, i) => ({
      id: input.id(`level:${criterionId}:${i + 1}`), criterionId, label, score: i + 1, position: i + 1,
      description: `${title}: ${label.toLowerCase()}. ${description}`,
    })) });
  }
  await tx.reviewTemplateVersion.update({ where: { id: input.versionId }, data: { status: "PUBLISHED", publishedAt: input.publishedAt } });
  await tx.reviewTemplate.update({ where: { id: input.templateId }, data: { status: "PUBLISHED", activeVersionId: input.versionId } });
}
