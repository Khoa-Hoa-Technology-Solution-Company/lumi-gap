import type {
  MentorshipHistoryStatus,
  ProfileProjectRole,
  PublicProjectTeamCounts,
  PublicResearchOutput,
  ResearchPortfolioPublication,
} from "@trend/shared-types";
import {
  ArrowUpRight,
  BookText,
  Code2,
  Cpu,
  Database,
  FileBarChart2,
  FileText,
  GitCommitHorizontal,
  Package,
  Table2,
  TerminalSquare,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";

const roles: Record<ProfileProjectRole, [string, string]> = {
  OWNER: ["Project owner", "Chủ nhiệm dự án"],
  MEMBER: ["Research member", "Thành viên nghiên cứu"],
  COLLABORATOR: ["Collaborator", "Cộng tác viên"],
  FORMER_MEMBER: ["Former member", "Cựu thành viên"],
  MENTOR: ["Mentor", "Cố vấn"],
  FORMER_MENTOR: ["Former mentor", "Cựu cố vấn"],
};

const types: Record<ResearchPortfolioPublication["type"], [string, string]> = {
  JOURNAL_ARTICLE: ["Journal article", "Bài báo tạp chí"],
  CONFERENCE_PAPER: ["Conference paper", "Bài báo hội nghị"],
  WORKSHOP_PAPER: ["Workshop paper", "Bài báo hội thảo"],
  BOOK_CHAPTER: ["Book chapter", "Chương sách"],
  PREPRINT: ["Preprint", "Bản tiền ấn phẩm"],
  DATASET: ["Dataset", "Bộ dữ liệu"],
  RESEARCH_SOFTWARE: ["Research software", "Phần mềm nghiên cứu"],
  TECHNICAL_REPORT: ["Technical report", "Báo cáo kỹ thuật"],
  UNPUBLISHED_MANUSCRIPT: ["Unpublished manuscript", "Bản thảo chưa công bố"],
  OTHER: ["Other work", "Tài liệu khác"],
};

export const researchRoleLabel = (role: ProfileProjectRole, language: string) =>
  roles[role][language === "vi" ? 1 : 0];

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
    value.members > 0 &&
      value.members +
        (vi ? " thành viên" : value.members === 1 ? " active member" : " active members"),
    value.formerMembers > 0 &&
      value.formerMembers +
        (vi ? " cựu thành viên" : value.formerMembers === 1 ? " former member" : " former members"),
    value.mentors > 0 &&
      value.mentors + (vi ? " cố vấn" : value.mentors === 1 ? " active mentor" : " active mentors"),
    value.formerMentors > 0 &&
      value.formerMentors +
        (vi ? " cựu cố vấn" : value.formerMentors === 1 ? " former mentor" : " former mentors"),
  ].filter(Boolean);

  if (!labels.length) return null;

  return <p className="text-xs text-muted-foreground tabular-nums">{labels.join(" · ")}</p>;
}

