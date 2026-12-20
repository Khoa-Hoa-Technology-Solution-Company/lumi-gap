import { buildCreditStatement } from "../submission-readiness-model";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  FileCheck,
  Bot,
  Users,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
  Download,
  Plus,
  Trash2,
  Copy,
  BookOpen,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { projectsApi } from "../api/projects.api";
import type {
  DeclareExternalAiInput,
  ProjectIntegrityOverview,
} from "@trend/shared-types";

const aiPurposeLabels: Record<DeclareExternalAiInput["purpose"], string> = {
  LANGUAGE_POLISH: "Hiệu đính và trau chuốt ngôn ngữ",
  SUMMARY: "Tóm tắt và tổng hợp tài liệu",
  ANALYSIS: "Hỗ trợ phân tích dữ liệu",
  CODE_ASSISTANCE: "Hỗ trợ viết mã / thuật toán",
  OUTLINE: "Gợi ý dàn ý nghiên cứu",
  SEARCH: "Tìm kiếm tài liệu sơ bộ",
  OTHER: "Mục đích khác",
};

export function SubmissionReadinessPackage({
  projectId,
  currentUserId,
  readOnly = false,
  section,
}: {
  projectId: string;
  currentUserId: string;
  isOwner: boolean;
  readOnly?: boolean;
  section?: "integrity";
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const [activeSubTab, setActiveSubTab] = useState<"authorship" | "credit" | "mentors" | "ai" | "citations" | "export">(section === "integrity" ? "ai" : "authorship");

  // Dispute modal / prompt state
  const [disputeNote, setDisputeNote] = useState("");
  const [showDisputeDialog, setShowDisputeDialog] = useState<"credit" | "authorship" | null>(null);

  // New AI declaration modal state
  const [showAiModal, setShowAiModal] = useState(false);
  const [aiToolName, setAiToolName] = useState("");
  const [aiPurpose, setAiPurpose] = useState<DeclareExternalAiInput["purpose"]>("LANGUAGE_POLISH");
  const [aiDescription, setAiDescription] = useState("");
  const [aiHumanOversightNote, setAiHumanOversightNote] = useState("");
  const [aiOversightVerified, setAiOversightVerified] = useState(false);
  const [aiScope, setAiScope] = useState("");

  const overviewQuery = useQuery({
    queryKey: ["projects", projectId, "scientific-integrity"],
    queryFn: () => projectsApi.integrityOverview(projectId),
    staleTime: 30_000,
  });

  const confirmCreditMutation = useMutation({
    mutationFn: (vars: { decision: "CONFIRM" | "DISPUTE"; note?: string }) =>
      projectsApi.confirmCredit(projectId, vars),
    onSuccess: () => {
      toast.success("Đã cập nhật trạng thái xác nhận CRediT");
      queryClient.invalidateQueries({ queryKey: ["projects", projectId, "scientific-integrity"] });
      setShowDisputeDialog(null);
      setDisputeNote("");
    },
    onError: (e: any) => toast.error(e.response?.data?.error?.message ?? "Không thể xác nhận CRediT"),
  });

  const confirmAuthorshipMutation = useMutation({
    mutationFn: (vars: { decision: "CONFIRM" | "DISPUTE"; note?: string }) =>
      projectsApi.confirmAuthorship(projectId, vars),
    onSuccess: () => {
      toast.success("Đã cập nhật trạng thái xác nhận Đồng tác giả");
      queryClient.invalidateQueries({ queryKey: ["projects", projectId, "scientific-integrity"] });
      setShowDisputeDialog(null);
      setDisputeNote("");
    },
    onError: (e: any) => toast.error(e.response?.data?.error?.message ?? "Không thể xác nhận đồng tác giả"),
  });

  const declareAiMutation = useMutation({
    mutationFn: (data: DeclareExternalAiInput) => projectsApi.declareExternalAi(projectId, data),
    onSuccess: () => {
      toast.success(t("AI disclosure recorded"));
      queryClient.invalidateQueries({ queryKey: ["projects", projectId, "scientific-integrity"] });
      setShowAiModal(false);
      setAiToolName("");
      setAiDescription("");
      setAiHumanOversightNote("");
      setAiOversightVerified(false);
      setAiScope("");
    },
    onError: (e: any) => toast.error(e.response?.data?.error?.message ?? "Lỗi khi khai báo AI"),
  });

  const deleteAiMutation = useMutation({
    mutationFn: (declarationId: string) => projectsApi.deleteExternalAi(projectId, declarationId),
    onSuccess: () => {
      toast.success("Đã xóa khai báo AI");
      queryClient.invalidateQueries({ queryKey: ["projects", projectId, "scientific-integrity"] });
    },
    onError: (e: any) => toast.error(e.response?.data?.error?.message ?? "Không thể xóa khai báo"),
  });

  const verifyCitationMutation = useMutation({
    mutationFn: (vars: { citationKey: string; action: "VERIFY" | "UNVERIFY" }) =>
      projectsApi.verifyCitation(projectId, vars),
    onSuccess: () => {
      toast.success("Đã cập nhật trạng thái kiểm chứng trích dẫn");
      queryClient.invalidateQueries({ queryKey: ["projects", projectId, "scientific-integrity"] });
    },
    onError: (e: any) => toast.error(e.response?.data?.error?.message ?? "Lỗi cập nhật trích dẫn"),
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-8 shadow-glass">
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  if (!overviewQuery.data || overviewQuery.error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-300">
        <p>Không thể tải thông tin gói hồ sơ nộp bài & liêm chính học thuật.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void overviewQuery.refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }

  const overview: ProjectIntegrityOverview = overviewQuery.data;
  const checklist = overview.submissionChecklist;

  const currentMemberCredit = overview.contributions.members.find(m => m.userId === currentUserId);
  const currentAuthorItem = overview.contributions.authors.find(a => a.userId === currentUserId);

  // Filter mentors from access roles
  const mentors = overview.access.roles.filter(r => r.projectRole === "MENTOR");

  function exportManifestBundle() {
    const bundle = {
      projectTitle: overview.projectTitle,
      projectId: overview.projectId,
      exportedAt: new Date().toISOString(),
      disclaimer: "LumiGap Research Package. Note: Direct external submissions (e.g. EasyChair, OpenReview) require manual submission by corresponding author.",
      authorship: overview.contributions.authors.map(a => ({
        order: a.order,
        name: a.name,
        email: a.email,
        isCorresponding: a.isCorresponding,
        creditRoles: a.creditRoles,
        status: a.confirmationStatus,
      })),
      creditRolesSummary: overview.contributions.members.map(m => ({
        name: m.name,
        email: m.email,
        roles: m.creditRoles,
        status: m.confirmationStatus,
      })),
      mentorAcknowledgments: mentors.map(m => ({
        name: m.name,
        email: m.email,
        role: "Research Mentor & Academic Advisor",
        acknowledgmentNote: "We thank the mentor for academic guidance and constructive feedback.",
      })),
      aiTransparency: {
        summary: overview.aiTransparency.declarationSummaryMarkdown,
        declarations: overview.aiTransparency.items,
      },
      citationsSummary: {
        total: overview.citations.totalCount,
        valid: overview.citations.validCount,
        unverified: overview.citations.unverifiedCount,
      },
      submissionChecklist: overview.submissionChecklist,
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lumigap-submission-package-${projectId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Đã tải xuống gói hồ sơ bài báo (JSON Bundle)");
  }

  function copyCreditStatement() {
    const statement = buildCreditStatement(overview.contributions.authors);
    navigator.clipboard.writeText(statement);
    toast.success("Đã sao chép CRediT Authorship Statement");
  }

  return (
    <div className="space-y-6">
      {/* Top Banner: Readiness Checklist */}
      {!section && <section className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b">
          <div>
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-primary" />
              <h3 className="text-base font-bold text-foreground">
                Hồ sơ tác giả & Sẵn sàng nộp bài (Submission Readiness Package)
              </h3>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Quản lý thông tin tác giả dự kiến, vai trò CRediT, ghi nhận cố vấn và khai báo sử dụng AI. Đây không phải chứng nhận liêm chính hay quyền tác giả.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs h-9"
              onClick={exportManifestBundle}
            >
              <Download className="h-3.5 w-3.5" />
              Xuất gói hồ sơ (JSON)
            </Button>
            <Button
              size="sm"
              className="gap-1.5 text-xs h-9"
              onClick={copyCreditStatement}
            >
              <Copy className="h-3.5 w-3.5" />
              Sao chép CRediT Statement
            </Button>
          </div>
        </div>

        {/* Readiness Indicators */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={`rounded-lg border p-3 text-xs space-y-1 ${checklist.authorshipReady ? "bg-emerald-500/10 border-emerald-300 dark:border-emerald-800" : "bg-amber-500/10 border-amber-300 dark:border-amber-800"}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Users className="h-4 w-4 text-primary" /> Tác giả & Thứ tự
              </span>
              {checklist.authorshipReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-600" />
              )}
            </div>
            <p className="text-muted-foreground text-[11px]">
              {checklist.authorshipWarning ?? "Tất cả tác giả đã đồng thuận thứ tự."}
            </p>
          </div>

          <div className={`rounded-lg border p-3 text-xs space-y-1 ${checklist.aiDeclarationsReady ? "bg-emerald-500/10 border-emerald-300 dark:border-emerald-800" : "bg-amber-500/10 border-amber-300 dark:border-amber-800"}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Bot className="h-4 w-4 text-primary" /> Minh bạch AI
              </span>
              {checklist.aiDeclarationsReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-600" />
              )}
            </div>
            <p className="text-muted-foreground text-[11px]">
              {checklist.aiWarning ?? `${overview.aiTransparency.manualDeclarationsCount} công cụ đã khai báo.`}
            </p>
          </div>

          <div className={`rounded-lg border p-3 text-xs space-y-1 ${checklist.citationsReady ? "bg-emerald-500/10 border-emerald-300 dark:border-emerald-800" : "bg-amber-500/10 border-amber-300 dark:border-amber-800"}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <FileCheck className="h-4 w-4 text-primary" /> Kiểm chứng trích dẫn
              </span>
              {checklist.citationsReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-600" />
              )}
            </div>
            <p className="text-muted-foreground text-[11px]">
              {checklist.citationsWarning ?? `${overview.citations.validCount}/${overview.citations.totalCount} trích dẫn chuẩn xác.`}
            </p>
          </div>

          <div className={`rounded-lg border p-3 text-xs space-y-1 ${checklist.readyForOfficialSubmission ? "bg-emerald-500/10 border-emerald-300 dark:border-emerald-800" : "bg-blue-500/10 border-blue-300 dark:border-blue-800"}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Sẵn sàng nộp bài
              </span>
              {checklist.readyForOfficialSubmission ? (
                <Badge className="bg-emerald-600 text-white text-[10px] h-5">SẴN SÀNG</Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] h-5">ĐANG HOÀN TẤT</Badge>
              )}
            </div>
            <p className="text-muted-foreground text-[11px]">
              {checklist.readyForOfficialSubmission ? "Các mục kiểm tra đã hoàn tất. Tác giả cần đối chiếu thêm yêu cầu của nơi nộp." : "Còn các mục cần đối soát trước khi nộp."}
            </p>
          </div>
        </div>

        {/* Ethical Submission Notice */}
        <div className="mt-4 rounded-lg border border-amber-300/60 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Lưu ý nộp bài và quyền tác giả học thuật:</p>
            <p className="text-[11px] leading-relaxed">
              1. <strong>Tách biệt cố vấn và tác giả:</strong> Giảng viên và Mentor không tự động được đưa vào danh sách tác giả trừ khi có đóng góp học thuật thực chất được nhóm sinh viên đồng thuận theo chuẩn ICMJE. Sự hướng dẫn của Mentor được ghi nhận trang trọng trong mục <em>Lời cảm ơn (Acknowledgments)</em>.
              <br />
              2. <strong>Quy trình nộp hội nghị:</strong> LumiGap cung cấp hồ sơ bài báo hoàn chỉnh và đã kiểm chứng. LumiGap <em>không tự động nộp bài sang các hội nghị bên ngoài</em> (như EasyChair, OpenReview) nếu không có ủy quyền trực tiếp từ tác giả liên hệ.
            </p>
          </div>
        </div>
      </section>}

      {/* Navigation Tabs */}
      {section === "integrity" ? (
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border/70 bg-muted/50 p-1">
          {[
            { key: "ai" as const, label: `Minh bạch AI (${overview.aiTransparency.items.length})`, Icon: Bot },
            { key: "citations" as const, label: `Kiểm chứng trích dẫn (${overview.citations.totalCount})`, Icon: FileCheck },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveSubTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${activeSubTab === key
                ? "bg-background text-foreground shadow-2xs ring-1 ring-border/70 font-semibold"
                : "text-muted-foreground hover:text-foreground"
                }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap border-b border-border/80 gap-2">
          {[
            { key: "authorship", label: `Danh sách tác giả (${overview.contributions.authors.length})` },
            { key: "credit", label: `Vai trò CRediT (${overview.contributions.members.length})` },
            { key: "mentors", label: `Ghi nhận Cố vấn (${mentors.length})` },
            { key: "ai", label: `Minh bạch AI (${overview.aiTransparency.items.length})` },
            { key: "citations", label: `Kiểm chứng trích dẫn (${overview.citations.totalCount})` },
          ].map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveSubTab(tab.key as any)}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${activeSubTab === tab.key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Tab 1: Authorship Registry & Order */}
      {activeSubTab === "authorship" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-foreground">
              Thứ tự tác giả và Xác nhận đồng tác giả (Authorship Order)
            </h4>
            {currentAuthorItem && currentAuthorItem.confirmationStatus === "PENDING" && !readOnly && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8"
                  onClick={() => confirmAuthorshipMutation.mutate({ decision: "CONFIRM" })}
                  disabled={confirmAuthorshipMutation.isPending}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  Xác nhận vị trí tác giả của tôi
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-8 text-destructive border-destructive/30 hover:bg-destructive/15"
                  onClick={() => setShowDisputeDialog("authorship")}
                >
                  <AlertCircle className="h-3.5 w-3.5 mr-1" />
                  Gửi khiếu nại / Ý kiến khác
                </Button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] overflow-hidden shadow-glass">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b text-muted-foreground font-semibold">
                <tr>
                  <th className="py-3 px-4 w-16">Thứ tự</th>
                  <th className="py-3 px-4">Tác giả</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Vai trò chính</th>
                  <th className="py-3 px-4">Trạng thái xác nhận</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {overview.contributions.authors.map(author => (
                  <tr key={author.userId} className={author.userId === currentUserId ? "bg-primary/5" : undefined}>
                    <td className="py-3 px-4 font-bold text-primary">#{author.order}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{author.name}</span>
                        {author.isCorresponding && (
                          <Badge variant="secondary" className="text-[10px] py-0 px-1.5 bg-blue-500/10 text-blue-700 border-blue-200">
                            Tác giả liên hệ
                          </Badge>
                        )}
                        {author.userId === currentUserId && (
                          <Badge variant="outline" className="text-[10px] py-0 px-1.5">Bạn</Badge>
                        )}
                      </div>
                      {author.rationale && (
                        <p className="text-[11px] text-muted-foreground mt-0.5">{author.rationale}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">{author.email}</td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {author.creditRoles?.slice(0, 3).map(r => (
                          <Badge key={r} variant="outline" className="text-[10px] py-0 px-1.5">
                            {r}
                          </Badge>
                        ))}
                        {author.creditRoles?.length > 3 && (
                          <span className="text-[10px] text-muted-foreground self-center">
                            +{author.creditRoles.length - 3} vai trò
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {author.confirmationStatus === "CONFIRMED" ? (
                        <Badge className="bg-emerald-500/15 text-emerald-800 border-emerald-300 dark:text-emerald-300 text-[11px]">
                          <CheckCircle2 className="h-3 w-3 mr-1" /> Đã xác nhận
                        </Badge>
                      ) : author.confirmationStatus === "DISPUTED" ? (
                        <Badge className="bg-rose-500/15 text-rose-800 border-rose-300 dark:text-rose-300 text-[11px]">
                          <AlertCircle className="h-3 w-3 mr-1" /> Có khiếu nại
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-700 border-amber-300 text-[11px]">
                          Chờ xác nhận
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 2: CRediT Contributions Matrix */}
      {activeSubTab === "credit" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                Phân định vai trò đóng góp CRediT (Contributor Roles Taxonomy)
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Chuẩn mực 14 vai trò khoa học để đảm bảo minh bạch, không ai bị lãng quên hoặc nhận vơ công lao.
              </p>
            </div>
            {currentMemberCredit && currentMemberCredit.confirmationStatus === "PENDING" && !readOnly && (
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8"
                onClick={() => confirmCreditMutation.mutate({ decision: "CONFIRM" })}
                disabled={confirmCreditMutation.isPending}
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                Xác nhận vai trò của tôi
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {overview.contributions.members.map(member => (
              <div
                key={member.userId}
                className={`rounded-xl border p-4 bg-card space-y-3 ${member.userId === currentUserId ? "border-primary/40 ring-1 ring-primary/20" : "border-border"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-sm text-foreground">{member.name}</span>
                    <span className="text-xs text-muted-foreground block">{member.email}</span>
                  </div>
                  {member.confirmationStatus === "CONFIRMED" ? (
                    <Badge className="bg-emerald-500/15 text-emerald-800 border-emerald-300 text-[11px]">
                      Đã xác nhận
                    </Badge>
                  ) : member.confirmationStatus === "DISPUTED" ? (
                    <Badge className="bg-rose-500/15 text-rose-800 border-rose-300 text-[11px]">
                      Đang khiếu nại
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-amber-700 border-amber-300 text-[11px]">
                      Chờ xác nhận
                    </Badge>
                  )}
                </div>

                <div>
                  <h5 className="text-[11px] font-semibold uppercase text-muted-foreground mb-1.5">
                    Các vai trò CRediT ({member.creditRoles.length}):
                  </h5>
                  <div className="flex flex-wrap gap-1.5">
                    {member.creditRoles.map(role => (
                      <Badge key={role} variant="secondary" className="text-xs py-0.5 px-2">
                        {role}
                      </Badge>
                    ))}
                  </div>
                </div>

                {member.externalContribution && (
                  <p className="text-xs text-muted-foreground bg-muted/20 p-2 rounded border">
                    {member.externalContribution}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tab 3: Mentor Acknowledgments */}
      {activeSubTab === "mentors" && (
        <section className="space-y-4">
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs space-y-1">
            <h4 className="font-semibold text-sm text-primary flex items-center gap-2">
              <BookOpen className="h-4 w-4" />
              Nguyên tắc Đạo đức Xuất bản (COPE/ICMJE) về Giảng viên Hướng dẫn
            </h4>
            <p className="text-muted-foreground leading-relaxed">
              Theo quy chuẩn quốc tế, hoạt động hướng dẫn khoa học, góp ý bản thảo, hoặc cung cấp tài nguyên thông thường được ghi nhận trang trọng trong phần <strong>Lời cảm ơn (Acknowledgments)</strong>. Giảng viên chỉ đứng tên đồng tác giả khi trực tiếp tham gia nghiên cứu thực chất và cùng chịu trách nhiệm học thuật về toàn bộ nội dung.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mentors.length === 0 ? (
              <p className="text-xs text-muted-foreground italic col-span-2 py-6 text-center">
                Dự án chưa gán Mentor cố vấn chính thức.
              </p>
            ) : (
              mentors.map(mentor => (
                <div key={mentor.userId} className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-4 space-y-3 shadow-glass">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-sm text-foreground">{mentor.name}</span>
                      <span className="text-xs text-muted-foreground block">{mentor.email}</span>
                    </div>
                    <Badge variant="outline" className="text-blue-700 border-blue-300 bg-blue-50/50 text-[11px]">
                      Cố vấn học thuật
                    </Badge>
                  </div>

                  <div className="rounded-lg bg-muted/20 p-3 text-xs space-y-1">
                    <span className="font-medium text-foreground block">Đoạn ghi nhận trong bài báo (Draft Acknowledgment):</span>
                    <p className="italic text-muted-foreground">
                      “We express our sincere gratitude to {mentor.name} for their dedicated guidance, constructive review, and valuable discussions throughout this research.”
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Tab 4: AI Transparency Declarations */}
      {activeSubTab === "ai" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                Khai báo sử dụng AI hỗ trợ (AI Transparency & Ethics Disclosure)
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Khai báo công cụ, mục đích, phạm vi hỗ trợ và người kiểm tra. Khai báo không thay thế trách nhiệm của người nghiên cứu.
                {(overview.aiTransparency.manualDeclarationsCount > 0 || overview.aiTransparency.platformRunsCount > 0) && (
                  <span className="ml-1.5 text-foreground/80 font-medium">
                    ({overview.aiTransparency.manualDeclarationsCount} khai báo thủ công · {overview.aiTransparency.platformRunsCount} lượt AI hệ thống)
                  </span>
                )}
              </p>
            </div>
            {!readOnly && (
              <Button size="sm" className="text-xs h-8 gap-1.5" onClick={() => setShowAiModal(true)}>
                <Plus className="h-3.5 w-3.5" />
                Thêm khai báo AI
              </Button>
            )}
          </div>

          {/* AI Declarations List */}
          <div className="space-y-3">
            {overview.aiTransparency.items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-muted/20 px-5 py-6 text-center text-xs text-muted-foreground">
                Chưa có công cụ AI bên ngoài nào được khai báo cho nghiên cứu này.
              </div>
            ) : (
              overview.aiTransparency.items.map(item => (
                <div key={item.id} className="rounded-lg border border-border bg-background p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-primary" />
                      <span className="font-semibold text-sm text-foreground">{item.toolName}</span>
                      <span className="text-muted-foreground">{t(item.source === "PLATFORM" ? "researchContribution.SYSTEM_RECORDED" : "recognition.source.SELF_DECLARED")}</span>
                      <Badge variant="outline" className="text-[10px]">
                        Mục đích: {aiPurposeLabels[item.purpose] ?? item.purpose}
                      </Badge>
                    </div>
                    {!readOnly && item.source === "MANUAL_EXTERNAL" && item.userId === currentUserId && (
                      <button
                        type="button"
                        aria-label="Rút lại khai báo AI của tôi"
                        className="text-muted-foreground hover:text-destructive p-1"
                        onClick={() => deleteAiMutation.mutate(item.id)}
                        disabled={deleteAiMutation.isPending}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <p className="text-foreground leading-relaxed">{item.purposeDescription}</p>
                  {item.affectedScope && <p className="text-muted-foreground">Phạm vi đã khai báo: {item.affectedScope}</p>}

                  {(item.humanOversightNote ?? item.verificationNote) && (
                    <div className="rounded bg-muted/20 p-2.5 text-[11px] text-muted-foreground">
                      <strong className="text-foreground block">Kiểm soát con người:</strong>
                      {item.humanOversightNote ?? item.verificationNote}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Tab 5: Citations Integrity */}
      {activeSubTab === "citations" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                Đối soát danh mục trích dẫn ({overview.citations.totalCount} tài liệu)
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Kiểm tra khóa BibTeX, định dạng DOI và đối chiếu với Thư viện dự án. Không thay thế xác minh metadata hoặc tình trạng công bố từ nguồn bên ngoài.
              </p>
            </div>
          </div>

          {overview.citations.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-5 py-6 text-center text-xs text-muted-foreground">
              Chưa tìm thấy trích dẫn nào trong bản thảo LaTeX. Khi bản thảo có lệnh trích dẫn hoặc tệp <code className="font-mono">.bib</code>, danh mục đối soát sẽ hiển thị tại đây.
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-background overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-muted/40 border-b text-muted-foreground font-semibold">
                    <tr>
                      <th className="py-3 px-4 whitespace-nowrap w-[24%]">Khóa trích dẫn (BibTeX Key)</th>
                      <th className="py-3 px-4 whitespace-nowrap w-[32%]">Nhan đề &amp; ghi chú đối soát</th>
                      <th className="py-3 px-4 whitespace-nowrap w-[18%]">DOI / Nguồn</th>
                      <th className="py-3 px-4 whitespace-nowrap w-[14%]">Trạng thái</th>
                      <th className="py-3 px-4 whitespace-nowrap text-right w-[12%]">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {overview.citations.items.map(citation => {
                      const citKey = citation.citationKey ?? citation.key;
                      const citTitle = citation.title ?? citation.bibEntry?.title ?? "Chưa rõ nhan đề";
                      const citDoi = citation.doi ?? citation.bibEntry?.doi ?? null;
                      const citStatus = citation.status ?? (citation.issueKind === "NONE" ? "VALID" : ["MISSING_FROM_BIB", "DUPLICATE_KEY", "METADATA_MISMATCH"].includes(citation.issueKind) ? "BROKEN" : "PENDING");
                      const isRowPending = verifyCitationMutation.isPending && verifyCitationMutation.variables?.citationKey === citKey;
                      const isMissingOrDuplicate = citation.issueKind === "MISSING_FROM_BIB" || citation.issueKind === "DUPLICATE_KEY";
                      return (
                        <tr key={citKey} className="hover:bg-muted/25 transition-colors">
                          <td className="py-3 px-4 align-top">
                            <div className="font-mono font-semibold text-primary max-w-[220px] truncate" title={citKey}>
                              {citKey}
                            </div>
                            {citation.filePath && (
                              <div className="mt-0.5 text-[11px] text-muted-foreground font-mono truncate max-w-[220px]" title={`${citation.filePath}:${citation.line}`}>
                                {citation.filePath}:{citation.line}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top">
                            <div className="font-medium text-foreground max-w-[300px] truncate" title={citTitle}>
                              {citTitle}
                            </div>
                            {citation.issueMessage && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground max-w-[300px] truncate" title={citation.issueMessage}>
                                {citation.issueMessage}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top">
                            {citDoi ? (
                              <span className="inline-block font-mono text-[11px] text-muted-foreground max-w-[170px] truncate" title={citDoi}>
                                {citDoi}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground/75 whitespace-nowrap">
                                Không có DOI
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top whitespace-nowrap">
                            {citStatus === "VALID" ? (
                              <Badge
                                title={citation.issueMessage}
                                className="whitespace-nowrap bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300 dark:border-emerald-500/40 text-[11px] font-medium px-2.5 py-0.5"
                              >
                                Đã xác nhận
                              </Badge>
                            ) : citStatus === "BROKEN" ? (
                              <Badge
                                title={citation.issueMessage}
                                className="whitespace-nowrap bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300 dark:border-rose-500/40 text-[11px] font-medium px-2.5 py-0.5"
                              >
                                {citation.issueKind === "MISSING_FROM_BIB" ? "Thiếu trong .bib" : "Lỗi trích dẫn"}
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                title={citation.issueMessage}
                                className="whitespace-nowrap bg-amber-500/10 text-amber-700 border-amber-500/35 dark:text-amber-300 dark:border-amber-500/40 text-[11px] font-medium px-2.5 py-0.5"
                              >
                                Chờ kiểm chứng
                              </Badge>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                            {!readOnly && (
                              isMissingOrDuplicate ? (
                                <span
                                  className="inline-block text-[11px] text-muted-foreground"
                                  title={citation.issueMessage}
                                >
                                  Cần bổ sung .bib
                                </span>
                              ) : (
                                <Button
                                  size="sm"
                                  variant={citStatus === "VALID" ? "ghost" : "outline"}
                                  className="h-7 text-xs px-2.5 whitespace-nowrap"
                                  onClick={() => verifyCitationMutation.mutate({
                                    citationKey: citKey,
                                    action: citStatus === "VALID" ? "UNVERIFY" : "VERIFY",
                                  })}
                                  disabled={verifyCitationMutation.isPending}
                                >
                                  {isRowPending
                                    ? "Đang lưu…"
                                    : citStatus === "VALID"
                                      ? "Hủy xác nhận"
                                      : "Xác nhận nguồn"}
                                </Button>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Modal: Add AI Declaration */}
      {showAiModal && (
        <Dialog open onOpenChange={value => { if (!value && !declareAiMutation.isPending) setShowAiModal(false); }}><DialogContent className="max-w-lg space-y-4">
          <DialogHeader><DialogTitle>Khai báo công cụ AI sử dụng trong nghiên cứu</DialogTitle><DialogDescription>Công cụ, mục đích và phạm vi hỗ trợ được lưu như thông tin khai báo của bạn.</DialogDescription></DialogHeader>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="contribution-ai-tool" className="font-semibold block mb-1">Tên công cụ AI</label>
              <Input
                id="contribution-ai-tool" maxLength={120}
                className="text-xs h-9"
                placeholder="Nhập tên công cụ..."
                value={aiToolName}
                onChange={e => setAiToolName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="contribution-ai-purpose" className="font-semibold block mb-1">Mục đích sử dụng chính</label>
              <select
                id="contribution-ai-purpose"
                className="w-full rounded-md border border-input bg-background p-2 text-xs"
                value={aiPurpose}
                onChange={e => setAiPurpose(e.target.value as DeclareExternalAiInput["purpose"])}
              >
                <option value="LANGUAGE_POLISH">Hiệu đính và trau chuốt ngôn ngữ (Language Polish)</option>
                <option value="SUMMARY">Tóm tắt và tổng hợp tài liệu (Literature Summary)</option>
                <option value="ANALYSIS">Hỗ trợ phân tích dữ liệu</option>
                <option value="CODE_ASSISTANCE">Hỗ trợ viết mã / thuật toán (Code Assistance)</option>
                <option value="OUTLINE">Gợi ý dàn ý nghiên cứu (Outline)</option>
                <option value="SEARCH">Tìm kiếm tài liệu sơ bộ (Search)</option>
                <option value="OTHER">Mục đích khác</option>
              </select>
            </div>

            <div>
              <label htmlFor="contribution-ai-description" className="font-semibold block mb-1">Mô tả cụ thể cách thức sử dụng</label>
              <textarea
                id="contribution-ai-description" maxLength={2000}
                className="w-full rounded-md border border-input bg-background p-2 text-xs min-h-20"
                placeholder="Mô tả phạm vi văn bản hoặc mã nguồn mà AI tham gia hỗ trợ..."
                value={aiDescription}
                onChange={e => setAiDescription(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="contribution-ai-oversight" className="font-semibold block mb-1">Ghi chú về kiểm soát của con người (Human Oversight)</label>
              <textarea
                id="contribution-ai-oversight" maxLength={2000}
                className="w-full rounded-md border border-input bg-background p-2 text-xs min-h-16"
                placeholder="Tác giả đã trực tiếp đọc lại, đối chiếu dữ liệu và chịu toàn bộ trách nhiệm về nội dung..."
                value={aiHumanOversightNote}
                onChange={e => setAiHumanOversightNote(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="contribution-ai-scope" className="font-semibold block mb-1">
                Phạm vi nội dung hoặc phiên bản liên quan
              </label>
              <Input
                id="contribution-ai-scope"
                maxLength={500}
                className="text-xs h-9"
                placeholder="VD: Phần Tổng quan tài liệu, phiên bản v2..."
                value={aiScope}
                onChange={event => setAiScope(event.target.value)}
              />
            </div>
            <label className="flex items-start gap-2 pt-1 cursor-pointer leading-relaxed">
              <input
                type="checkbox"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-primary"
                checked={aiOversightVerified}
                onChange={event => setAiOversightVerified(event.target.checked)}
              />
              <span>Tôi đã kiểm tra phần nội dung được AI hỗ trợ trong phạm vi khai báo.</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <Button variant="outline" size="sm" onClick={() => setShowAiModal(false)}>Hủy</Button>
            <Button
              size="sm"
              onClick={() => declareAiMutation.mutate({
                toolName: aiToolName.trim(),
                purpose: aiPurpose,
                purposeDescription: aiDescription.trim(),
                affectedScope: aiScope.trim() || undefined,
                humanOversightVerified: aiOversightVerified,
                humanOversightNote: aiHumanOversightNote.trim() || undefined,
              })}
              disabled={declareAiMutation.isPending || aiToolName.trim().length < 2 || aiDescription.trim().length < 3}
            >
              Lưu khai báo
            </Button>
          </div>
        </DialogContent></Dialog>
      )}

      {/* Modal: Dispute */}
      {showDisputeDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border bg-[hsl(var(--content-bg))] p-6 shadow-xl space-y-4">
            <h3 className="font-bold text-base text-foreground">Gửi ý kiến khiếu nại / Không đồng thuận</h3>
            <p className="text-xs text-muted-foreground">
              Ý kiến của bạn sẽ được ghi nhận vào lịch sử liêm chính của dự án để nhóm cùng thảo luận và giải quyết trước khi nộp bài.
            </p>

            <textarea
              className="w-full rounded-md border border-input bg-background p-3 text-xs min-h-24"
              placeholder="Nêu rõ lý do bạn không đồng thuận với thứ tự tác giả hoặc vai trò CRediT hiện tại..."
              value={disputeNote}
              onChange={e => setDisputeNote(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => { setShowDisputeDialog(null); setDisputeNote(""); }}>Hủy</Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  if (showDisputeDialog === "authorship") {
                    confirmAuthorshipMutation.mutate({ decision: "DISPUTE", note: disputeNote.trim() });
                  } else {
                    confirmCreditMutation.mutate({ decision: "DISPUTE", note: disputeNote.trim() });
                  }
                }}
                disabled={!disputeNote.trim()}
              >
                Gửi khiếu nại
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
