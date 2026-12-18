import { useState } from "react";
import type { AcademicProfile, PublicAcademicProfile } from "@trend/shared-types";
import { Building2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { authApi } from "@/features/auth/api/auth.api";
import { useCurrentUser } from "@/features/auth";
import { AcademicVerificationRow } from "./academic-verification-row";

/**
 * Institution is profile information. It is recognised automatically from a verified institutional
 * email or self-declared; there is no student ID, document upload or administrator approval.
 * Recognition proves the mailbox's institution only, never current enrolment or employment.
 */
export function institutionRecognition(profile: AcademicProfile | PublicAcademicProfile): "RECOGNISED" | "SELF_DECLARED" | "NONE" {
  if (!profile.affiliation.institutionName?.trim()) return "NONE";
  return profile.affiliation.affiliationVerificationStatus === "VERIFIED" && profile.affiliation.isCurrent !== false ? "RECOGNISED" : "SELF_DECLARED";
}

export function StudentAffiliationPanel({ profile, editable, onEditInstitution }: { profile: AcademicProfile | PublicAcademicProfile; editable: boolean; onEditInstitution?: () => void }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const user = useCurrentUser();
  const [emailNotice, setEmailNotice] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const emailVerified = Boolean(user.data?.user.emailVerifiedAt);
  const recognition = institutionRecognition(profile);
  const institution = profile.affiliation.institutionName?.trim();
  return <div data-no-i18n data-testid="institution-recognition">
    {editable && !user.isLoading && !emailVerified && <AcademicVerificationRow icon={Mail} title={vi ? "Quyền sở hữu email" : "Account email ownership"} status="UNVERIFIED" statusLabel={vi ? "Chưa xác minh" : "Not verified"} description={user.data?.user.email || ""} meta={emailNotice || undefined} action={<Button type="button" variant="outline" size="sm" disabled={sendingEmail} onClick={async () => {
      if (!user.data?.user.email) return;
      setSendingEmail(true);
      try { await authApi.resendEmailVerification(user.data.user.email); setEmailNotice(vi ? "Đã gửi email xác minh. Hãy kiểm tra hộp thư." : "Verification email requested. Check your inbox."); }
      catch { setEmailNotice(vi ? "Không gửi được email xác minh. Vui lòng thử lại." : "Could not send verification email. Please try again."); }
      finally { setSendingEmail(false); }
    }}>{sendingEmail ? (vi ? "Đang gửi…" : "Sending…") : (vi ? "Gửi lại email xác minh" : "Resend verification email")}</Button>} />}
    {recognition !== "NONE" && <AcademicVerificationRow
      icon={Building2}
      title={vi ? "Đơn vị" : "Institution"}
      status={recognition === "RECOGNISED" ? "VERIFIED" : "NOT_SUBMITTED"}
      statusLabel={recognition === "RECOGNISED" ? (vi ? "Đơn vị đã được xác minh" : "Verified institution") : (vi ? "Tự khai báo" : "Self-declared")}
      description={institution}
      meta={recognition === "RECOGNISED"
        ? (vi ? "Xác minh đơn vị không xác nhận việc đang học hay đang công tác." : "Institution verification does not confirm current enrolment or employment.")
        : (vi ? "Không cần mã số sinh viên, giấy tờ hay phê duyệt." : "No student ID, documents or approval needed.")}
      action={editable && onEditInstitution ? <Button type="button" size="sm" variant="outline" onClick={onEditInstitution}>{vi ? "Sửa đơn vị" : "Edit institution"}</Button> : undefined}
    />}
  </div>;
}