export function PublicationRow({ item }: { item: ResearchPortfolioPublication }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const sources: Record<string, string> = {
    LUMIGAP: "LumiGap",
    LUMIGAP_CORPUS: vi ? "Kho LumiGap" : "LumiGap corpus",
    CROSSREF: "Crossref",
    OPENALEX: "OpenAlex",
    MANUAL_REFERENCE: vi ? "Tham chiếu tự khai báo" : "Manual reference",
    FEATURED_WORK: vi ? "Công trình được ghim" : "Featured work",
  };

  return (
    <article className="flex items-start gap-3.5 break-words py-4 first:pt-1 last:pb-1">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground"
        aria-hidden
      >
        <FileText className="size-4" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="text-[14.5px] font-semibold leading-snug text-foreground">
            {item.href ? (
              <a
                className="transition-colors hover:text-primary hover:underline underline-offset-4"
                href={item.href}
                target="_blank"
                rel="noreferrer"
              >
                {item.title}
              </a>
            ) : (
              item.title
            )}
          </h3>
          {item.href && (
            <a
              href={item.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
            >
              <span>{vi ? "Mở bài" : "Open"}</span>
              <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          )}
        </div>

        <p className="text-xs text-muted-foreground tabular-nums">
          {[types[item.type][vi ? 1 : 0], item.venue, item.year].filter(Boolean).join(" · ")}
        </p>

        {item.authors?.length ? (
          <p className="text-xs text-foreground/80">{item.authors.join(", ")}</p>
        ) : null}

        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {item.doi && <span className="break-all font-mono text-[11px]">DOI {item.doi}</span>}
          <span>
            {item.sources.map(source => sources[source] ?? source).join(" + ")}
            {" · "}
            {item.metadataVerification === "EXTERNAL_METADATA"
              ? vi
                ? "Đã đối chiếu siêu dữ liệu"
                : "Metadata matched"
              : vi
                ? "Tự khai báo"
                : "Self-declared"}
            {item.authorship === "ORCID_ASSERTION" &&
              (vi ? " · Tác giả theo hồ sơ ORCID" : " · Authorship asserted in ORCID")}
            {item.authorship === "IDENTIFIER_MATCH" &&
              (vi
                ? " · Mã tác giả khớp nguồn xuất bản"
                : " · Author identifier matched to publisher metadata")}
          </span>
        </p>
      </div>
    </article>
  );
}

const outputKinds: Record<string, [string, string]> = {
  DATASET: ["Dataset", "Bộ dữ liệu"],
  SOURCE_CODE: ["Source code", "Mã nguồn"],
  EXPERIMENT_RESULT: ["Experiment result", "Kết quả thực nghiệm"],
  NOTEBOOK: ["Notebook", "Notebook"],
  AI_MODEL: ["AI model", "Mô hình AI"],
  RESEARCH_SOFTWARE: ["Research software", "Phần mềm nghiên cứu"],
  FIGURE_TABLE: ["Figure or table", "Hình hoặc bảng"],
  RESEARCH_REPORT: ["Research report", "Báo cáo nghiên cứu"],
  MANUSCRIPT_ARTIFACT: ["Manuscript material", "Tài liệu bản thảo"],
  OTHER: ["Research output", "Sản phẩm nghiên cứu"],
};

function outputKindIcon(kind: string) {
  switch (kind) {
    case "DATASET":
      return Database;
    case "SOURCE_CODE":
      return Code2;
    case "NOTEBOOK":
      return BookText;
    case "EXPERIMENT_RESULT":
      return FileBarChart2;
    case "AI_MODEL":
      return Cpu;
    case "RESEARCH_SOFTWARE":
      return TerminalSquare;
    case "FIGURE_TABLE":
      return Table2;
    case "RESEARCH_REPORT":
    case "MANUSCRIPT_ARTIFACT":
      return FileText;
    default:
      return Package;
  }
}

export function ResearchOutputRow({ item }: { item: PublicResearchOutput }) {
  const { language } = useI18n();
  const vi = language === "vi";
  const Icon = outputKindIcon(item.kind);
  const exposure =
    item.exposure === "METADATA"
      ? vi
        ? "Chỉ thông tin giới thiệu"
        : "Metadata only"
      : item.exposure === "PRIVATE"
        ? vi
          ? "Riêng tư"
          : "Private"
        : vi
          ? "Liên kết bên ngoài"
          : "External link";

  const metaParts = [
    (outputKinds[item.kind] ?? outputKinds.OTHER!)[vi ? 1 : 0],
    exposure,
    item.provenance === "EXTERNAL_SOURCE" ? (vi ? "Nguồn bên ngoài" : "External source") : undefined,
    item.license,
  ].filter(Boolean);

  return (
    <article className="flex items-start gap-3.5 break-words py-4 first:pt-1 last:pb-1">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground"
        aria-hidden
      >
        <Icon className="size-4" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-2">
            <h3 className="text-[14.5px] font-semibold leading-snug text-foreground">
              {item.href ? (
                <a
                  className="transition-colors hover:text-primary hover:underline underline-offset-4"
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.title}
                </a>
              ) : (
                item.title
              )}
            </h3>
            <span className="font-mono text-xs text-muted-foreground">{item.versionLabel}</span>
          </div>

          {item.href && (
            <a
              href={item.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
            >
              <span>{vi ? "Mở nguồn" : "Open source"}</span>
              <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          )}
        </div>

        <p className="text-xs text-muted-foreground">{metaParts.join(" · ")}</p>

        {item.description && (
          <p className="pt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground/85">
            {item.description}
          </p>
        )}

        {(item.doi || item.commitSha) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[11px] text-muted-foreground">
            {item.doi && <span className="break-all">DOI {item.doi}</span>}
            {item.commitSha && (
              <span className="inline-flex items-center gap-1 break-all">
                <GitCommitHorizontal className="size-3 shrink-0" aria-hidden />
                {item.commitSha.slice(0, 10)}
              </span>
            )}
          </div>
        )}

        {item.contributors?.length ? (
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-0.5 text-xs text-muted-foreground">
            <span>{vi ? "Đóng góp đã xác nhận:" : "Confirmed contributors:"}</span>
            {item.contributors.map(person => (
              <Link
                key={person.href}
                to={person.href}
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                {person.name}
              </Link>
            ))}
          </p>
        ) : null}
      </div>
    </article>
  );
}
