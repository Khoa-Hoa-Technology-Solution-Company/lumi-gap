import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Check, Copy, Download, FileCheck2, Users } from "lucide-react";
import { toast } from "sonner";
import type { ResearchContributionRecord } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { contributionsApi } from "../api/contributions.api";
import { WorkspaceLoading, WorkspaceError, WorkspacePager, projectSectionHref } from "./workspace-common";
import { ContributionArtifactReference } from "./contribution-artifact-link";
import { ContributionEditor, contributionStatusLabels, creditLabels } from "./work-contributions";
import { activityLabels, activityTypeLabels } from "./contribution-activity";
import { mentorWorkspaceDestination } from "../utils/mentor-workspace-navigation";

function ResearchRecord({ projectId, record, supplement }: { projectId: string; record: ResearchContributionRecord; supplement?: () => void }) {
  const { t, language } = useI18n();
  const { pathname } = useLocation();
  const declarationHref = projectSectionHref(projectId, "contributions", { contributionTab: "declarations", contributionId: record.sourceId });
  const activityTypeLabel = activityTypeLabels[record.type];
  const recordTitle =
    record.type === "CONTRIBUTION_DECLARED"
      ? t("researchContribution.declaredWork")
      : record.type === "MENTOR_REVIEW_SUBMITTED"
        ? t("researchContribution.versionReview")
        : record.type === "MENTOR_FEEDBACK_RECORDED"
          ? t("researchContribution.academicFeedback")
          : activityTypeLabel
            ? t(activityTypeLabel)
            : t(activityLabels[record.category]);

  return (
    <li className="research-contribution-record">
      <header>
        <div className="items-center">
          <strong>{record.actor.name}</strong>
          <span>{t(`researchContribution.${record.participantKind}`)}</span>
        </div>
        <Badge variant="outline" className="text-[11px] font-medium">
          {t(`researchContribution.${record.provenance}`)}
        </Badge>
      </header>
      <p className="research-contribution-record-title">
        {recordTitle}
        {record.artifactVersion !== null ? <small>v{record.artifactVersion}</small> : null}
      </p>
      {record.description ? <p className="contribution-prose">{record.description}</p> : null}
      {record.evidence ? (
        <section className="mt-2">
          <h4 className="text-xs font-medium text-muted-foreground">{t("Evidence and deliverables")}</h4>
          <p className="contribution-prose">{record.evidence}</p>
        </section>
      ) : null}
      {record.suggestedRoles.length ? (
        <p className="research-contribution-role-note">
          {t("researchContribution.inferredRoles")}: {record.suggestedRoles.map(role => t(creditLabels[role])).join(", ")}
        </p>
      ) : null}
      {record.declaredRoles.length ? (
        <p className="research-contribution-role-note">
          {t("researchContribution.declaredRoles")}: {record.declaredRoles.map(role => t(creditLabels[role])).join(", ")} · {t(contributionStatusLabels[record.status] ?? record.status)}
        </p>
      ) : null}
      {record.sourceRecord && record.type === "CONTRIBUTION_DECLARED" && (
        <p className="text-xs text-muted-foreground">{t("Linked to the original research activity")}</p>
      )}
      <footer>
        <time dateTime={record.createdAt}>
          {new Date(record.createdAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}
        </time>
        <div className="flex flex-wrap items-center gap-2.5">
          {record.sourceType === "CONTRIBUTION" ? (
            <Link to={pathname === "/mentor-workspace" ? mentorWorkspaceDestination(declarationHref) : declarationHref}>
              {t("researchContribution.reviewDeclaration")}
            </Link>
          ) : (
            <ContributionArtifactReference projectId={projectId} link={record.link} />
          )}
          {supplement && (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={supplement}>
              {t("Supplement recorded activity")}
            </Button>
          )}
        </div>
      </footer>
    </li>
  );
}

export function ResearchContributionsPanel({ projectId, manuscript = false, readOnly = false }: { projectId: string; manuscript?: boolean; readOnly?: boolean }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const [supplement, setSupplement] = useState<ResearchContributionRecord | null>(null);
  const [copiedStatement, setCopiedStatement] = useState(false);
  const declarationHref = projectSectionHref(projectId, "contributions", { contributionTab: "declarations" });
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("");
  const [scopeKey, setScope] = useState("");
  const [page, setPage] = useState(1);
  const query = {
    page,
    pageSize: 20,
    grouped: "true",
    ...(params.get("artifactKind") && params.get("artifactId")
      ? { artifactKind: params.get("artifactKind"), artifactId: params.get("artifactId") }
      : {}),
    memberId: person || undefined,
    participantKind: kind || undefined,
    scopeKey: manuscript ? scopeKey || undefined : undefined,
  };
  const result = useWorkspaceResource(projectId, "research-contributions", () => contributionsApi.research(projectId, query), query);
  const visibleData = result.isError ? undefined : result.data;
  const statement = useWorkspaceResource(
    projectId,
    "manuscript-contribution-statement",
    () => contributionsApi.statement(projectId, scopeKey),
    scopeKey,
    manuscript && Boolean(scopeKey) && Boolean(visibleData && !visibleData.mentorScoped),
  );
  const selectScope = (key: string) => {
    setScope(key);
    setPerson("");
    setPage(1);
  };
  const showRecords = !manuscript || Boolean(scopeKey);
  const hasLinkedDeclarations = Boolean(
    statement.data &&
      ((statement.data.contributors?.length ?? 0) > 0 || (statement.data.recordVersions?.length ?? 0) > 0),
  );

  const copyStatement = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStatement(true);
      toast.success(isVi ? "Đã sao chép bản kê khai CRediT" : "Copied CRediT statement");
      setTimeout(() => setCopiedStatement(false), 2000);
    } catch {
      toast.error(isVi ? "Không thể sao chép bản kê khai" : "Could not copy statement");
    }
  };

  if (supplement && visibleData) {
    return (
      <ContributionEditor
        projectId={projectId}
        currentUserId={visibleData.currentActorId}
        readOnly={readOnly}
        mentorView={visibleData.mentorScoped}
        suggestedRoles={supplement.suggestedRoles}
        initialParticipantNames={{ [supplement.actor.id]: supplement.actor.name }}
        close={() => setSupplement(null)}
        saved={record => {
          setSupplement(null);
          const next = new URLSearchParams(params);
          next.set("contributionTab", "declarations");
          next.set("contributionId", record.id);
          setParams(next);
        }}
        initialWork={{
          sourceRecord: supplement.sourceRecord,
          title: supplement.description.slice(0, 200) || t("Recorded research work"),
          description: supplement.description,
          workDate: supplement.createdAt,
          source: "WORKSPACE",
          participants: [{ userId: supplement.actor.id, roles: [] }],
          evidenceRefs: [
            ...(supplement.sourceRecord ? [supplement.sourceRecord] : []),
            ...(supplement.link &&
            !(supplement.link.id === supplement.sourceRecord?.id && supplement.link.kind === supplement.sourceRecord.kind)
              ? [supplement.link]
              : []),
          ],
        }}
      />
    );
  }

  return (
    <section data-no-i18n className="contribution-section research-contribution-panel space-y-4">
      {visibleData?.mentorScoped ? (
        <Link className="coord-inline-link" to={pathname === "/mentor-workspace" ? mentorWorkspaceDestination(declarationHref) : declarationHref}>
          {t("researchContribution.declareExternal")}
        </Link>
      ) : null}

      {(manuscript || !!visibleData?.total || person || kind) && (
        <div className="contribution-filters flex flex-wrap items-end gap-3">
          {manuscript ? (
            <label className="grid gap-1 text-xs font-medium text-muted-foreground min-w-[200px]">
              <span>{t("researchContribution.manuscript")}</span>
              <select
                value={scopeKey}
                onChange={e => selectScope(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-normal text-foreground"
              >
                <option value="">{t("researchContribution.chooseManuscript")}</option>
                {visibleData?.manuscripts.map(scope => (
                  <option key={scope.key} value={scope.key}>
                    {scope.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {showRecords && (
            <>
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                <span>{t("researchContribution.participants")}</span>
                <select
                  value={kind}
                  onChange={e => {
                    setKind(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-normal text-foreground"
                >
                  <option value="">{t("researchContribution.allParticipants")}</option>
                  <option value="MEMBER">{t("researchContribution.MEMBER")}</option>
                  <option value="MENTOR">{t("researchContribution.MENTOR")}</option>
                </select>
              </label>
              <Button
                type="button"
                size="sm"
                className="h-9 text-xs"
                variant={person && person === visibleData?.currentActorId ? "secondary" : "outline"}
                disabled={!visibleData}
                onClick={() => {
                  setPerson(person ? "" : visibleData!.currentActorId);
                  setPage(1);
                }}
              >
                {t(person ? "researchContribution.allParticipants" : "My contributions")}
              </Button>
              {person ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-9 text-xs"
                  onClick={() => {
                    setPerson("");
                    setPage(1);
                  }}
                >
                  {t("Clear filters")}
                </Button>
              ) : null}
            </>
          )}
        </div>
      )}

      {result.isLoading ? (
        <WorkspaceLoading />
      ) : result.isError ? (
        <WorkspaceError error={result.error} retry={() => void result.refetch()} />
      ) : !showRecords ? (
        <p className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {t("researchContribution.manuscriptHint")}
        </p>
      ) : (
        <div className="space-y-5">
          {/* In manuscript mode, surface the CRediT Statement status FIRST so users immediately see what's ready */}
          {manuscript && !visibleData?.mentorScoped ? (
            <section className="research-contribution-statement">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <h3>{t("researchContribution.statement")}</h3>
                    <p className="!my-0 text-xs text-muted-foreground">{t("researchContribution.statementHint")}</p>
                  </div>
                </div>
                <Link
                  className="text-xs font-medium text-primary underline-offset-2 hover:underline shrink-0"
                  to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations" })}
                >
                  {t("researchContribution.reviewDeclaration")} →
                </Link>
              </div>

              {statement.isLoading ? (
                <WorkspaceLoading />
              ) : statement.isError ? (
                <WorkspaceError error={statement.error} retry={() => void statement.refetch()} />
              ) : statement.data?.ready ? (
                <div className="mt-3 space-y-3">
                  <pre className="rounded-lg border border-border bg-background p-3.5 text-xs leading-relaxed">
                    {statement.data.statement}
                  </pre>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs bg-background"
                      onClick={() => void copyStatement(statement.data!.statement!)}
                    >
                      {copiedStatement ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedStatement ? (isVi ? "Đã sao chép" : "Copied") : isVi ? "Sao chép bản kê khai" : "Copy statement"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs bg-background"
                      onClick={() => {
                        const url = URL.createObjectURL(new Blob([statement.data!.statement!], { type: "text/plain;charset=utf-8" }));
                        const link = document.createElement("a");
                        link.href = url;
                        link.download = "credit-contribution-statement.txt";
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t("researchContribution.downloadStatement")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  <p className="!my-0 rounded-lg border border-border/70 bg-background px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                    {!hasLinkedDeclarations && isVi
                      ? "Bản thảo này chưa có bản khai CRediT nào được liên kết. Hãy bấm 'Bổ sung từ hoạt động đã ghi nhận' ở danh sách bên dưới để gán vai trò CRediT cho bản thảo."
                      : t("researchContribution.statementPending")}
                  </p>
                  {hasLinkedDeclarations && statement.data?.draftStatement && (
                    <details className="rounded-lg border border-border/70 bg-background px-3.5 py-2 text-xs">
                      <summary className="cursor-pointer font-medium text-foreground">
                        {isVi ? "Xem bản kê khai dự thảo (chưa chốt)" : t("Draft")}
                      </summary>
                      <pre className="mt-2.5 rounded-md bg-muted/35 p-3 text-xs leading-relaxed">
                        {statement.data.draftStatement}
                      </pre>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-2.5 h-8 gap-1.5 text-xs"
                        onClick={() => {
                          const url = URL.createObjectURL(new Blob([statement.data!.draftStatement!], { type: "text/plain;charset=utf-8" }));
                          const link = document.createElement("a");
                          link.href = url;
                          link.download = "draft-contribution-statement.txt";
                          link.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                        }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t("Download draft contribution statement")}
                      </Button>
                    </details>
                  )}
                </div>
              )}
            </section>
          ) : null}

          <div className="space-y-3">
            <p className="contribution-note text-xs text-muted-foreground">{t("researchContribution.evidenceHint")}</p>

            <div className="research-contribution-profiles" aria-label={t("researchContribution.profiles")}>
              {(["MEMBER", "MENTOR"] as const).map(group => {
                const profiles = visibleData?.profiles.filter(profile => profile.participantKind === group) ?? [];
                if (!profiles.length || (kind && kind !== group)) return null;
                return (
                  <section key={group}>
                    <h3>
                      <Users size={15} aria-hidden="true" />
                      {t(`researchContribution.${group}`)}
                    </h3>
                    <ul>
                      {profiles.map(profile => (
                        <li key={`${profile.id}:${group}`}>
                          <button
                            type="button"
                            aria-pressed={person === profile.id}
                            onClick={() => {
                              setPerson(person === profile.id ? "" : profile.id);
                              setPage(1);
                            }}
                          >
                            <strong>{profile.name}</strong>
                            <small>{t("researchContribution.recordCount", { count: profile.recordCount })}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>

            <header className="research-contribution-list-heading">
              <h3 className="text-sm">{t("researchContribution.evidenceRecords")}</h3>
              <span role="status">{t("researchContribution.recordCount", { count: visibleData?.total ?? 0 })}</span>
            </header>

            {!visibleData?.items.length ? (
              <p className="contribution-empty">{t("researchContribution.empty")}</p>
            ) : (
              <ol className="research-contribution-records">
                {visibleData.items.map(record => (
                  <ResearchRecord
                    key={record.id}
                    projectId={projectId}
                    record={record}
                    supplement={!readOnly && record.sourceRecord && record.type !== "CONTRIBUTION_DECLARED" ? () => setSupplement(record) : undefined}
                  />
                ))}
              </ol>
            )}
            <WorkspacePager data={visibleData} page={page} onPage={setPage} />
          </div>
        </div>
      )}
    </section>
  );
}
