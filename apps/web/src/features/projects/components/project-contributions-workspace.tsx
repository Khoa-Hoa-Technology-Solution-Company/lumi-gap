import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Award, ClipboardList, Plus } from "lucide-react";
import type { WorkContribution } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { ContributionActivityPanel } from "./contribution-activity";
import { ContributionAllocationPanel } from "./contribution-allocation";
import { PersonalContributionEvidencePanel } from "./personal-contribution-evidence-panel";
import { ResearchContributionsPanel } from "./research-contributions-panel";
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";
import { ContributionOverviewPanel } from "./contribution-overview";
import { ContributionIntegrityIssues } from "./contribution-integrity-issues";
import { UnifiedContributionList } from "./unified-contribution-list";
import { ContributionEditor, WorkDetail } from "./work-contributions";
import "../project-contributions.css";

export function ProjectContributionsWorkspace({ projectId, currentUserId, readOnly, isPublic = false }: {
  projectId: string; currentUserId: string; isOwner: boolean; readOnly: boolean; isPublic?: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [params, setParams] = useSearchParams();
  const tab = params.get("contributionTab") ?? "work";
  const section = ["integrity", "readiness"].includes(tab) ? "integrity" : ["recognition", "credit", "manuscript", "allocation"].includes(tab) ? "credit" : "work";
  const history = ["activity", "history"].includes(tab);
  const projectPath = "/projects/" + encodeURIComponent(projectId);

  async function selectTab(nextKey: string, create = false) {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("contributionTab", nextKey);
    ["contributionId", "newContribution", "editContribution", "memberId", "creditRole", "contributionOrigin", "artifactKind", "artifactId"].forEach(key => next.delete(key));
    if (create) next.set("newContribution", "1");
    setParams(next);
  }

  const creditCreateOpen = section === "credit" && !readOnly && params.get("newContribution") === "1";
  const integrityRecordId = section === "integrity" ? params.get("contributionId") : null;
  const [integrityCorrection, setIntegrityCorrection] = useState<WorkContribution | null>(null);
  const integrityDetail = useWorkspaceResource(
    projectId,
    "work-contribution-detail",
    () => contributionsApi.detail(projectId, integrityRecordId!),
    integrityRecordId,
    Boolean(integrityRecordId),
  );
  const integrityDetailRecord = integrityDetail.isError ? undefined : integrityDetail.data;
  const integrityLinkedEdit = params.get("editContribution") === "1" && integrityDetailRecord?.canManage && integrityDetailRecord.status === "DRAFT" ? integrityDetailRecord : null;
  const integrityEditing = !readOnly ? (integrityCorrection ?? integrityLinkedEdit) : null;

  function closeIntegrityDetail() {
    setIntegrityCorrection(null);
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("contributionId");
      next.delete("editContribution");
      return next;
    }, { replace: true });
  }

  function closeIntegrityEditor(record?: WorkContribution) {
    const closingDirectLinkedEdit = !record && Boolean(integrityLinkedEdit) && !integrityCorrection;
    setIntegrityCorrection(null);
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("editContribution");
      if (record) next.set("contributionId", record.id);
      else if (closingDirectLinkedEdit) next.delete("contributionId");
      return next;
    }, { replace: true });
  }

  function closeCreditEditor() {
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("newContribution");
      return next;
    }, { replace: true });
  }

  const tabIcons = { work: ClipboardList, credit: Award } as const;

  return <div className="contributions-workspace coord-panel" data-no-i18n>
    <header className="coord-heading flex flex-wrap items-start justify-between gap-3">
      <div><h2>{t("researchContribution.research")}</h2><p>{t("contributionFlow.intro")}</p></div>
      <div className="flex items-center gap-2">
        {!readOnly && section === "work" && <Button onClick={() => void selectTab(history ? "work" : tab, true)}><Plus className="h-4 w-4" aria-hidden="true" />{t("contributionFlow.create")}</Button>}
      </div>
    </header>
    <nav className="contribution-tabs" aria-label={t("Contribution sections")}>
      {([["work", "Contributions"], ["credit", "Credit recognition"]] as const).map(([key, label]) => {
        const Icon = tabIcons[key];
        return (
          <button key={key} type="button" aria-current={section === key ? "page" : undefined} onClick={() => void selectTab(key)}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t(label)}</span>
          </button>
        );
      })}
    </nav>
    {section === "integrity" ? <div className="space-y-4">
      <ContributionIntegrityIssues projectId={projectId} />
      {integrityRecordId && !integrityEditing && (
        <Dialog open onOpenChange={open => { if (!open) void canLeaveWorkspace().then(ok => { if (ok) closeIntegrityDetail(); }); }}>
          <DialogContent
            className="w-[calc(100%-1.5rem)] max-w-2xl"
            closeLabel={t("Close")}
            data-no-i18n
            onEscapeKeyDown={event => {
              event.preventDefault();
              void canLeaveWorkspace().then(ok => { if (ok) closeIntegrityDetail(); });
            }}
          >
            <DialogTitle className="pr-9">{t("contributionFlow.detail")}</DialogTitle>
            <DialogDescription className="sr-only">{t("contributionFlow.detailContext")}</DialogDescription>
            {integrityDetail.isLoading ? (
              <WorkspaceLoading />
            ) : integrityDetail.isError ? (
              <WorkspaceError error={integrityDetail.error} retry={() => void integrityDetail.refetch()} />
            ) : integrityDetailRecord ? (
              <WorkDetail
                key={integrityDetailRecord.id + ":" + integrityDetailRecord.version}
                projectId={projectId}
                item={integrityDetailRecord}
                currentUserId={currentUserId}
                readOnly={readOnly || integrityDetailRecord.readOnly}
                edit={integrityDetailRecord.canManage ? () => setIntegrityCorrection(integrityDetailRecord) : undefined}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      )}
      {integrityEditing && (
        <ContributionEditor
          projectId={projectId}
          currentUserId={currentUserId}
          readOnly={readOnly}
          existing={integrityEditing}
          close={() => closeIntegrityEditor()}
          saved={record => closeIntegrityEditor(record)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        <span>
          {isVi
            ? "Khai báo sử dụng AI, kiểm toán trích dẫn và rà soát trước khi nộp được thực hiện theo từng phiên bản trong Bản thảo."
            : "AI disclosures, citation audits, and pre-submission checks are managed per snapshot in the manuscript workspace."}
        </span>
        <Link
          className="shrink-0 font-medium text-primary underline-offset-2 hover:underline"
          to={projectPath + "?tab=manuscripts"}
        >
          {isVi ? "Mở trung tâm liêm chính bản thảo →" : "Open manuscript integrity →"}
        </Link>
      </div>
    </div> : section === "credit" ? (
      tab === "manuscript" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void selectTab("credit")}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Quay lại Ghi nhận công lao" : "Back to Credit recognition"}</span>
            </Button>
          </div>
          <ResearchContributionsPanel projectId={projectId} manuscript readOnly={readOnly} />
        </div>
      ) : tab === "allocation" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void selectTab("credit")}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Quay lại Ghi nhận công lao" : "Back to Credit recognition"}</span>
            </Button>
          </div>
          <ContributionAllocationPanel projectId={projectId} isOwner={false} readOnly onOpenEvidenceTab={() => void selectTab("work")} />
        </div>
      ) : (
        <div className="space-y-4">
          <ContributionOverviewPanel
            projectId={projectId}
            readOnly={readOnly}
            onOpenWork={() => void selectTab("work")}
            onCreateContribution={!readOnly ? () => void selectTab(tab, true) : undefined}
          />
          {creditCreateOpen && (
            <ContributionEditor
              projectId={projectId}
              currentUserId={currentUserId}
              readOnly={readOnly}
              close={closeCreditEditor}
              saved={() => closeCreditEditor()}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
            <span className="leading-relaxed">
              {isVi
                ? "Vai trò CRediT đã xác nhận độc lập sẽ hiển thị trên trang công khai dự án, lưu vào hồ sơ đóng góp cá nhân và dùng đối chiếu khi xác nhận tác giả bản thảo."
                : "Independently confirmed CRediT roles appear on the public project page, stay in personal contribution records, and support manuscript authorship confirmation."}
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 shrink-0">
              <Link
                className="font-medium text-primary underline-offset-2 hover:underline"
                to={isPublic ? `${projectPath}?preview=public` : `${projectPath}?tab=members&team=settings&section=privacy`}
              >
                {isVi ? "Trang công khai dự án" : "Public project page"} →
              </Link>
              <Link
                className="font-medium text-primary underline-offset-2 hover:underline"
                to={projectPath + "?tab=manuscripts"}
              >
                {isVi ? "Xác nhận tác giả bản thảo" : "Manuscript authorship"} →
              </Link>
            </div>
          </div>
        </div>
      )
    ) : history ? <div className="space-y-4">
      <Button type="button" variant="outline" size="sm" onClick={() => void selectTab("work")}>{t("contributionFlow.backToWork")}</Button>
      {tab === "activity" ? <ContributionActivityPanel projectId={projectId} /> : <PersonalContributionEvidencePanel projectId={projectId} />}
    </div> : <div className="space-y-4">
      <ContributionIntegrityIssues projectId={projectId} hideWhenClear />
      <UnifiedContributionList key={projectId} projectId={projectId} currentUserId={currentUserId} readOnly={readOnly} />
    </div>}
  </div>;
}
