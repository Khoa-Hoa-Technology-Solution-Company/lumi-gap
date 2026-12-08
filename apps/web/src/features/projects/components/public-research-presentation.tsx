import type { MentorshipHistoryStatus, ProfileProjectRole, PublicProjectTeamCounts, PublicResearchOutput, ResearchPortfolioPublication } from "@trend/shared-types";
import { ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";

const roles: Record<ProfileProjectRole, [string, string]> = {
  OWNER: ["Project owner", "Chủ nhiệm dự án"], MEMBER: ["Research member", "Thành viên nghiên cứu"],
  COLLABORATOR: ["Collaborator", "Cộng tác viên"], FORMER_MEMBER: ["Former member", "Cựu thành viên"],
  MENTOR: ["Mentor", "Cố vấn"], FORMER_MENTOR: ["Former mentor", "Cựu cố vấn"],
};

const types: Record<ResearchPortfolioPublication["type"], [string, string]> = {
  JOURNAL_ARTICLE: ["Journal article", "Bài báo tạp chí"], CONFERENCE_PAPER: ["Conference paper", "Bài báo hội nghị"],
  WORKSHOP_PAPER: ["Workshop paper", "Bài báo hội thảo"], BOOK_CHAPTER: ["Book chapter", "Chương sách"],
  PREPRINT: ["Preprint", "Bản tiền ấn phẩm"], DATASET: ["Dataset", "Bộ dữ liệu"],
  RESEARCH_SOFTWARE: ["Research software", "Phần mềm nghiên cứu"], TECHNICAL_REPORT: ["Technical report", "Báo cáo kỹ thuật"],
  UNPUBLISHED_MANUSCRIPT: ["Unpublished manuscript", "Bản thảo chưa công bố"], OTHER: ["Other work", "Tài liệu khác"],
};

export const researchRoleLabel = (role: ProfileProjectRole, language: string) => roles[role][language === "vi" ? 1 : 0];

export function mentorshipHistoryLabel(status: MentorshipHistoryStatus, language: string) {
  const labels: Record<MentorshipHistoryStatus, [string, string]> = {
    ACTIVE: ["Active mentorship", "Đang hướng dẫn"],
    COMPLETED: ["Mentorship completed", "Đã hoàn thành hướng dẫn"],
    ENDED_EARLY: ["Mentorship ended early", "Hướng dẫn kết thúc sớm"],
    ENDED: ["Mentorship ended", "Đã kết thúc hướng dẫn"],
  };
  return labels[status][language === "vi" ? 1 : 0];
}

export function ResearchTeamCounts({ value }: { value: PublicProjectTeamCounts }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const labels = [
    value.members > 0 && value.members + (vi ? " thành viên" : value.members === 1 ? " active member" : " active members"),
    value.formerMembers > 0 && value.formerMembers + (vi ? " cựu thành viên" : value.formerMembers === 1 ? " former member" : " former members"),
    value.mentors > 0 && value.mentors + (vi ? " cố vấn" : value.mentors === 1 ? " active mentor" : " active mentors"),
    value.formerMentors > 0 && value.formerMentors + (vi ? " cựu cố vấn" : value.formerMentors === 1 ? " former mentor" : " former mentors"),
  ].filter(Boolean);
  return <p className="text-sm text-muted-foreground">{labels.join(" · ")}</p>;
}

export function PublicationRow({ item }: { item: ResearchPortfolioPublication }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const sources: Record<string, string> = {
    LUMIGAP: "LumiGap", LUMIGAP_CORPUS: vi ? "Kho LumiGap" : "LumiGap corpus", CROSSREF: "Crossref",
    OPENALEX: "OpenAlex", MANUAL_REFERENCE: vi ? "Tham chiếu tự khai báo" : "Manual reference",
    FEATURED_WORK: vi ? "Công trình được ghim" : "Featured work",
  };
  return (
    <article className="space-y-1 break-words py-3.5">
      <h3 className="font-medium">
        {item.href ? <a className="underline-offset-4 hover:underline" href={item.href} target="_blank" rel="noreferrer">{item.title} <ExternalLink className="ml-1 inline size-3" aria-hidden /></a> : item.title}
      </h3>
      <p className="text-sm text-muted-foreground">{[types[item.type][vi ? 1 : 0], item.venue, item.year].filter(Boolean).join(" · ")}</p>
      {item.authors?.length ? <p className="text-sm text-muted-foreground">{item.authors.join(", ")}</p> : null}
      {item.doi && <p className="break-all text-xs text-muted-foreground">DOI {item.doi}</p>}
      <p className="text-xs text-muted-foreground">
        {item.sources.map(source => sources[source] ?? source).join(" + ")}
        {" · "}{item.metadataVerification === "EXTERNAL_METADATA" ? (vi ? "Đã đối chiếu siêu dữ liệu" : "Metadata matched") : (vi ? "Tự khai báo" : "Self-declared")}
        {item.authorship === "ORCID_ASSERTION" && (vi ? " · Tác giả theo hồ sơ ORCID" : " · Authorship asserted in ORCID")}
        {item.authorship === "IDENTIFIER_MATCH" && (vi ? " · Mã tác giả khớp nguồn xuất bản" : " · Author identifier matched to publisher metadata")}
      </p>
    </article>
  );
}

const outputKinds: Record<string, [string, string]> = {
  DATASET: ["Dataset", "Bộ dữ liệu"], SOURCE_CODE: ["Source code", "Mã nguồn"], EXPERIMENT_RESULT: ["Experiment result", "Kết quả thực nghiệm"],
  NOTEBOOK: ["Notebook", "Notebook"], AI_MODEL: ["AI model", "Mô hình AI"], RESEARCH_SOFTWARE: ["Research software", "Phần mềm nghiên cứu"],
  FIGURE_TABLE: ["Figure or table", "Hình hoặc bảng"], RESEARCH_REPORT: ["Research report", "Báo cáo nghiên cứu"],
  MANUSCRIPT_ARTIFACT: ["Manuscript material", "Tài liệu bản thảo"], OTHER: ["Research output", "Sản phẩm nghiên cứu"],
};

export function ResearchOutputRow({ item }: { item: PublicResearchOutput }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const exposure = item.exposure === "METADATA" ? (vi ? "Chỉ thông tin giới thiệu" : "Metadata only")
    : item.exposure === "PRIVATE" ? (vi ? "Riêng tư" : "Private") : (vi ? "Liên kết bên ngoài" : "External link");
  return (
    <article className="space-y-1 break-words py-3.5">
      <h3 className="font-medium">{item.href ? <a className="underline-offset-4 hover:underline" href={item.href} target="_blank" rel="noreferrer">
        {item.title} <ExternalLink className="ml-1 inline size-3" aria-hidden /></a> : item.title}</h3>
      <p className="text-sm text-muted-foreground">{[(outputKinds[item.kind] ?? outputKinds.OTHER!)[vi ? 1 : 0], item.versionLabel, exposure, item.provenance === "EXTERNAL_SOURCE" ? (vi ? "Nguồn bên ngoài" : "External source") : undefined, item.license].filter(Boolean).join(" · ")}</p>
      {item.description && <p className="whitespace-pre-wrap text-sm">{item.description}</p>}
      {item.doi && <p className="break-all text-xs text-muted-foreground">DOI {item.doi}</p>}
      {item.commitSha && <p className="break-all text-xs text-muted-foreground">Commit {item.commitSha}</p>}
      {item.contributors?.length ? <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span>{vi ? "Đóng góp đã xác nhận" : "Confirmed contributors"}</span>
        {item.contributors.map(person => <Link key={person.href} to={person.href} className="text-primary hover:underline">{person.name}</Link>)}
      </p> : null}
    </article>
  );
}
