import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminOrcidRecoveryView, OrcidRecoveryReviewInput } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { confirmAction } from "@/services/confirmation";
import { academicProfileApi } from "@/features/academic-profile/api/academic-profile.api";
import { orcidRecoveryEvent, orcidRecoveryStatus } from "@/features/academic-profile/orcid-recovery";

function ReviewRequest({ row }: { row: AdminOrcidRecoveryView }) {
  const { language } = useI18n(), vi = language === "vi", cache = useQueryClient();
  const [ownership, setOwnership] = useState(false), [reference, setReference] = useState("");
  const [basis, setBasis] = useState<OrcidRecoveryReviewInput["verificationBasis"]>();
  const mutation = useMutation({ mutationFn: (decision: "APPROVE" | "REJECT") => academicProfileApi.reviewOrcidRecovery(row.id, {
    decision, expectedVersion: row.version, reasonCode: decision === "APPROVE" ? "OWNERSHIP_VERIFIED" : "INSUFFICIENT_EVIDENCE",
    ownershipVerified: ownership, ...(basis ? { verificationBasis: basis } : {}), ...(reference.trim() ? { verificationReference: reference.trim() } : {}),
  }), onSuccess: () => cache.invalidateQueries({ queryKey: ["admin", "orcid-recovery"] }) });
  const decide = async (decision: "APPROVE" | "REJECT") => {
    if (await confirmAction({ kind: decision === "APPROVE" ? "approve" : "reject", description: vi ? "Quyết định này sẽ được ghi vào lịch sử hỗ trợ. Duyệt chỉ cho phép bước xác thực ORCID mới; chưa chuyển liên kết hoặc dữ liệu học thuật." : "This decision will be audited. Approval permits a fresh ORCID authentication step; it does not transfer the association or academic data." })) mutation.mutate(decision);
  };
  return <article className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <header className="flex flex-wrap justify-between gap-2"><div><h2 className="font-mono text-sm">{row.orcid} · {row.environment}</h2><p className="mt-1 text-sm font-semibold">{orcidRecoveryStatus(row.status, vi)}</p></div><time className="text-xs text-muted-foreground" dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString(vi ? "vi-VN" : "en-US")}</time></header>
    {row.disputed && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">{vi ? "Có báo cáo chuyển liên kết không được phép. Cần kiểm tra an toàn tài khoản; không tự chuyển ngược." : "An unauthorized transfer was reported. Investigate account security; do not automatically reverse it."}</p>}
    <div className="flex flex-wrap gap-4 text-sm"><Link className="text-primary underline" to={`/admin/users?userId=${encodeURIComponent(row.sourceUserId)}`}>{vi ? "Kiểm tra tài khoản đang giữ liên kết" : "Review the holding account"}</Link><Link className="text-primary underline" to={`/admin/users?userId=${encodeURIComponent(row.destinationUserId)}`}>{vi ? "Kiểm tra tài khoản yêu cầu" : "Review the requesting account"}</Link></div>
    <div><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{vi ? "Bằng chứng người dùng cung cấp" : "Submitted ownership evidence"}</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{row.ownershipEvidence}</p></div>
    {row.verificationReference && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{row.verificationReference}</p>}
    <ol className="space-y-1 text-xs text-muted-foreground">{row.history.map((event, i) => <li key={i}>{new Date(event.at).toLocaleString(vi ? "vi-VN" : "en-US")} · {orcidRecoveryEvent(event.event, vi)}</li>)}</ol>
    {row.status === "PENDING" && !row.disputed && <div className="space-y-3 border-t border-border pt-4">
      <p className="text-sm leading-6 text-muted-foreground">{vi ? "Xác thực ORCID không chứng minh quyền sở hữu tài khoản LumiGap cũ. Chỉ duyệt sau khi xác minh độc lập bằng kênh khôi phục hoặc hồ sơ tài khoản đáng tin cậy. Nếu chưa đủ bằng chứng, từ chối." : "ORCID authentication does not establish ownership of the original LumiGap account. Approve only after independent verification through account recovery or trusted account records. Reject insufficient evidence."}</p>
      <label className="block space-y-1.5 text-sm"><span>{vi ? "Cơ sở xác minh độc lập" : "Independent verification basis"}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={basis ?? ""} onChange={e => setBasis(e.target.value as typeof basis)}><option value="">{vi ? "Chọn cơ sở đã thực sự kiểm tra" : "Select the basis actually verified"}</option><option value="OLD_ACCOUNT_RECOVERY">{vi ? "Đã xác minh qua khôi phục tài khoản cũ" : "Verified original-account recovery"}</option><option value="VERIFIED_ACCOUNT_RECORDS">{vi ? "Đã đối chiếu hồ sơ tài khoản đáng tin cậy" : "Verified against trusted account records"}</option></select></label>
      <label className="block space-y-1.5 text-sm"><span>{vi ? "Tham chiếu xác minh nội bộ (không công khai)" : "Internal verification reference (private)"}</span><textarea className="w-full rounded-md border bg-background p-3" rows={3} maxLength={2000} value={reference} onChange={e => setReference(e.target.value)} /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={ownership} onChange={e => setOwnership(e.target.checked)} /><span>{vi ? "Tôi đã kiểm tra bằng chứng độc lập, xác lập quyền sở hữu tài khoản cũ và ghi tham chiếu có thể kiểm toán." : "I independently verified original-account ownership and recorded an auditable reference."}</span></label>
      <div className="flex flex-wrap gap-2"><Button disabled={!ownership || !basis || reference.trim().length < 20 || mutation.isPending} onClick={() => void decide("APPROVE")}>{vi ? "Duyệt quyền chuyển liên kết" : "Approve transfer eligibility"}</Button><Button variant="outline" disabled={mutation.isPending} onClick={() => void decide("REJECT")}>{vi ? "Từ chối do chưa đủ bằng chứng" : "Reject insufficient evidence"}</Button></div>
    </div>}
    {mutation.isError && <p role="alert" className="text-sm text-destructive">{vi ? "Không thể lưu quyết định. Tải lại yêu cầu và kiểm tra quyền xét duyệt." : "Could not save. Reload the request and verify your review permissions."}</p>}
  </article>;
}
export function AdminOrcidRecoveryPage() {
  const { language } = useI18n(), vi = language === "vi", [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ["admin", "orcid-recovery", page], queryFn: () => academicProfileApi.adminOrcidRecovery(page), retry: false });
  return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6" data-no-i18n>
    <header className="space-y-2"><h1 className="text-2xl font-semibold">{vi ? "Hỗ trợ liên kết ORCID" : "ORCID association support"}</h1><p className="text-sm leading-6 text-muted-foreground">{vi ? "Xác minh quyền sở hữu tài khoản và xử lý báo cáo. Quy trình này không xác minh chức danh hoặc hợp nhất tài khoản." : "Verify account ownership and investigate reports. This does not verify Lecturer positions or merge accounts."}</p></header>
    {query.isLoading && <p role="status">{vi ? "Đang tải…" : "Loading…"}</p>}
    {query.isError && <div role="alert"><p>{vi ? "Không tải được yêu cầu." : "Could not load requests."}</p><Button variant="outline" onClick={() => void query.refetch()}>{vi ? "Thử lại" : "Retry"}</Button></div>}
    {query.data?.items.map(row => <ReviewRequest key={`${row.id}-${row.version}`} row={row} />)}
    {query.data?.items.length === 0 && <p className="text-sm text-muted-foreground">{vi ? "Chưa có yêu cầu hỗ trợ ORCID." : "No ORCID support requests."}</p>}
    {query.data && query.data.total > 25 && <nav className="flex items-center gap-3"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{vi ? "Trước" : "Previous"}</Button><span>{page}</span><Button variant="outline" disabled={page * 25 >= query.data.total} onClick={() => setPage(page + 1)}>{vi ? "Sau" : "Next"}</Button></nav>}
  </main>;
}
