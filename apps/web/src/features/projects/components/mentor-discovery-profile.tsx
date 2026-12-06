import {
  isMentorDiscoveryPlaceholder, researchContextText,
  type MentorProjectPreview, type ResearchTeamDossier, type SharedResearchNeed, type TeamDossierConsentedMember,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { mentorNeedsLabels, mentorStageLabels } from "./mentor-discovery-labels";
import { MemberProfileRow } from "./mentorship-invitation-team-tab";

type DiscoveryProfile = Pick<MentorProjectPreview,
  "title" | "discoveryTitle" | "summary" | "researchField" | "researchAreas" | "researchClassification" |
  "guidedResearchStage" | "teamMemberCount" | "supportTypes" | "mentoringNeeds" | "supportUndecided" | "ongoingSupport"
> & { members?: TeamDossierConsentedMember[]; sharedNeeds?: Pick<SharedResearchNeed, "title" | "description">[] };

export function discoveryProfileFromDossier(dossier: ResearchTeamDossier): DiscoveryProfile {
  const { overview, team, needs } = dossier;
  return {
    title: overview.title,
    discoveryTitle: overview.discoveryTitle,
    summary: overview.summary,
    researchField: overview.researchField,
    researchAreas: overview.researchAreas,
    researchClassification: overview.researchClassification,
    guidedResearchStage: overview.guidedResearchStage,
    teamMemberCount: team.teamMemberCount,
    members: team.consentedMembers,
    supportTypes: needs.supportTypes,
    mentoringNeeds: needs.mentoringNeeds,
    supportUndecided: needs.supportUndecided,
    ongoingSupport: needs.ongoingSupport,
    sharedNeeds: needs.researchSupportNeeds,
  };
}

export function MentorDiscoveryProfile({ profile, compact = false, showMemberAvailability = false, onEditTitle, onEditIntroduction, onEditNeeds }: {
  profile: DiscoveryProfile;
  compact?: boolean;
  showMemberAvailability?: boolean;
  onEditTitle?: () => void;
  onEditIntroduction?: () => void;
  onEditNeeds?: () => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const text = (vn: string, en: string) => vi ? vn : en;
  const label = (value: { vi: string; en: string }) => vi ? value.vi : value.en;
  const stage = profile.guidedResearchStage && mentorStageLabels[profile.guidedResearchStage];
  const topics = profile.researchClassification?.nodes
    .filter(node => profile.researchClassification?.nodeIds?.includes(node.id))
    .map(node => vi ? node.labelVi || node.name : node.name) ?? [];
  const fields = [...new Set([profile.researchField, ...profile.researchAreas, ...topics].filter(Boolean))];
  const metadata = [
    (compact ? fields.slice(0, 3) : fields).join(" · "),
    stage && label(stage),
    profile.teamMemberCount !== undefined && `${profile.teamMemberCount} ${text("thành viên", "members")}`,
  ].filter(Boolean);
  const introduction = researchContextText(profile.summary);
  const support = [...new Set([
    ...(profile.supportTypes ?? []).flatMap(type => mentorNeedsLabels[type] ? [label(mentorNeedsLabels[type])] : []),
    profile.supportUndecided && text("Chưa xác định nhu cầu cụ thể, mong được cố vấn định hướng thêm.", "The team is still defining its needs and would welcome help finding a direction."),
    profile.ongoingSupport && text("Đồng hành trong quá trình nghiên cứu", "Ongoing research guidance"),
    ...[profile.mentoringNeeds, ...profile.sharedNeeds?.map(need => need.description && need.description !== need.title ? `${need.title} — ${need.description}` : need.title) ?? []].map(researchContextText).filter(note => !isMentorDiscoveryPlaceholder(note)),
  ].filter((value): value is string => Boolean(value)))];
  const members = [...(profile.members ?? [])].sort((left, right) => Number(right.projectRole === "OWNER") - Number(left.projectRole === "OWNER"));
  const edit = (action: (() => void) | undefined, description: string) => action && (
    <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 text-xs" aria-label={description} onClick={action}>
      {text("Sửa", "Edit")}
    </Button>
  );

  return <div className={compact ? "min-w-0 [overflow-wrap:anywhere] text-sm" : "mx-auto max-w-[68ch] min-w-0 [overflow-wrap:anywhere] text-sm"} data-testid="mentor-discovery-profile" data-no-i18n>
    <header className="space-y-1.5 pb-3">
      <div className="flex items-start justify-between gap-3">
        <h3 className={compact ? "font-semibold leading-5" : "font-display text-xl font-semibold leading-tight tracking-tight"}>
          {profile.discoveryTitle || profile.title}
        </h3>
        {edit(onEditTitle, text("Sửa tiêu đề giới thiệu", "Edit profile title"))}
      </div>
      {metadata.length > 0 && <p className="text-xs leading-5 text-muted-foreground">{metadata.join(" · ")}</p>}
    </header>
    {!compact && (members.length > 0 || showMemberAvailability) && <section className="space-y-3 border-t border-border/70 py-3">
      <h4 className="font-semibold">{text("Hồ sơ học thuật của thành viên", "Team members’ academic profiles")}</h4>
      {members.length > 0 ? <div className="divide-y divide-border/70">{members.map(member => <MemberProfileRow
        key={member.userId}
        fullName={member.fullName}
        avatarUrl={member.avatarUrl}
        roleLabel={member.projectRole === "OWNER" ? text("Trưởng nhóm", "Team lead") : text("Thành viên", "Team member")}
        profileUrl={member.profileUrl}
        affiliationVerified={member.affiliationVerified}
        hideEmptyDetails
        institutionLine={[member.institutionName, member.programName || member.department].filter(Boolean).join(" · ")}
        headline={member.headline}
        shortBio={member.shortBio}
        skills={member.skills}
        expertiseAreas={member.expertiseAreas}
        researchInterests={member.researchInterests}
        researchMethods={member.researchMethods}
        featuredWorks={member.featuredWorks}
        publicLinks={[]}
      />)}</div> : <p className="text-muted-foreground">{text(
        "Hiện chưa có hồ sơ học thuật nào để xem.",
        "No academic profiles are available to view yet.",
      )}</p>}
    </section>}
    {introduction && !isMentorDiscoveryPlaceholder(introduction) && <section className={compact ? "pb-3" : "space-y-1 border-t border-border/70 py-3"}>
      {!compact && <div className="flex items-center justify-between gap-3">
        <h4 className="font-semibold">{text("Giới thiệu nhóm", "Team introduction")}</h4>
        {edit(onEditIntroduction, text("Sửa phần giới thiệu nhóm", "Edit team introduction"))}
      </div>}
      <p className={compact ? "line-clamp-2 leading-6 text-muted-foreground" : "whitespace-pre-wrap leading-6"}>{introduction}</p>
    </section>}
    {support.length > 0 && <section className={compact ? "space-y-1 pb-2" : "space-y-1 border-t border-border/70 py-3"}>
      <div className="flex items-center justify-between gap-3">
        <h4 className={compact ? "text-xs font-medium" : "font-semibold"}>{text("Mong muốn được hướng dẫn", "Mentoring needs")}</h4>
        {edit(onEditNeeds, text("Sửa mong muốn được hướng dẫn", "Edit mentoring needs"))}
      </div>
      {compact ? <p className="line-clamp-2 leading-5 text-muted-foreground">{support.join(" · ")}</p> :
        <ul className="space-y-1 leading-6">{support.map(need => <li key={need} className="whitespace-pre-wrap">{need}</li>)}</ul>}
    </section>}
  </div>;
}

export function DiscoveryProfilePrivacyHint() {
  const { language } = useI18n();
  const vi = language === "vi";
  return <div className="mx-auto max-w-[68ch] space-y-2 border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground" data-no-i18n>
    <p>{vi
      ? "Hồ sơ học thuật của bạn đang ở chế độ Riêng tư. Chọn Công khai để giảng viên có thể xem khi cân nhắc hướng dẫn. Bất kỳ ai có liên kết cũng có thể xem hồ sơ công khai."
      : "Your academic profile is private. Consider making it public so lecturers can view it when deciding whether to mentor your team. Anyone with the link can view a public profile."}</p>
    <Button asChild size="sm" variant="outline" className="h-auto min-h-8 max-w-full whitespace-normal px-2.5 py-1 text-left text-xs">
      <a href="/settings/security#academic-profile-visibility" target="_blank" rel="noopener noreferrer">
        {vi ? "Mở cài đặt để bật công khai (tab mới)" : "Open settings to make profile public (new tab)"}
      </a>
    </Button>
  </div>;
}
