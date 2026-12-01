import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Flag, MoreHorizontal } from "lucide-react";
import type { AcademicReportInput, AcademicReportCategory } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { academicSafetyApi } from "../api/academic-safety.api";

export const academicCategoryLabels: Record<AcademicReportCategory, [string, string]> = {
  IMPERSONATION: ["Giả mạo danh tính", "Impersonation"], FALSE_LECTURER_POSITION: ["Thông tin vị trí giảng viên sai", "False Lecturer position"], INCORRECT_AFFILIATION: ["Thông tin học tập / công tác sai", "Incorrect affiliation"], FRAUDULENT_CREDENTIALS: ["Nghi vấn minh chứng giả", "Suspected fraudulent credentials"], MISATTRIBUTED_OUTPUTS: ["Công trình ghi nhận sai tác giả", "Misattributed research outputs"], OTHER: ["Thông tin hồ sơ gây hiểu nhầm khác", "Other misleading profile information"],
};
export const safetyControl = "w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm";
export const evidenceLines = (value: string) => value.split("\n").map(s => s.trim()).filter(Boolean);
export function ProfileReportMenu({ targetUserId, targetName, claimRecordId }: { targetUserId: string; targetName?: string; claimRecordId?: string }) {
  const user = useAuthStore(s => s.user);
  if (!user || user.id === targetUserId || !user.emailVerifiedAt || user.accountStatus && user.accountStatus !== "ACTIVE") return null;
  return <EligibleProfileReportMenu targetUserId={targetUserId} targetName={targetName} claimRecordId={claimRecordId} />;
}
function EligibleProfileReportMenu({ targetUserId, targetName, claimRecordId }: { targetUserId: string; targetName?: string; claimRecordId?: string }) {
  const { language } = useI18n();
  const L = (vi: string, en: string) => language === "vi" ? vi : en;
  const [open, setOpen] = useState(false), [category, setCategory] = useState<AcademicReportCategory>("OTHER"), [description, setDescription] = useState(""), [links, setLinks] = useState("");
  const report = useMutation({ mutationFn: academicSafetyApi.report });
  const submit = () => {
    const claimScope: AcademicReportInput["claimScope"] = claimRecordId ? "OUTPUT" : category === "FALSE_LECTURER_POSITION" || category === "FRAUDULENT_CREDENTIALS" ? "POSITION" : category === "INCORRECT_AFFILIATION" ? "AFFILIATION" : "PROFILE";
    report.mutate({ targetUserId, category, claimScope, claimRecordId, description, evidenceLinks: evidenceLines(links) });
  };
  return <div onClick={e => e.stopPropagation()}>
    <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={L("Tùy chọn hồ sơ", "Profile options")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" data-no-i18n><DropdownMenuItem onSelect={() => { report.reset(); setOpen(true); }}><Flag className="h-4 w-4" />{L("Báo cáo hồ sơ", "Report profile")}</DropdownMenuItem><DropdownMenuItem asChild><Link to="/profile-reports">{L("Báo cáo của tôi", "My reports")}</Link></DropdownMenuItem></DropdownMenuContent></DropdownMenu>
    <Dialog open={open} onOpenChange={value => { if (!report.isPending) setOpen(value); }}><DialogContent data-no-i18n className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"><DialogTitle>{L("Báo cáo hồ sơ", "Report profile")}</DialogTitle><DialogDescription>{targetName ? `${targetName}. ` : ""}{L("Báo cáo được xem xét riêng tư. Số lượt báo cáo không tự làm mất quyền của người dùng.", "Reports are reviewed privately. Report counts never automatically restrict a profile.")}</DialogDescription>
      {report.isSuccess ? <div role="status" className="space-y-3"><p>{L("Đã nhận báo cáo. Bạn có thể theo dõi tiến độ và kết quả tại đây.", "Report received. Track progress and the outcome here.")}</p><Button asChild><Link to={`/profile-reports?case=${report.data.id}`} onClick={() => setOpen(false)}>{L("Báo cáo của tôi", "My reports")}</Link></Button></div> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); submit(); }}>
        <label className="block space-y-1 text-sm"><span>{L("Vấn đề cần xem xét", "Concern")}</span><select className={safetyControl} value={category} onChange={e => setCategory(e.target.value as AcademicReportCategory)}>{Object.entries(academicCategoryLabels).map(([key, labels]) => <option key={key} value={key}>{labels[language === "vi" ? 0 : 1]}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span>{L("Nội dung cụ thể và căn cứ", "Specific concern and supporting context")}</span><textarea required minLength={20} maxLength={3000} rows={4} className={safetyControl} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label className="block space-y-1 text-sm"><span>{L("Liên kết minh chứng công khai (tùy chọn, tối đa 3)", "Public evidence links (optional, up to 3)")}</span><textarea rows={2} className={safetyControl} value={links} maxLength={3000} onChange={e => setLinks(e.target.value)} placeholder={L("Mỗi dòng một URL HTTPS. Không gửi tài liệu riêng tư của người khác.", "One HTTPS URL per line. Do not share others' private documents.")} /></label>
        {report.isError ? <p role="alert" className="text-sm text-destructive">{(report.error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ?? L("Chưa gửi được. Kiểm tra nội dung và thử lại.", "Could not submit. Check your input and try again.")}</p> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={report.isPending}>{L("Hủy", "Cancel")}</Button><Button disabled={report.isPending || description.trim().length < 20 || evidenceLines(links).length > 3}>{L("Gửi báo cáo", "Submit report")}</Button></div>
      </form>}
    </DialogContent></Dialog>
  </div>;
}
