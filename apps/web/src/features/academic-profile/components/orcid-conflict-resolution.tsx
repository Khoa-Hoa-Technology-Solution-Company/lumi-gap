import { useLogout } from "@/features/auth/hooks/use-auth";
import { Link, useNavigate } from "react-router-dom";
import type { OrcidOwnershipConflict } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

export function OrcidConflictResolution({ conflict }: { conflict: OrcidOwnershipConflict }) {
  const { language } = useI18n(), vi = language === "vi";
  const logout = useLogout(), navigate = useNavigate();
  return <main className="mx-auto max-w-2xl px-4 py-10 sm:py-16" data-no-i18n>
    <section className="space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-8">
      <header className="space-y-3">
        <p className="text-xs font-medium text-muted-foreground">ORCID{conflict.environment === "SANDBOX" ? " · Sandbox" : ""}</p>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{vi ? "ORCID đã được liên kết" : "ORCID is already linked"}</h1>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">{vi ? "ORCID iD này đang được kết nối với một tài khoản LumiGap khác." : "This ORCID iD is connected to another LumiGap account."}</p>
        <p className="font-mono text-base text-foreground">{conflict.orcid}</p>
      </header>
      <div className="space-y-3 text-sm leading-6">
        <p className="text-muted-foreground">{vi ? "Đăng nhập tài khoản cũ và hủy liên kết ORCID trong Hồ sơ học thuật trước khi kết nối lại. Nếu quên mật khẩu, bạn có thể khôi phục quyền truy cập tài khoản cũ." : "Sign in to the original account and disconnect ORCID in Academic Profile before reconnecting. If you forgot your password, recover access to the original account."}</p>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <Button disabled={logout.isPending} onClick={async () => { try { await logout.mutateAsync(); } catch { /* Existing logout clears the local session even if its request fails. */ } navigate("/login"); }}>{vi ? "Đăng nhập tài khoản cũ" : "Sign in to the original account"}</Button>
          <Link to="/forgot-password" className="font-medium text-primary underline underline-offset-4">{vi ? "Quên mật khẩu tài khoản cũ" : "Forgot the original account password"}</Link>
        </div>
      </div>
      <Link to="/profile?tab=academic" className="inline-flex text-sm font-medium text-primary underline underline-offset-4">{vi ? "Quay lại hồ sơ học thuật" : "Back to academic profile"}</Link>
    </section>
  </main>;
}
