import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MENTOR_SUPPORT_AREAS,
  hasMeaningfulResearchText,
  type MentorProjectPreview,
  type NeedScopeConfirmation,
  type NeedScopeConfirmationResponse,
  type ResearchSupportType,
  type ResearchTeamDossier,
} from "@trend/shared-types";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  GraduationCap,
  Loader2,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAcademicProfile } from "@/features/academic-profile/hooks/use-academic-profile";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { discoveryProfileFromDossier, MentorDiscoveryProfile } from "./mentor-discovery-profile";
import { MentoringScopeSelect } from "./mentoring-scope";
import { formatPermissionLabel, formatSupportLabel } from "./research-team-dossier-sheet";
import { canLeaveWorkspace, useUnsavedWorkspace } from "./workspace-common";

export function LecturerProposalDialog({
  project,
  initialDossier,
  onClose,
  onOpenDossier,
  onFallbackLegacyInterest,
}: {
  project: MentorProjectPreview;
  initialDossier?: ResearchTeamDossier;
  onClose: () => void;
  onOpenDossier?: () => void;
  onFallbackLegacyInterest?: () => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const user = useAuthStore(s => s.user);
  const userId = user?.id;
  const cache = useQueryClient();
  const profileQuery = useAcademicProfile(Boolean(userId));
  const profile = profileQuery.data;

  const dossierQuery = useQuery({
    queryKey: ["academic-support", userId, "team-dossier", "lecturer", project.id],
    queryFn: () => academicSupportApi.opportunityDossier(project.id),
    initialData: initialDossier,
    enabled: Boolean(userId && project.id),
    retry: false,
    staleTime: 0,
  });
  const dossier = dossierQuery.isError ? undefined : dossierQuery.data;

  const availableRoles = dossier?.needs.availableRoles ?? [];
  const [offeredAreas, setOfferedAreas] = useState<ResearchSupportType[]>([]);
  const [scopeResponses, setScopeResponses] = useState<Record<string, NeedScopeConfirmationResponse | undefined>>({});
  const teamAreas = dossier?.needs.supportTypes ?? [];
  const sharedNeeds = dossier?.needs.researchSupportNeeds ?? [];
  const supportAreas = [...offeredAreas.filter(area => !teamAreas.includes(area)),
    ...teamAreas.filter(area => scopeResponses[`support-${area.toLowerCase()}`] === "CAN_SUPPORT")];
  const scopeTopics = [
    ...teamAreas.map(area => ({ id: `support-${area.toLowerCase()}`, title: formatSupportLabel(area, language, t), description: undefined, broad: true })),
    ...sharedNeeds.map(need => ({ id: need.scopeId, title: need.title, description: need.description, broad: false })),
  ];
  const needConfirmations = scopeTopics.flatMap<NeedScopeConfirmation>(topic => {
    const response = scopeResponses[topic.id];
    return response && (!topic.broad || response !== "CAN_SUPPORT") ? [{ needId: topic.id, needTitle: topic.title, response }] : [];
  });
  const [message, setMessage] = useState("");
  const [reviewedPolicy, setReviewedPolicy] = useState<string>();
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const lock = useRef(false);

  const hasCapacity = availableRoles.length > 0;

  const trimmedMessage = message.trim();
  const messageValid = trimmedMessage.length >= 20 && hasMeaningfulResearchText(trimmedMessage);
  const prospectivePolicy = dossier?.collaborationTerms.prospectiveAccess ?? null;
  const reviewKey = dossier && prospectivePolicy ? `${dossier.discoveryVersion}:${prospectivePolicy.policyHash}` : undefined;
  const consentConfirmed = Boolean(reviewKey && reviewKey === reviewedPolicy);
  const canFormalPropose = Boolean(dossier?.viewerState?.canPropose && prospectivePolicy?.policyHash);

  useUnsavedWorkspace(Boolean(trimmedMessage));

  const fallbackSupportOptions = scopeTopics.length === 0 ? MENTOR_SUPPORT_AREAS : [];

  const resetRetry = () => {
    if (submitMutation.isError) {
      setIdempotencyKey(crypto.randomUUID());
      submitMutation.reset();
    }
  };

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (useAuthStore.getState().user?.id !== userId) {
        throw new Error("Your account changed. Reopen the proposal before continuing.");
      }
      if (!dossier || !prospectivePolicy?.policyHash || !hasCapacity) {
        throw new Error("Missing proposal preconditions");
      }
      return academicSupportApi.propose(project.id, {
        supportAreas,
        ...(needConfirmations.length ? { needConfirmations } : {}),
        message: trimmedMessage,
        consentConfirmed: true,
        expectedDiscoveryVersion: dossier.discoveryVersion,
        expectedPolicyHash: prospectivePolicy.policyHash,
        idempotencyKey,
      });
    },
    onSuccess: async () => {
      await Promise.all(
        ["mentor-workspace", "academic-support", "notifications", "projects"].map(key =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success(
        isVi
          ? "Đã gửi đề nghị hướng dẫn chính thức. Theo dõi phản hồi trong Đề nghị đã gửi."
          : "Formal mentorship proposal sent. Track the team's response in Sent Proposals.",
      );
      onClose();
    },
  });

  const canSubmit = Boolean(
    canFormalPropose &&
      hasCapacity &&
      (supportAreas.length > 0 || needConfirmations.length > 0) &&
      messageValid &&
      consentConfirmed &&
      !submitMutation.isPending &&
      !dossierQuery.isFetching,
  );

  const close = async () => {
    if (!submitMutation.isPending && (await canLeaveWorkspace())) onClose();
  };

  const lecturerName = profile?.displayName || user?.fullName || "";
  const lecturerMeta = [profile?.positionTitle || profile?.academicTitle, profile?.affiliation?.institutionName || profile?.institution]
    .filter(Boolean)
    .join(" · ");
  const allScopeSupported = scopeTopics.length > 0 && scopeTopics.every(topic => scopeResponses[topic.id] === "CAN_SUPPORT");
  const selectAllScope = () => {
    setScopeResponses(Object.fromEntries(scopeTopics.map(topic => [topic.id, "CAN_SUPPORT" as const])));
    resetRetry();
  };
  const clearAllScope = () => {
    setScopeResponses({});
    resetRetry();
  };
  const compactHeaderProfile = dossier
    ? {
        ...discoveryProfileFromDossier(dossier),
        ...(scopeTopics.length > 0
          ? { supportTypes: [], sharedNeeds: [], mentoringNeeds: "", ongoingSupport: false, supportUndecided: false, sharedCollaboration: undefined }
          : {}),
      }
    : undefined;

  return (
    <Dialog open onOpenChange={open => { if (!open) void close(); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden p-0 sm:max-w-2xl" data-no-i18n>
        <div className="shrink-0 border-b border-border/75 px-6 pt-5 pb-4 pr-12">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-base sm:text-lg font-semibold">
              {isVi ? "Đề nghị hướng dẫn nhóm" : "Offer Mentorship"}
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              {isVi
                ? "Gửi đề nghị hướng dẫn chính thức gắn với phạm vi hỗ trợ và chính sách quyền truy cập đã được chủ dự án phê duyệt."
                : "Send a formal mentorship proposal bound to support scope, and owner-approved prospective access policy."}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={async e => {
            e.preventDefault();
            if (!canSubmit || lock.current) return;
            lock.current = true;
            try {
              await submitMutation.mutateAsync();
            } catch {
              /* Retain input for retry */
            } finally {
              lock.current = false;
            }
          }}
        >
          <div className="flex-1 overflow-y-auto space-y-4 px-6 py-4">
            {dossierQuery.isLoading ? (
              <Skeleton className="h-36 w-full rounded-xl" />
            ) : dossierQuery.isError ? (
              <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive space-y-2">
                <p>{t(mentorshipError(dossierQuery.error))}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void dossierQuery.refetch()}>
                  {t("Try again")}
                </Button>
              </div>
            ) : dossier ? (
              <>
                <section className="space-y-2 border-b border-border/70 pb-3">
                  {compactHeaderProfile && <MentorDiscoveryProfile profile={compactHeaderProfile} compact />}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <GraduationCap className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate">
                        <strong className="font-medium text-foreground">{lecturerName}</strong>
                        {lecturerMeta ? ` · ${lecturerMeta}` : ""}
                        {" · "}
                        {isVi ? "Hồ sơ học thuật tự động đính kèm" : "Academic profile auto-attached"}
                      </span>
                    </span>
                    {onOpenDossier && (
                      <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={onOpenDossier}>
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isVi ? "Xem hồ sơ nhóm" : "View Team Profile"}</span>
                      </Button>
                    )}
                  </div>
                </section>

                {!canFormalPropose ? (
                  <div role="status" className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="font-semibold text-amber-900 dark:text-amber-200">
                          {isVi
                            ? "Chưa thể gửi đề nghị hướng dẫn trực tiếp cho dự án này"
                            : "Direct formal proposal is currently unavailable for this project"}
                        </p>
                        <p className="leading-5 text-foreground/85">
                          {dossier.viewerState?.blockedReason === "PROSPECTIVE_ACCESS_NOT_CONFIGURED"
                            ? isVi
                              ? "Chủ dự án chưa thiết lập Chính sách quyền truy cập dự kiến trong Hồ sơ tìm cố vấn. Để bảo đảm an toàn quyền truy cập, bạn chỉ có thể gửi đề nghị bày tỏ quan tâm hoặc chờ chủ dự án hoàn thiện thiết lập."
                              : "The project owner has not approved a prospective access policy yet. You can send a non-binding support interest or wait for the owner to configure prospective permissions."
                            : dossier.viewerState?.blockedReason === "INCOMING_INVITATION_EXISTS"
                              ? isVi
                                ? "Nhóm này đã gửi lời mời hướng dẫn cho bạn. Vui lòng xem và phản hồi trong Lời mời nhận được."
                                : "This team has already sent you an invitation. Please respond in Received Invitations."
                              : isVi
                                ? "Dự án hiện không còn đủ điều kiện tiếp nhận đề nghị mới (đã có đề nghị chờ xử lý hoặc không còn vị trí trống)."
                                : "This project is currently not eligible for a new direct proposal."}
                        </p>
                      </div>
                    </div>
                    {dossier.viewerState?.blockedReason === "PROSPECTIVE_ACCESS_NOT_CONFIGURED" && onFallbackLegacyInterest ? (
                      <Button type="button" size="sm" variant="outline" onClick={onFallbackLegacyInterest}>
                        {isVi ? "Gửi đề nghị bày tỏ quan tâm (không ràng buộc)" : "Send non-binding support interest"}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <fieldset disabled={submitMutation.isPending} className="space-y-4">
                    {/* Section D — Support Scope */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            {isVi ? "Phạm vi nội dung bạn có thể hỗ trợ *" : "Support scope you can provide *"}
                          </Label>
                          <p className="text-[11px] text-muted-foreground">
                            {isVi ? "Chỉ cần phản hồi ít nhất 1 mục phù hợp (có thể bỏ trống các mục còn lại)." : "Respond to at least 1 relevant item (partial selection supported)."}
                          </p>
                        </div>
                        {scopeTopics.length > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            onClick={allScopeSupported ? clearAllScope : selectAllScope}
                          >
                            {allScopeSupported
                              ? (isVi ? "Bỏ chọn nhanh" : "Clear all")
                              : (isVi ? "Có thể hỗ trợ tất cả" : "Can support all")}
                          </Button>
                        )}
                      </div>
                      {scopeTopics.length > 0 && <div className="divide-y divide-border/70">
                        {scopeTopics.map(topic => <MentoringScopeSelect key={topic.id} {...topic} value={scopeResponses[topic.id]}
                          onChange={response => { setScopeResponses(current => ({ ...current, [topic.id]: response })); resetRetry(); }} />)}
                      </div>}
                      {fallbackSupportOptions.length > 0 && (
                        <div className="grid gap-2 pt-1 sm:grid-cols-2">
                          {fallbackSupportOptions.map(area => <label key={area.id} className="flex items-center gap-2 text-xs">
                            <input type="checkbox" checked={offeredAreas.includes(area.id)} onChange={event => {
                              setOfferedAreas(current => event.target.checked ? [...current, area.id] : current.filter(value => value !== area.id));
                              resetRetry();
                            }} />
                            {formatSupportLabel(area.id, language, t)}
                          </label>)}
                        </div>
                      )}
                    </div>

                    {/* Section F — Message */}
                    <div className="space-y-1.5">
                      <Label htmlFor="formal-proposal-message" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {isVi ? "Lời nhắn gửi nhóm nghiên cứu *" : "Message to the research team *"}
                      </Label>
                      <textarea
                        id="formal-proposal-message"
                        rows={4}
                        required
                        minLength={20}
                        maxLength={2000}
                        className="min-h-[96px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        placeholder={
                          isVi
                            ? "Mô tả ngắn cách bạn có thể đồng hành, phạm vi đảm nhận và các nội dung muốn trao đổi thêm..."
                            : "Describe how you can guide the team, the scope you can cover, and topics to clarify..."
                        }
                        value={message}
                        onChange={e => {
                          setMessage(e.target.value);
                          if (submitMutation.isError) {
                            setIdempotencyKey(crypto.randomUUID());
                            submitMutation.reset();
                          }
                        }}
                      />
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          {messageValid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {isVi ? "Nội dung đề nghị hợp lệ" : "Message ready"}
                            </span>
                          ) : (
                            isVi ? "Nhập tối thiểu 20 ký tự mô tả nội dung hỗ trợ" : "Enter at least 20 meaningful characters"
                          )}
                        </span>
                        <span className="tabular-nums">{message.length}/2000</span>
                      </div>
                    </div>

                    {/* Section G & H — Owner-approved Prospective Access Policy + Explicit Consent */}
                    <section className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5 text-xs">
                      {prospectivePolicy ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                              <ShieldCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                              <span>{isVi ? "Quyền truy cập dự kiến (chủ dự án đã duyệt)" : "Owner-approved prospective access policy"}</span>
                            </span>
                            <Badge variant="secondary" className="text-[10.5px]">{prospectivePolicy.preset}</Badge>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {prospectivePolicy.permissions.map(perm => (
                              <span key={perm} className="rounded border border-border/70 bg-background px-2 py-0.5 text-[11px] text-foreground">
                                {formatPermissionLabel(perm, language)}
                              </span>
                            ))}
                          </div>
                          {prospectivePolicy.expiresAt ? (
                            <p className="text-[11.5px] text-muted-foreground">
                              <strong className="text-foreground">{isVi ? "Thời hạn dự kiến: " : "Prospective expiry: "}</strong>
                              {new Date(prospectivePolicy.expiresAt).toLocaleDateString(isVi ? "vi-VN" : "en-US")}
                            </p>
                          ) : null}
                          {prospectivePolicy.scopeNote ? (
                            <p className="text-[11.5px] text-muted-foreground whitespace-pre-wrap">
                              <strong className="text-foreground">{isVi ? "Ghi chú phạm vi: " : "Scope note: "}</strong>
                              {prospectivePolicy.scopeNote}
                            </p>
                          ) : null}
                          <p className="text-[11.5px] leading-5 text-muted-foreground">
                            {isVi
                              ? "Chỉ kích hoạt khi chủ dự án chấp nhận đề nghị này. Bài báo, dữ liệu riêng tư và chat nội bộ không tự động mở."
                              : "Activates only if the owner accepts this exact proposal. Private papers, datasets, and internal team chat stay private."}
                          </p>
                        </div>
                      ) : null}

                      <label className="flex items-start gap-2.5 border-t border-border/70 pt-2.5 text-xs leading-5 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-primary"
                          checked={consentConfirmed}
                          onChange={e => setReviewedPolicy(e.target.checked ? reviewKey : undefined)}
                        />
                        <span className="text-foreground">
                          {isVi
                            ? "Tôi đồng ý bắt đầu hướng dẫn nhóm theo phạm vi và quyền truy cập dự kiến ở trên nếu chủ dự án chấp nhận đề nghị này."
                            : "I agree to begin mentoring this team under the stated support scope and prospective access terms if the project owner accepts this proposal."}
                        </span>
                      </label>
                    </section>
                  </fieldset>
                )}

                {submitMutation.isError ? (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p>{t(mentorshipError(submitMutation.error))}</p>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-border/75 bg-muted/15 px-6 py-3.5">
            <Button type="button" variant="ghost" disabled={submitMutation.isPending} onClick={() => void close()}>
              {t("Cancel")}
            </Button>
            {canFormalPropose ? (
              <Button type="submit" className="gap-1.5" disabled={!canSubmit}>
                {submitMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t("Sending…")}</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isVi ? "Gửi đề nghị hướng dẫn" : "Send mentorship proposal"}</span>
                  </>
                )}
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
