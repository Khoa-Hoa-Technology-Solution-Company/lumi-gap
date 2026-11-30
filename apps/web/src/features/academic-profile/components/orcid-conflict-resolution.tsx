import { useLogout } from "@/features/auth/hooks/use-auth";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OrcidOwnershipConflict } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicProfileApi } from "../api/academic-profile.api";
import { OrcidRecoveryRequests } from "./orcid-recovery-requests";

export function OrcidConflictResolution({ conflict }: { conflict: OrcidOwnershipConflict }) {
  const { language } = useI18n(), vi = language === "vi", userId = useAuthStore(s => s.user?.id), cache = useQueryClient();
  const logout = useLogout(), navigate = useNavigate();
  const [path, setPath] = useState<"old" | "support" | null>(null), [evidence, setEvidence] = useState("");
  const [clientKey] = useState(() => crypto.randomUUID());
  const requests = useQuery({ queryKey: ["academic-profile", userId, "orcid-recovery"], queryFn: () => academicProfileApi.orcidRecoveryRequests(), enabled: Boolean(userId), retry: false });
  const existing = requests.data?.some(row => row.orcid === conflict.orcid && row.environment === conflict.environment && ["PENDING", "APPROVED", "COMPLETED"].includes(row.status));
  const submit = useMutation({ mutationFn: () => academicProfileApi.createOrcidRecovery({ proofToken: conflict.proofToken, ownershipEvidence: evidence.trim(), clientKey }), onSuccess: () => cache.invalidateQueries({ queryKey: ["academic-profile", userId, "orcid-recovery"] }) });
  return <main className="mx-auto max-w-2xl px-4 py-10 sm:py-16" data-no-i18n>
    <section className="space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-8">
      <header className="space-y-3"><p className="text-xs font-medium text-muted-foreground">ORCID{conflict.environment === "SANDBOX" ? " · Sandbox" : ""}</p>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{vi ? "ORCID đã được liên kết" : "ORCID is already linked"}</h1>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">{vi ? "ORCID iD này đang được kết nối với một tài khoản LumiGap khác." : "This ORCID iD is connected to another LumiGap account."}</p>
        <p className="font-mono text-base text-foreground"><span className="mr-2 font-sans text-xs text-muted-foreground">iD</span>{conflict.orcid}</p>
      </header>
      <div className="space-y-4">
        <div className="space-y-2"><Button variant="outline" className="h-auto w-full justify-start whitespace-normal px-4 py-3 text-left" aria-expanded={path === "old"} onClick={() => setPath(path === "old" ? null : "old")}>{vi ? "Tôi vẫn truy cập được tài khoản cũ" : "I can still access my old account"}</Button>
          <p className="px-1 text-sm leading-6 text-muted-foreground">{vi ? "Đăng nhập tài khoản cũ và hủy liên kết ORCID trước khi kết nối lại." : "Sign in to the original account and disconnect ORCID before reconnecting."}</p>
          {path === "old" && <div className="space-y-2 px-1 text-sm leading-6 text-muted-foreground"><p>{vi ? "Đăng xuất tài khoản hiện tại, đăng nhập tài khoản cũ và hủy liên kết ORCID trong Hồ sơ học thuật. Sau đó đăng nhập lại tài khoản này để kết nối ORCID." : "Sign out of this account, sign in to the original account and disconnect ORCID in Academic Profile. Then sign back in here to connect ORCID."}</p><Button variant="link" className="h-auto px-0" disabled={logout.isPending} onClick={async () => { try { await logout.mutateAsync(); } catch { /* Session is cleared by the existing logout workflow. */ } navigate("/login"); }}>{vi ? "Đăng xuất và đăng nhập tài khoản cũ" : "Sign out and access the original account"}</Button></div>}
        </div>
        <div className="space-y-2"><Button variant="outline" className="h-auto w-full justify-start whitespace-normal px-4 py-3 text-left" aria-expanded={path === "support"} onClick={() => setPath(path === "support" ? null : "support")}>{vi ? "Tôi không thể truy cập tài khoản cũ" : "I cannot access my old account"}</Button>
          <p className="px-1 text-sm leading-6 text-muted-foreground">{vi ? "Yêu cầu hỗ trợ xác minh và chuyển liên kết ORCID." : "Request ownership verification and ORCID association transfer support."}</p>
          {path === "support" && <div className="space-y-3 px-1 text-sm leading-6 text-muted-foreground">
            <p>{vi ? "Ưu tiên khôi phục tài khoản cũ trước. Nếu không thể, bạn có thể yêu cầu hỗ trợ xác minh và chuyển liên kết ORCID. Không có dữ liệu nghiên cứu hay quyền giảng viên nào được chuyển." : "Try recovering the original account first. If that is unavailable, request support to verify ownership and transfer the ORCID association. Research data and Lecturer permissions will not move."}</p>
            <Link to="/forgot-password" className="font-medium text-primary underline underline-offset-4">{vi ? "Khôi phục tài khoản cũ" : "Recover the original account"}</Link>
            {!existing && !requests.isLoading && !requests.isError && <form className="space-y-3 pt-2" onSubmit={e => { e.preventDefault(); if (!submit.isPending) submit.mutate(); }}>
              <label className="block space-y-1.5"><span className="font-medium text-foreground">{vi ? "Bằng chứng quyền sở hữu có thể xác minh" : "Verifiable account ownership evidence"}</span><textarea value={evidence} onChange={e => setEvidence(e.target.value)} minLength={30} maxLength={2000} required rows={4} className="w-full rounded-lg border border-input bg-background p-3 text-sm text-foreground" aria-describedby="orcid-evidence-hint" /></label>
              <p id="orcid-evidence-hint" className="text-xs leading-5">{vi ? "Mô tả cách bộ phận hỗ trợ có thể kiểm tra bạn sở hữu tài khoản cũ. Không gửi mật khẩu, OTP hoặc token. Nội dung chỉ dành cho bạn và người xét duyệt được cấp quyền." : "Describe how support can verify ownership of the original account. Do not include passwords, one-time codes or tokens. Only you and authorized reviewers can read this evidence."}</p>
              <Button type="submit" disabled={evidence.trim().length < 30 || submit.isPending || submit.isSuccess || new Date(conflict.proofExpiresAt) <= new Date()}>{vi ? "Gửi yêu cầu hỗ trợ" : "Submit support request"}</Button>
              {new Date(conflict.proofExpiresAt) <= new Date() && <p role="status">{vi ? "Xác thực ORCID đã hết hạn. Quay lại hồ sơ và kết nối lại trước khi gửi." : "ORCID authentication expired. Return to your profile and authenticate again before submitting."}</p>}
            </form>}
            {submit.isError && <p role="alert" className="text-destructive">{vi ? "Chưa gửi được. Hãy kiểm tra yêu cầu hiện có hoặc xác thực lại ORCID nếu bằng chứng đã hết hạn." : "Could not submit. Check existing requests or authenticate ORCID again if the proof expired."}</p>}
          </div>}
        </div>
      </div>
      <OrcidRecoveryRequests conflict={conflict} />
      <Link to="/profile?tab=academic" className="inline-flex text-sm font-medium text-primary underline underline-offset-4">{vi ? "Quay lại hồ sơ học thuật" : "Back to academic profile"}</Link>
    </section>
  </main>;
}
