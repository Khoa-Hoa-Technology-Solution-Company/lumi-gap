import { Check, Mail, Users } from "lucide-react";
import { toast } from "sonner";
import { creditRoleMetadata, type CreditRole, type DetectedScopeContributor } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { UserAvatar, getAvatarToneClass } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import type { AttributionDraftCarryOver } from "../attribution-latex-insert";
import { DecisionStatusBadge, type AttributionPersonMeta } from "./attribution-author-fields";

function suggestedRoles(detected: DetectedScopeContributor) {
  const roles = new Set<CreditRole>(detected.creditRoles ?? []);
  if (roles.size === 0) {
    const hasWriting = detected.sources.some(s =>
      ["Manuscript workspace creator", "Manuscript file contributor", "LaTeX source revision", "Retained manuscript writing"].includes(s),
    );
    const hasReviewEdit = detected.sources.some(s =>
      ["Accepted manuscript suggestion", "Submitted review of a manuscript version"].includes(s),
    );
    if (hasWriting) roles.add("WRITING_ORIGINAL_DRAFT");
    if (hasReviewEdit) roles.add("WRITING_REVIEW_EDITING");
    if (detected.membershipStatus === "ADVISOR") roles.add("SUPERVISION");
  }
  // Keep free-text contribution rationale / acknowledgment summary blank so authors
  // write natural human prose instead of leaking internal system tags into the paper.
  return [...roles];
}

export function duplicateContributorNames(peopleById: Record<string, AttributionPersonMeta>) {
  const byName = new Map<string, Set<string>>();
  for (const [uid, meta] of Object.entries(peopleById)) {
    const key = (meta.name ?? "").trim().toLocaleLowerCase("vi-VN");
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key)!.add(uid);
  }
  return new Set([...byName.entries()].filter(([, ids]) => ids.size > 1).map(([k]) => k));
}

type Classification = "author" | "acknowledged" | "omitted" | "none";

interface Props {
  detected: DetectedScopeContributor[];
  participants?: DetectedScopeContributor[];
  peopleById: Record<string, AttributionPersonMeta>;
  viewerId?: string;
  hasSavedDeclaration?: boolean;
  draft: AttributionDraftCarryOver;
  onChange: (draft: AttributionDraftCarryOver) => void;
  compact?: boolean;
}

