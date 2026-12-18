import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LecturerMatchEvidence } from "@trend/shared-types";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { creditsApi } from "@/features/credits/api/credits.api";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { MentorAssessmentAi } from "./mentor-assessment-ai";

export function usePaidMentorAssessment(projectId: string, mentorId: string, locale: "vi" | "en", detail?: LecturerMatchEvidence, blocked = false) {
  const actor = useAuthStore(state => state.user?.id), cache = useQueryClient();
  const hash = detail?.assessmentContextHash;
  const key = ["academic-support", actor, "saved-mentor-assessment", projectId, mentorId, locale, hash];
  const binding = JSON.stringify(key), current = useRef(binding); current.current = binding;
  const requestKey = useRef(crypto.randomUUID()), lock = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const beforeRequest = useRef<{ hadAnalysis: boolean; transactionId?: string }>({ hadAnalysis: false });
  useEffect(() => { requestKey.current = crypto.randomUUID(); setConfirm(false); lock.current = false; }, [binding]);
  const saved = useQuery({ queryKey: key, queryFn: () => academicSupportApi.savedMentorAssessment(projectId, mentorId, locale),
    enabled: Boolean(hash && !blocked && detail?.canGenerateAiExplanation !== false), staleTime: 0, retry: false,
    refetchInterval: query => query.state.data?.status === "PROCESSING" ? 2000 : false });
  const balance = useQuery({ queryKey: ["credits", actor, "mentor-assessment"], queryFn: creditsApi.getBalance, enabled: Boolean(actor && !blocked) });
  const mutation = useMutation({ mutationFn: async () => ({ binding, receipt: await academicSupportApi.explainMentor(projectId, mentorId, locale, { requestKey: requestKey.current, regenerate: confirm, contextHash: hash }) }),
    onSuccess: ({ binding: target, receipt }) => {
      if (current.current !== target || useAuthStore.getState().user?.id !== actor) return;
      if (receipt.contextHash !== hash) { void saved.refetch(); return; }
      cache.setQueryData(key, receipt); requestKey.current = crypto.randomUUID(); setConfirm(false);
    }, onSettled: () => { lock.current = false; void cache.invalidateQueries({ queryKey: ["credits"] }); if (current.current === binding) void saved.refetch(); } });
  const analysis = !blocked && !saved.isError && detail?.canGenerateAiExplanation !== false && saved.data?.status === "CURRENT" && saved.data.analysis?.contextHash === hash ? saved.data.analysis : null;
  const run = () => { if (lock.current || saved.isError || saved.data?.status === "PROCESSING" || !hash || blocked) return; beforeRequest.current = { hadAnalysis: Boolean(analysis), transactionId: saved.data?.transactionId }; lock.current = true; mutation.mutate(); };
  const recovered = analysis && (!beforeRequest.current.hadAnalysis || Boolean(saved.data?.transactionId && saved.data.transactionId !== beforeRequest.current.transactionId));
  return { analysis, saved, balance, mutation, confirm, setConfirm, run, showError: mutation.isError && !recovered };
}

function analysisErrorMessage(error: unknown, isVi: boolean) {
  const payload = (error as { response?: { data?: { error?: { code?: string; message?: string } } } })?.response?.data?.error;
  if (payload?.code === "LLM_UNAVAILABLE") return isVi ? "Dịch vụ AI đang phản hồi chậm hoặc tạm quá tải. Hãy thử lại sau ít phút. Lượt này chưa trừ credits." : "The AI service is slow or temporarily overloaded. Retry in a few minutes. No credits were deducted for this attempt.";
  if (payload?.code === "LLM_QUOTA_EXHAUSTED") return isVi ? "Dịch vụ AI đã hết hạn mức. Hãy thử lại sau khi hạn mức được khôi phục. Lượt này chưa trừ credits." : "The AI service quota is exhausted. Retry after it resets. No credits were deducted for this attempt.";
  if (payload?.code === "MENTOR_ASSESSMENT_INVALID") return isVi ? "AI chưa tạo được kết quả đạt kiểm định minh chứng. Bạn có thể thử lại; lượt này chưa trừ credits." : "The AI result did not pass evidence validation. You can retry; no credits were deducted for this attempt.";
  return payload?.message ?? (isVi ? "Chưa thể lưu phân tích AI. Thử lại để kiểm tra hoặc khôi phục kết quả đã lưu." : "Could not save the AI assessment. Retry to check or recover saved results.");
}

