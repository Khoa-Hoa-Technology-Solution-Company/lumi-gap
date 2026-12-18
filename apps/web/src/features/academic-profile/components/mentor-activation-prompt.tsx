import { Link } from "react-router-dom";
import { HandHeart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

/** Navigation only: a request exists only after submitting the existing Lecturer verification form. */
export function MentorActivationPrompt({ status }: { status: string }) {
  const { language } = useI18n(), vi = language === "vi";
  const pending = status === "PENDING", supplement = status === "NEEDS_MORE_INFORMATION";
  const action = pending ? (vi ? "Theo dõi đăng ký Mentor" : "Track Mentor activation")
    : supplement ? (vi ? "Bổ sung xác minh" : "Supplement verification")
    : status === "REJECTED" ? (vi ? "Đăng ký lại Mentor" : "Reapply for mentoring")
    : ["INVALIDATED", "EXPIRED"].includes(status) ? (vi ? "Xác minh lại để làm Mentor" : "Reverify for mentoring")
    : (vi ? "Đăng ký trở thành Mentor" : "Become a Mentor");
  return <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6" data-no-i18n>
    <div className="flex min-w-0 items-start gap-3"><HandHeart className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><div>
      <h3 className="text-sm font-semibold">{vi ? "Trở thành giảng viên hướng dẫn" : "Become a research mentor"}</h3>
      <p className="mt-1 max-w-prose text-xs leading-5 text-muted-foreground">{pending ? (vi ? "Đang chờ quản trị viên xác minh vị trí giảng viên. Bạn vẫn dùng các tính năng nghiên cứu và cộng tác bình thường." : "Your Lecturer position is under review. Ordinary research and collaboration remain available.") : supplement ? (vi ? "Xem phản hồi và bổ sung vào yêu cầu xác minh hiện có." : "Read the feedback and supplement your existing verification request.") : (vi ? "Chỉ cần xác minh vị trí giảng viên khi muốn hướng dẫn chính thức hoặc dùng quyền học thuật dành riêng cho giảng viên. Sau khi được duyệt, bạn tự thiết lập việc nhận nhóm." : "Verify your Lecturer position when requesting formal mentoring or protected Lecturer capabilities. After approval, configure whether to accept new teams.")}</p>
    </div></div>
    <Button asChild size="sm" variant="outline" className="h-auto min-h-9 shrink-0 self-start whitespace-normal text-left sm:self-center"><Link to="/settings/verification/lecturer">{action}</Link></Button>
  </div>;
}
