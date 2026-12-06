import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ResearchClassificationInput, ResearchTopicSuggestionJob } from "@trend/shared-types";
import { api } from "@/services/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
export function MentorTopicSuggestions({ projectId, version, approvedTitle, approvedSummary, disabled, value, onChange, topicsOnly = false }: { projectId: string; version: number; approvedTitle: string; approvedSummary: string; disabled: boolean; value: ResearchClassificationInput; onChange: (value: ResearchClassificationInput) => void; topicsOnly?: boolean }) {
  const { t, language } = useI18n(), userId = useAuthStore(state => state.user?.id), lock = useRef(false);
  const vi = language === "vi";
  const [authorized, setAuthorized] = useState(false), [jobId, setJobId] = useState<string>();
  const start = useMutation({ mutationFn: async () => (await api.post<{ data: ResearchTopicSuggestionJob }>(`/projects/${encodeURIComponent(projectId)}/mentorship-topic-suggestions`, { authorized: true, expectedVersion: version })).data.data, onSuccess: job => setJobId(job.jobId) });
  const result = useQuery({ queryKey: ["academic-support", userId, projectId, "topic-suggestions", jobId], queryFn: async () => (await api.get<{ data: ResearchTopicSuggestionJob }>(`/projects/${encodeURIComponent(projectId)}/mentorship-topic-suggestions/${encodeURIComponent(jobId!)}`)).data.data, enabled: Boolean(jobId), retry: false, refetchInterval: query => ["COMPLETED", "FAILED"].includes(query.state.data?.status ?? "") ? false : 2000 });
  const busy = start.isPending || Boolean(jobId && !["COMPLETED", "FAILED"].includes(result.data?.status ?? "") && !result.isError);
  const suggestions = disabled ? undefined : result.data?.result;
  const label = topicsOnly ? (vi ? "Gợi ý chủ đề nghiên cứu" : "Suggest research topics") : t("Suggest Research Topics & Keywords");
  const add = (key: keyof ResearchClassificationInput, id: string) => onChange({ ...value, [key]: [...new Set([...value[key], id])].slice(0, key === "nodeIds" ? 20 : 30) });
  return <details data-no-i18n className="space-y-3 rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">{label}</summary><div className="space-y-3 pt-2">
    {disabled ? <p className="text-xs leading-5 text-muted-foreground">{vi ? "Lưu lời giới thiệu trước khi lấy gợi ý. Giới thiệu cần ít nhất 20 ký tự, tổng với tên dự án tối đa 2.000 ký tự." : "Save the introduction first. It needs 20 characters, with at most 2,000 characters including the project title."}</p> : <>
      <p className="text-xs leading-5 text-muted-foreground">{vi ? "OpenAlex dùng nội dung dưới đây để gợi ý chủ đề và từ khóa. Dịch vụ có thể phát sinh phí." : "OpenAlex uses the text below to suggest topics and keywords. Provider costs may apply."}</p>
      <div className="max-h-40 space-y-1 overflow-auto rounded-md bg-muted/50 p-3 text-sm"><p className="break-words font-medium">{approvedTitle}</p><p className="whitespace-pre-wrap break-words">{approvedSummary}</p></div>
      <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-primary" type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} /><span>{t("I authorize sharing this approved text with OpenAlex.")}</span></label>
    </>}
    <Button size="sm" type="button" variant="outline" disabled={disabled || !authorized || busy} onClick={async () => { if (lock.current) return; lock.current = true; try { await start.mutateAsync(); } catch { /* Show the error below and keep selections. */ } finally { lock.current = false; } }}>{busy ? t("Generating suggestions…") : label}</Button>
    {(start.isError || result.isError || result.data?.status === "FAILED") && <p role="alert" className="text-xs text-destructive">{t("Suggestions unavailable. Your selections are kept; use local catalogue search.")}</p>}
    {suggestions && <section aria-label={t("Suggested classifications")} className="space-y-2"><p className="text-xs text-muted-foreground">{suggestions.source === "OPENALEX" ? "OpenAlex" : t("Local catalogue")} · {t("Select suggestions to add")}</p><div className="flex flex-wrap gap-2">
      {suggestions.classification.nodes.map(node => <Button key={node.id} type="button" size="sm" variant="secondary" className="h-auto max-w-full whitespace-normal text-left" disabled={value.nodeIds.includes(node.id) || value.nodeIds.length >= 20} onClick={() => add("nodeIds", node.id)}>{vi ? node.labelVi || node.name : node.name}</Button>)}
      {!topicsOnly && suggestions.classification.keywords.map(keyword => <Button key={keyword.id} type="button" size="sm" variant="secondary" disabled={value.keywordIds.includes(keyword.id) || value.keywordIds.length >= 30} onClick={() => add("keywordIds", keyword.id)}>{keyword.name}</Button>)}
      {!suggestions.classification.nodes.length && !suggestions.classification.keywordIds.length && <p className="text-xs text-muted-foreground">{t("No suggestions are available. Search the local catalogue instead.")}</p>}
    </div></section>}
  </div></details>;
}
