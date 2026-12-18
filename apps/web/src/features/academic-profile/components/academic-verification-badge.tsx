import { useState } from "react";
import { BadgeCheck, MailCheck, ShieldCheck, University } from "lucide-react";
import { useI18n } from "@/i18n";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/utils/cn";
import type { VerifiedAcademicScope } from "../utils/academic-identity-presentation";

export function AcademicVerificationBadge({ scopes, demo = false, compact = false, interactive = true }: { scopes: VerifiedAcademicScope[]; demo?: boolean; compact?: boolean; interactive?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!scopes.length) return null;
  const label = t("academicIdentity.verification");
  if (!interactive) return <span className={cn("inline-flex items-center text-primary", demo && "text-muted-foreground")} aria-label={label}>
    <BadgeCheck className="h-4 w-4" aria-hidden="true" />
    <span className="sr-only">{demo ? t("academicIdentity.demo") : scopes.map(scope => `${t(`academicIdentity.scope.${scope.kind}`)}: ${scope.value}`).join("; ")}</span>
  </span>;
  return <Dialog open={open} onOpenChange={setOpen} modal={false}>
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild><DialogTrigger asChild>
          <button type="button" aria-label={label} onClick={event => event.stopPropagation()} className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-full align-middle text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
            compact ? "h-6 w-6" : "h-8 w-8", demo && "text-muted-foreground",
          )}><BadgeCheck className={compact ? "h-4 w-4" : "h-6 w-6"} aria-hidden="true" /></button>
        </DialogTrigger></TooltipTrigger>
        {!open ? <TooltipContent>{t(demo ? "academicIdentity.demo" : "academicIdentity.verifiedScopes")}</TooltipContent> : null}
      </Tooltip>
    </TooltipProvider>
    <DialogContent data-no-i18n closeLabel={t("Close")} className="max-w-sm rounded-2xl p-5" onClick={event => event.stopPropagation()}>
      <DialogHeader><DialogTitle>{label}</DialogTitle><DialogDescription>{t(demo ? "academicIdentity.demo" : "academicIdentity.verificationIntro")}</DialogDescription></DialogHeader>
      <dl className="space-y-4">
        {scopes.map(scope => { const Icon = scope.kind === "email" ? MailCheck : scope.kind === "affiliation" ? University : ShieldCheck; return <div key={scope.kind} className="flex min-w-0 gap-3">
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t(`academicIdentity.scope.${scope.kind}`)}</dt><dd className="mt-1 break-words text-sm font-medium">{scope.kind === "position" ? t(scope.value) : scope.value}</dd><p className="mt-1 text-xs text-muted-foreground">{t(demo ? "academicIdentity.synthetic" : "academicIdentity.verified")}</p></div>
        </div>; })}
      </dl>
      {scopes.some(scope => scope.kind === "email") ? <p className="text-xs leading-relaxed text-muted-foreground">{t("academicIdentity.emailDisclaimer")}</p> : null}
      <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">{t("academicIdentity.scopeDisclaimer")}</p>
    </DialogContent>
  </Dialog>;
}