export function AttributionContributors({
  detected, participants = [], peopleById, viewerId, hasSavedDeclaration, draft, onChange, compact,
}: Props) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const duplicateNames = duplicateContributorNames(peopleById);

  function classify(person: DetectedScopeContributor, choice: Classification) {
    const { userId, name, email, affiliation } = person;
    const proposedAuthors = draft.proposedAuthors.filter(a => a.userId !== userId)
      .map((author, index) => ({ ...author, order: index + 1 }));
    const acknowledgements = draft.acknowledgements.filter(a => a.userId !== userId);
    const omittedContributors = draft.omittedContributors.filter(a => a.userId !== userId);
    const creditRoles = suggestedRoles(person);
    if (choice === "author") {
      proposedAuthors.push({
        userId, order: proposedAuthors.length + 1, creditRoles, displayName: name, email, affiliation,
        corresponding: proposedAuthors.length === 0, rationale: "",
      });
      if (creditRoles.length) toast.info(vi
        ? "Đã điền vai trò CRediT từ dự án. Hãy kiểm tra và bổ sung nếu cần."
        : "Review the CRediT roles prefilled from the project.");
    } else if (choice === "acknowledged") {
      acknowledgements.push({ userId, name, contributionSummary: "", creditRoles });
    } else if (choice === "omitted") {
      omittedContributors.push({ userId, justification: "" });
    }
    onChange({ ...draft, proposedAuthors, acknowledgements, omittedContributors });
  }

  function row(person: DetectedScopeContributor, required: boolean) {
    const { userId, name, membershipStatus, email, affiliation, sources } = person;
    const meta = peopleById[userId];
    const avatar = person.avatarUrl ?? meta?.avatarUrl;
    const omitted = draft.omittedContributors.find(o => o.userId === userId);
    const selected: Classification = draft.proposedAuthors.some(a => a.userId === userId) ? "author"
      : draft.acknowledgements.some(a => a.userId === userId) ? "acknowledged" : omitted ? "omitted" : "none";
    const role = {
      FORMER: vi ? "Đã kết thúc tham gia dự án" : "Former contributor",
      ADVISOR: vi ? "Cố vấn nghiên cứu" : "Research advisor",
      OWNER: vi ? "Trưởng nhóm" : "Team leader",
      ACTIVE: vi ? "Thành viên" : "Member",
    }[membershipStatus];
    function choice(value: Classification, label: string) {
      const active = selected === value;
      return <Button type="button" size="sm" aria-pressed={active} className="h-8 gap-1 px-2.5 text-xs"
        variant={active ? "default" : "outline"} onClick={() => { if (!active) classify(person, value); }}>
        {active && <Check className="size-3.5" />}{label}
      </Button>;
    }
    return <div key={userId} className="min-w-0 space-y-2 p-3.5 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <UserAvatar src={avatar} name={name} className={cn("size-8 shrink-0 text-xs", !avatar && getAvatarToneClass(userId))} />
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold">{name}</span>
              {userId === viewerId && <span className="font-medium text-primary">{vi ? "Bạn" : "You"}</span>}
              <span className="text-muted-foreground">{role}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
              {email && <span className={cn("inline-flex min-w-0 items-center gap-1",
                duplicateNames.has(name.trim().toLocaleLowerCase("vi-VN")) && "font-medium text-foreground")}>
                <Mail className="size-3 shrink-0" />{email}
              </span>}
              {affiliation && <span>· {affiliation}</span>}
              {person.allocationPercentage && <span>· {person.allocationPercentage} {t("matrix share")}</span>}
              {person.retainedWords > 0 && <span>· ~{person.retainedWords} {t("words in source")}</span>}
            </div>
          </div>
        </div>
        {required && hasSavedDeclaration && (selected === "author" || selected === "acknowledged") &&
          <DecisionStatusBadge decision={meta?.decision} confirmed={meta?.confirmed} isVi={vi} />}
      </div>
      <div className="space-y-2 sm:pl-11">
        {(required || sources.length > 0) && <p className="leading-relaxed text-muted-foreground">
          {required && <span className="font-medium">{t("Evidence sources")}: </span>}
          {sources.map(source => t(source)).join(" · ") || t("Recorded activity")}
        </p>}
        {!required && person.creditRoles?.length > 0 && <p className="text-muted-foreground">
          {vi ? "CRediT dự án: " : "Project CRediT: "}
          {person.creditRoles.map(code => vi ? creditRoleMetadata[code].nameVi : creditRoleMetadata[code].name).join(", ")}
        </p>}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={[name, email].filter(Boolean).join(" · ")}>
          {choice("author", t("Declare Author"))}
          {choice("acknowledged", t("Acknowledge contributor"))}
          {required ? choice("omitted", t("Omit with Justification")) : selected !== "none" &&
            <Button type="button" variant="ghost" size="sm" onClick={() => classify(person, "none")}>{vi ? "Bỏ chọn" : "Remove"}</Button>}
        </div>
        {omitted && <label className="block space-y-1.5">
          <span className="font-medium">{vi ? "Lý do không ghi tên tác giả" : "Reason for non-authorship"} *</span>
          <textarea rows={3} maxLength={1000} required minLength={5} value={omitted.justification}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring"
            placeholder={t("e.g. Contributed exploratory literature only; did not participate in manuscript drafting.")}
            onChange={event => onChange({ ...draft, omittedContributors: draft.omittedContributors.map(o =>
              o.userId === userId ? { ...o, justification: event.target.value } : o) })} />
          <span className="block text-muted-foreground">{vi
            ? "Tối thiểu 5 ký tự. Người đóng góp này sẽ thấy lý do khi xem khai báo."
            : "At least 5 characters. This contributor will see the reason during review."}</span>
        </label>}
      </div>
    </div>;
  }

  const optional = participants.map(person => row(person, false));
  const optionalHeading = vi ? `Thành viên & cố vấn khác trong dự án (${participants.length})`
    : `Other project members & advisors (${participants.length})`;
  return <>
    {detected.length > 0 && <section className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Users className="size-4 text-primary" />
          {t("Detected Scope Contributors")} ({detected.length})
        </h4>
        <span className="text-xs text-muted-foreground">{t("All detected contributors must be reviewed")}</span>
      </div>
      {duplicateNames.size > 0 && <p className="text-xs text-muted-foreground">{vi
        ? "Có thành viên trùng tên hiển thị. Hãy đối chiếu ảnh đại diện và email để chọn đúng người."
        : "Some contributors share a name. Check their avatar and email before choosing."}</p>}
      <div className="divide-y rounded-lg border">{detected.map(person => row(person, true))}</div>
    </section>}
    {participants.length > 0 && (compact ? (
      <details><summary className="cursor-pointer text-sm font-semibold">{optionalHeading}</summary>
        <div className="mt-2 divide-y rounded-lg border">{optional}</div>
      </details>
    ) : (
      <section className="space-y-2.5">
        <h4 className="text-sm font-semibold">{optionalHeading}</h4>
        <p className="text-xs text-muted-foreground">{vi ? "Tùy chọn — thêm nếu có đóng góp code, dữ liệu, phương pháp hoặc hướng dẫn"
          : "Optional — add if they contributed code, data, methodology, or supervision"}</p>
        <div className="max-h-72 divide-y overflow-y-auto rounded-lg border">{optional}</div>
      </section>
    ))}
  </>;
}