export function MentorAssessmentPaidPanel({ state, detail, isVi }: { state: ReturnType<typeof usePaidMentorAssessment>; detail?: LecturerMatchEvidence; isVi: boolean }) {
  const { analysis, saved, balance, mutation, confirm, setConfirm, run } = state;
  const available = balance.data?.success ? balance.data.data.credits : undefined;
  const cost = saved.data?.cost ?? 5;
  return <section className="mentor-assessment-paid space-y-4" role="tabpanel" id="mentor-assessment-panel-ai" aria-labelledby="mentor-assessment-tab-ai">
    {detail?.canGenerateAiExplanation === false && <p role="status" className="mentor-first-banner-note">{detail.aiExplanationDisabledReason ?? (isVi ? "Chính sách dự án đang tắt phân tích AI." : "Project policy disables AI assessment.")}</p>}
    {saved.isFetching && !saved.data && <p role="status" className="mentor-first-banner-note">{isVi ? "Đang tải phân tích đã lưu…" : "Loading saved assessment…"}</p>}
    {saved.isError && <div role="alert" className="mentor-first-card mentor-first-card-warning space-y-3"><p>{isVi ? "Chưa kiểm tra được phân tích đã lưu. Thử lại trước khi phân tích mới." : "Could not check saved results. Retry before a new analysis."}</p><Button variant="outline" size="sm" onClick={() => void saved.refetch()}>{isVi ? "Thử lại" : "Retry"}</Button></div>}
    {saved.data?.status === "STALE" && <p role="status" className="mentor-first-card mentor-first-card-warning text-sm text-amber-700 dark:text-amber-300">{isVi ? "Dữ liệu đã thay đổi. Kết quả cũ không còn được dùng; bạn có thể chủ động phân tích lại." : "The context changed. The old result is no longer used; you can request a new analysis."}</p>}
    {saved.data?.status === "PROCESSING" && <p role="status" className="mentor-first-banner-note">{isVi ? "Phân tích đang được xử lý. Kết quả sẽ xuất hiện khi lưu xong; không cần gửi thêm yêu cầu." : "Analysis is processing. The saved result will appear here; no new request is needed."}</p>}
    {analysis && detail ? <div className="mentor-first-card space-y-4"><MentorAssessmentAi analysis={analysis} detail={detail} isVi={isVi} /><div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><p className="text-xs text-muted-foreground">{isVi ? "Kết quả đã lưu · Xem lại và chuẩn bị lời mời miễn phí" : "Saved assessment · Reviewing and preparing an invitation are free"}</p><Button variant="outline" size="sm" disabled={mutation.isPending} onClick={() => setConfirm(true)}>{isVi ? "Phân tích lại…" : "Analyze again…"}</Button></div></div> : null}
    {(!analysis || confirm) && !saved.isError && detail?.canGenerateAiExplanation !== false && <div className="mentor-first-card mentor-first-ai-card space-y-4">
      {!analysis && <div className="space-y-1.5">
        <h3>{isVi ? "Phân tích mức độ phù hợp bằng AI" : "AI suitability analysis"}</h3>
        <p className="text-sm leading-6 text-muted-foreground">{isVi ? "Giải thích chuyên môn theo công việc của dự án, đối chiếu công trình và nhu cầu, làm rõ giới hạn và soạn lời mời để nhóm chỉnh sửa." : "Explain expertise through project tasks, interpret publications and needs, clarify limitations and draft an invitation for the team to edit."}</p>
      </div>}
      <div className="mentor-first-ai-action-row">
        <span className="mentor-first-meta-pill is-strong">{isVi ? "Số dư" : "Balance"}: {available ?? "—"} credits</span>
        <div className="flex flex-wrap items-center gap-2"><Button aria-busy={mutation.isPending} disabled={mutation.isPending || saved.data?.status === "PROCESSING" || saved.isFetching || saved.isLoading || available === undefined || available < cost} onClick={run}>{mutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{isVi ? (confirm ? "Xác nhận phân tích lại · 5 credits" : "Phân tích bằng AI · 5 credits") : (confirm ? "Confirm new analysis · 5 credits" : "Analyze with AI · 5 credits")}</Button>{confirm && <Button variant="ghost" disabled={mutation.isPending} onClick={() => setConfirm(false)}>{isVi ? "Hủy" : "Cancel"}</Button>}</div>
      </div>
      {confirm && <p className="text-xs text-muted-foreground">{isVi ? "Phân tích mới dùng 5 credits khi thành công. Kết quả đã lưu vẫn được xem miễn phí." : "A new successful analysis costs 5 credits. Viewing saved results stays free."}</p>}
      {available !== undefined && available < cost && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{isVi ? "Chưa đủ 5 credits. Hồ sơ và minh chứng vẫn miễn phí." : "At least 5 credits are required. Profile and evidence remain free."}</p>}
    </div>}
    {state.showError && <p role="alert" className="mentor-first-card text-sm text-destructive">{analysisErrorMessage(mutation.error, isVi)}</p>}
  </section>;
}
