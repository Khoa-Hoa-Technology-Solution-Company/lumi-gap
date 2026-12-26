import type { ManuscriptAttributionCheckView } from "@trend/shared-types";
import { useI18n } from "@/i18n";

export function AttributionTiming({ check }: { check: ManuscriptAttributionCheckView }) {
  const { language } = useI18n();
  if (!check.checkId || check.sealed || check.readyForInternalSubmission) return null;
  const vi = language === "vi";
  const format = (iso: string) => new Date(iso).toLocaleString(vi ? "vi-VN" : "en-GB", { dateStyle: "short", timeStyle: "short" });
  const latest = new Map((check.decisions ?? []).map(d => [d.userId, d.decision]));
  const names = (ids: string[]) => ids.map(id =>
    check.detectedContributors.find(c => c.userId === id)?.name ??
    check.omittedContributors.find(c => c.userId === id)?.name ??
    (vi ? "Người đóng góp" : "Contributor")).join(", ");
  const waiting = [...(check.pendingAuthorIds ?? []), ...(check.pendingAcknowledgementIds ?? []), ...(check.requiredReleaseIds ?? [])]
    .some(id => !latest.has(id));
  const due = waiting && check.responseDueAt;
  const overdue = due && Date.parse(due) <= Date.now();
  const omitted = check.pendingOmissionIds ?? [];
  const required = check.requiredReleaseIds ?? [];
  if (!due && !required.length && !omitted.length) return null;
  return (
    <div className="space-y-1 break-words text-xs leading-5 text-muted-foreground">
      {required.length > 0 && <p>{vi
        ? `Cần xác nhận cách ghi nhận đóng góp của ${names(required)}.`
        : `Attribution changes need approval from ${names(required)}.`}</p>}
      {omitted.length > 0 && check.omissionReviewUntil && <p>{vi
        ? `Chờ ${names(omitted)} xem lý do không ghi tên đến ${format(check.omissionReviewUntil)} (có thể tiếp tục ngay nếu họ đồng ý).`
        : `Allow ${names(omitted)} until ${format(check.omissionReviewUntil)} to review their omission (ends early upon agreement).`}</p>}
      {due && <p><span className="font-medium text-foreground">{overdue
        ? (vi ? "Đã quá hạn phản hồi" : "Response overdue")
        : (vi ? "Hạn phản hồi dự kiến" : "Requested response by")} · {format(due)}</span>{" "}
        {overdue
          ? (vi ? "Hãy liên hệ trực tiếp với người chưa trả lời. Im lặng không được tính là đồng ý." : "Contact those who have not replied. Silence does not count as approval.")
          : (vi ? "Hệ thống nhắc sau 3 và 6 ngày." : "Automatic reminders after 3 and 6 days.")}</p>}
    </div>
  );
}
