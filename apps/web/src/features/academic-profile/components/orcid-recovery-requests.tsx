import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OrcidOwnershipConflict, OrcidRecoveryView } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { confirmAction } from "@/services/confirmation";
import { academicProfileApi } from "../api/academic-profile.api";
import { redirectToOrcidAuthorization } from "../orcid-authorization";
import { orcidRecoveryEvent, orcidRecoveryStatus } from "../orcid-recovery";

export function OrcidRecoveryRequests({ conflict, requestId }: { conflict?: OrcidOwnershipConflict; requestId?: string }) {
  const { language } = useI18n(), vi = language === "vi", userId = useAuthStore(s => s.user?.id), cache = useQueryClient();
  const [starting, setStarting] = useState(false), [startError, setStartError] = useState(false);
  const query = useQuery({ queryKey: ["academic-profile", userId, "orcid-recovery"], queryFn: () => academicProfileApi.orcidRecoveryRequests(), enabled: Boolean(userId), retry: false });
  const exact = useQuery({ queryKey: ["academic-profile", userId, "orcid-recovery", requestId], queryFn: () => academicProfileApi.orcidRecoveryRequest(requestId!), enabled: Boolean(userId && requestId && requestId !== "all"), retry: false });
  const mutation = useMutation({ mutationFn: async ({ row, action }: { row: OrcidRecoveryView; action: "CANCEL" | "CONSENT" | "DISPUTE" | "COMPLETE" }) => {
    if (action === "COMPLETE") {
      if (!conflict || new Date(conflict.proofExpiresAt) <= new Date()) throw new Error("Fresh authentication required");
      return academicProfileApi.completeOrcidRecovery(row.id, { proofToken: conflict.proofToken, expectedVersion: row.version, confirmed: true });
    }
    return academicProfileApi.respondOrcidRecovery(row.id, { action, expectedVersion: row.version, confirmed: true });
  }, onSuccess: () => cache.invalidateQueries({ queryKey: ["academic-profile"] }) });
  const act = async (row: OrcidRecoveryView, action: "CANCEL" | "CONSENT" | "DISPUTE" | "COMPLETE") => {
    if (!await confirmAction({ kind: action === "CONSENT" || action === "COMPLETE" ? "approve" : action === "CANCEL" ? "withdraw" : "reject", description: action === "CONSENT" || action === "COMPLETE"
      ? (vi ? "Bạn cho phép chuyển riêng liên kết ORCID tới tài khoản đã yêu cầu. Dự án, xác minh giảng viên, review và đóng góp không được chuyển. Sau khi chuyển, đồng bộ ORCID trên tài khoản cũ sẽ dừng." : "You authorize transferring only the ORCID association to the requesting account. Projects, Lecturer verification, reviews and contributions stay with their original accounts. Synchronization on the old account will stop.")
      : (vi ? "Thao tác này sẽ cập nhật yêu cầu hỗ trợ ORCID. Báo cáo không tự đảo ngược một lần chuyển đã hoàn tất." : "This updates the ORCID support request. Reporting does not automatically reverse a completed transfer.") })) return;
    mutation.mutate({ row, action });
  };
  const reauthenticate = async () => {
    if (!userId || starting) return;
    setStarting(true); setStartError(false);
    try { redirectToOrcidAuthorization(await academicProfileApi.startOrcid(), userId); }
    catch { setStartError(true); setStarting(false); }
  };
  const rows = exact.data ? [exact.data] : (query.data ?? []).filter(row => !conflict || row.orcid === conflict.orcid && row.environment === conflict.environment);
  if (query.isLoading) return <p role="status" className="text-sm text-muted-foreground">{vi ? "Đang tải yêu cầu…" : "Loading requests…"}</p>;
  if (query.isError || exact.isError) return <div role="alert" className="space-y-2 text-sm"><p>{vi ? "Không tải được yêu cầu hỗ trợ." : "Could not load support requests."}</p><Button size="sm" variant="outline" onClick={() => { void query.refetch(); if (requestId && requestId !== "all") void exact.refetch(); }}>{vi ? "Thử lại" : "Retry"}</Button></div>;
  if (!rows.length) return conflict ? null : <p className="text-sm text-muted-foreground">{vi ? "Chưa có yêu cầu hỗ trợ ORCID." : "No ORCID support requests."}</p>;
  return <section className="space-y-4" aria-label={vi ? "Yêu cầu hỗ trợ ORCID" : "ORCID support requests"} data-no-i18n>
    {rows.map(row => <article key={row.id} className="space-y-3 border-t border-border pt-4">
      <header className="space-y-1"><p className="text-xs text-muted-foreground">{vi ? "Mã yêu cầu: " : "Request reference: "}{row.id.slice(0, 8)}</p><p className="font-mono text-sm">{row.orcid}{row.environment === "SANDBOX" ? " · Sandbox" : ""}</p><h3 className="text-sm font-semibold">{orcidRecoveryStatus(row.status, vi)}</h3></header>
      {row.status === "PENDING" && <p className="text-sm leading-6 text-muted-foreground">{vi ? "Cần xác minh quyền sở hữu tài khoản LumiGap cũ. Xác thực ORCID không đủ để tự chuyển liên kết. Bộ phận hỗ trợ có thể cần liên hệ thêm qua kênh đã xác minh." : "Ownership of the original LumiGap account must be verified. ORCID authentication alone cannot transfer it. Support may need further verification through a trusted channel."}</p>}
      {row.reasonCode === "INSUFFICIENT_EVIDENCE" && <p className="text-sm text-muted-foreground">{vi ? "Chưa đủ bằng chứng để xác minh quyền sở hữu tài khoản cũ." : "There was insufficient evidence to establish ownership of the original account."}</p>}
      {row.disputed && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{vi ? "Đã ghi nhận báo cáo không được phép. Bộ phận hỗ trợ cần kiểm tra; không tự chuyển hoặc đảo ngược liên kết." : "An unauthorized-transfer report has been recorded for support review. No automatic transfer or reversal will occur."}</p>}
      <ol className="space-y-1 text-xs leading-5 text-muted-foreground">{row.history.map((item, i) => <li key={`${item.at}-${i}`}><time dateTime={item.at}>{new Date(item.at).toLocaleString(vi ? "vi-VN" : "en-US")}</time> · {orcidRecoveryEvent(item.event, vi)}</li>)}</ol>
      {row.canConsent && <p className="text-sm leading-6 text-muted-foreground">{vi ? "Chỉ xác nhận khi mã yêu cầu khớp với mã trên tài khoản mới của bạn. Nếu không nhận ra yêu cầu, hãy báo cáo." : "Authorize only if this reference matches the request in your new account. Report requests you do not recognize."}</p>}
      <div className="flex flex-wrap gap-2">
        {row.canCancel && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => void act(row, "CANCEL")}>{vi ? "Hủy yêu cầu" : "Cancel request"}</Button>}
        {row.canConsent && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => void act(row, "CONSENT")}>{vi ? "Tôi cho phép chuyển liên kết" : "I authorize this transfer"}</Button>}
        {row.canDispute && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => void act(row, "DISPUTE")}>{vi ? "Báo cáo yêu cầu không được phép" : "Report unauthorized request"}</Button>}
        {row.canComplete && (conflict && new Date(conflict.proofExpiresAt) > new Date() ? <Button size="sm" disabled={mutation.isPending} onClick={() => void act(row, "COMPLETE")}>{vi ? "Hoàn tất chuyển liên kết" : "Complete association transfer"}</Button> : <Button size="sm" disabled={starting} onClick={() => void reauthenticate()}>{vi ? "Xác thực lại ORCID để hoàn tất" : "Authenticate ORCID to complete"}</Button>)}
      </div>
    </article>)}
    {(mutation.isError || startError) && <p role="alert" className="text-sm text-destructive">{vi ? "Không thể thực hiện. Yêu cầu hoặc bằng chứng đã thay đổi; hãy tải lại và xác thực ORCID mới nếu cần." : "Could not continue. The request or proof changed; reload and authenticate ORCID again if needed."}</p>}
  </section>;
}
