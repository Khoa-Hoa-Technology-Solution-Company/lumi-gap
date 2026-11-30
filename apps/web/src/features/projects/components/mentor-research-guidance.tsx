import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MentorAccessPage, MentorAccessWorkspace, MentorFeedback, MentorGuidanceIntent, MentorCheckIn, MentorResourceKind, MentorPermission } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useUnsavedWorkspace, WorkspaceError, WorkspaceDate } from "./workspace-common";
import "../mentor-research-guidance.css";
import { useAddPaperToProject } from "../hooks/use-projects";

type Entry = MentorAccessWorkspace["policies"][number];
const emptyCheckIn: MentorCheckIn = { completed: "", difficulties: "", questions: "", nextSteps: "", agreedFrequency: "" };
const viewPermission: Record<MentorResourceKind, MentorPermission> = { OVERVIEW: "OVERVIEW_VIEW", PAPER: "PAPERS_VIEW", GAP: "GAPS_VIEW", TASK: "TASKS_VIEW", MILESTONE: "TASKS_VIEW", MANUSCRIPT: "MANUSCRIPTS_VIEW", SUBMISSION: "SUBMISSIONS_VIEW", CONTRIBUTION: "CONTRIBUTIONS_VIEW" };
export function MentorResearchGuidance({ projectId, entry, actorId, readOnly = false }: { projectId: string; entry: Entry; actorId: string; readOnly?: boolean }) {
  const { t } = useI18n(), cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1), [replyPage, setReplyPage] = useState(1), [composing, setComposing] = useState(params.get("guidanceCompose") === "1");
  const team = actorId !== entry.mentorId;
  const [type, setType] = useState<MentorGuidanceIntent["type"]>(team ? "QUESTION" : "SUGGESTION");
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [shareId, setShareId] = useState(() => entry.shares.find(share => !share.revokedAt && share.kind === params.get("guidanceKind") && share.resourceId === params.get("guidanceResource"))?.id ?? "");
  const [paperLink, setPaperLink] = useState("");
  const addPaper = useAddPaperToProject(projectId);
  const [checkIn, setCheckIn] = useState<MentorCheckIn>({ ...emptyCheckIn }), [responseRequested, setResponseRequested] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const receipt = useRef({ signature: "", key: crypto.randomUUID() }), busy = useRef(false);
  const canWrite = !readOnly && entry.policy.effective && entry.policy.permissions.includes("MENTOR_CHAT");
  const focus = params.get("feedback") ?? "";
  const reply = replyDrafts[focus] ?? "";
  const setReply = (value: string) => setReplyDrafts(drafts => ({ ...drafts, [focus]: value }));
  const base = ["mentor-access", actorId, projectId, entry.policy.id, entry.policy.version, "guidance"];
  const topics = useQuery({ queryKey: [...base, "topics", page], queryFn: () => mentorAccessApi.feedback(projectId, entry.policy.id, page, undefined, { guidanceOnly: "true" }), retry: false, refetchInterval: 10000 });
  const thread = useQuery({ queryKey: [...base, "thread", focus, replyPage], queryFn: () => mentorAccessApi.feedback(projectId, entry.policy.id, replyPage, undefined, { threadId: focus }), enabled: Boolean(focus), retry: false, refetchInterval: 10000 });
  const denied = Boolean(topics.error || focus && thread.error);
  const firstPage = cache.getQueryData<MentorAccessPage<MentorFeedback>>([...base, "thread", focus, 1]);
  const root = denied ? undefined : thread.data?.items.find(item => item.id === focus) ?? firstPage?.items.find(item => item.id === focus) ?? topics.data?.items.find(item => item.id === focus);
  const rootShare = root?.shareId ? entry.shares.find(share => share.id === root.shareId) : undefined;
  const sourceUnavailable = Boolean(root?.shareId && (!rootShare || rootShare.revokedAt));
  const sourceReadOnly = rootShare?.kind === "PAPER" && (rootShare.accessMode ? rootShare.accessMode !== "COMMENT" : !entry.policy.permissions.includes("PAPERS_COMMENT"));
  const replies = denied ? [] : [...(thread.data?.items.filter(item => item.id !== focus) ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  useUnsavedWorkspace(Boolean(title || body || paperLink || Object.values(replyDrafts).some(Boolean) || Object.values(checkIn).some(Boolean)));
  const command = useMutation({ mutationFn: async (input: { action: "create" | "reply" | "resolve"; payload: Record<string, unknown> }) => {
    const signature = JSON.stringify(input);
    if (receipt.current.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    return input.action === "resolve" ? mentorAccessApi.handle(projectId, entry.policy.id, focus, input.payload) : mentorAccessApi.comment(projectId, entry.policy.id, { ...input.payload, clientKey: receipt.current.key });
  }, onSuccess: async () => { await Promise.all([cache.invalidateQueries({ queryKey: ["mentor-access"] }), cache.invalidateQueries({ queryKey: ["mentor-workspace"] }), cache.invalidateQueries({ queryKey: ["project-workspace"] })]); } });
  async function run(action: "create" | "reply" | "resolve", payload: Record<string, unknown>) {
    if (busy.current || !canWrite || denied) return false;
    busy.current = true;
    try { await command.mutateAsync({ action, payload }); return true; } catch { return false; } finally { busy.current = false; }
  }
  const open = (id: string) => { const next = new URLSearchParams(params); next.set("feedback", id); next.set("guidance", "1"); setReplyPage(1); setParams(next); };
  const closeThread = () => { const next = new URLSearchParams(params); next.delete("feedback"); setParams(next); setReplyPage(1); };
  const fieldKeys = ["completed", "difficulties", "questions", "nextSteps"] as const;
  const checkInBody = [title.trim(), ...fieldKeys.filter(key => checkIn[key].trim()).map(key => `${t(`mentorGuidance.${key}`)}: ${checkIn[key].trim()}`), ...(checkIn.agreedFrequency?.trim() ? [`${t("mentorGuidance.frequency")}: ${checkIn.agreedFrequency.trim()}`] : [])].join("\n\n");
  const status = (item: MentorFeedback) => t(item.status === "REJECTED" ? "mentorGuidance.rejected" : item.status === "RESOLVED" ? "mentorGuidance.resolved" : item.status === "ACCEPTED" ? "mentorGuidance.accepted" : "mentorGuidance.open");
  return <section className="research-guidance" aria-label={t("mentorGuidance.title")} data-no-i18n>
    <header className="research-guidance-heading"><div><h2>{t("mentorGuidance.title")}</h2><p>{t("mentorGuidance.description")}</p></div>{canWrite && !denied && !composing && <Button type="button" size="sm" onClick={() => setComposing(true)}>{t(team ? "mentorGuidance.ask" : "mentorGuidance.suggest")}</Button>}</header>
    {command.isError && <WorkspaceError error={command.error} />}
    {addPaper.isError && <WorkspaceError error={addPaper.error} />}
    {composing && <form className="research-guidance-compose" onSubmit={async event => {
      event.preventDefault();
      const text = type === "CHECK_IN" ? checkInBody : body.trim();
      if (title.trim().length < 3 || !text || type === "CHECK_IN" && !fieldKeys.some(key => checkIn[key].trim())) return;
      const paperId = paperLink.trim().match(/(?:^|\/papers\/)([0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{24})\/?$/i)?.[1];
      if (type === "SUGGESTION" && paperLink.trim() && !paperId) return;
      const guidance: MentorGuidanceIntent = { ...(type === "SUGGESTION" && paperId ? { recommendedPaperId: paperId } : {}), type, title: title.trim(), responseRequested: type === "QUESTION" || responseRequested, ...(type === "CHECK_IN" ? { checkIn } : {}) };
      if (await run("create", { kind: "MESSAGE", body: text, shareId: shareId || null, guidance })) { setTitle(""); setBody(""); setPaperLink(""); setCheckIn({ ...emptyCheckIn }); setShareId(""); setComposing(false); setPage(1); }
    }}><fieldset disabled={command.isPending || !canWrite || denied}>
      <label>{t("mentorGuidance.kind")}<select aria-label={t("mentorGuidance.kind")} value={type} onChange={event => setType(event.target.value as MentorGuidanceIntent["type"])}><option value="QUESTION">{t("mentorGuidance.question")}</option><option value="SUGGESTION">{t("mentorGuidance.suggestion")}</option><option value="CHECK_IN">{t("mentorGuidance.checkIn")}</option></select></label>
      <label>{t("mentorGuidance.topic")}<input required minLength={3} maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
      {type === "CHECK_IN" ? <><div className="research-check-in-fields">{fieldKeys.map(key => <label key={key}>{t(`mentorGuidance.${key}`)}<textarea maxLength={1000} rows={3} value={checkIn[key]} onChange={event => setCheckIn(value => ({ ...value, [key]: event.target.value }))} /></label>)}</div><label>{t("mentorGuidance.frequency")}<input maxLength={100} value={checkIn.agreedFrequency} onChange={event => setCheckIn(value => ({ ...value, agreedFrequency: event.target.value }))} /></label></> : <label>{t("mentorGuidance.details")}<textarea required maxLength={5000} rows={4} value={body} onChange={event => setBody(event.target.value)} /></label>}
      <label>{t("mentorGuidance.relatedArtifact")}<select aria-label={t("mentorGuidance.relatedArtifact")} value={shareId} onChange={event => setShareId(event.target.value)}><option value="">{t("mentorGuidance.noArtifact")}</option>{entry.shares.filter(share => !share.revokedAt && (share.kind !== "PAPER" ? entry.policy.permissions.includes(viewPermission[share.kind]) : (share.accessMode ? share.accessMode === "COMMENT" : entry.policy.permissions.includes("PAPERS_COMMENT")))).map(share => <option key={share.id} value={share.id}>{share.title}</option>)}</select></label>
      {type === "SUGGESTION" && entry.policy.permissions.includes("PAPERS_SUGGEST") && <label>{t("mentorGuidance.paperLink")}<input value={paperLink} maxLength={200} pattern="(?:.*/papers/)?(?:[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|[0-9a-fA-F]{24})/?" onChange={event => setPaperLink(event.target.value)} placeholder="/papers/…" /></label>}
      {type !== "QUESTION" && <label className="research-guidance-check"><input type="checkbox" checked={responseRequested} onChange={event => setResponseRequested(event.target.checked)} />{t("mentorGuidance.requestResponse")}</label>}
      <div className="research-guidance-actions"><Button type="submit" size="sm" disabled={command.isPending || title.trim().length < 3 || (type === "CHECK_IN" ? !fieldKeys.some(key => checkIn[key].trim()) : !body.trim())}>{t(command.isPending ? "mentorGuidance.sending" : "mentorGuidance.send")}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setComposing(false)}>{t("mentorGuidance.hideDraft")}</Button></div>
    </fieldset></form>}
    {topics.error && <WorkspaceError error={topics.error} retry={() => void topics.refetch()} />}
    {focus ? <section className="research-guidance-thread" aria-label={t("mentorGuidance.thread")}>
      <Button type="button" variant="link" className="h-auto p-0" onClick={closeThread}>{t("mentorGuidance.back")}</Button>
      {thread.error && <WorkspaceError error={thread.error} retry={() => void thread.refetch()} />}
      {!denied && root && <><div className="research-guidance-topic-heading"><h3>{root.guidance?.title ?? t("mentorGuidance.thread")}</h3><span data-resolved={["RESOLVED", "REJECTED"].includes(root.status)}>{status(root)}</span></div><p className="research-guidance-meta">{root.authorName} · <WorkspaceDate value={root.createdAt} /></p>
        {root.shareId && <p className="research-guidance-context">{t("mentorGuidance.relatedArtifact")}: {entry.shares.find(share => share.id === root.shareId)?.title ?? t("mentorGuidance.unavailableArtifact")}</p>}
        {root.guidance?.checkIn ? <dl className="research-check-in-fields">{fieldKeys.filter(key => root.guidance!.checkIn![key]).map(key => <div key={key}><dt>{t(`mentorGuidance.${key}`)}</dt><dd>{root.guidance!.checkIn![key]}</dd></div>)}{root.guidance.checkIn.agreedFrequency && <div><dt>{t("mentorGuidance.frequency")}</dt><dd>{root.guidance.checkIn.agreedFrequency}</dd></div>}</dl> : <p className="research-guidance-body">{root.body}</p>}
        {root.guidance?.recommendedPaperId && <div className="research-guidance-context">{root.recommendedPaper ? <><Link className="research-guidance-task" to={`/papers/${root.recommendedPaper.id}`}>{t("mentorGuidance.recommendedPaper")}: {root.recommendedPaper.title}</Link>{team && (root.recommendedPaper.inProject ? <Link to={`/projects/${projectId}?tab=papers&source=${root.recommendedPaper.id}`}>{t("mentorGuidance.inLiterature")}</Link> : canWrite && <Button type="button" size="sm" variant="outline" disabled={addPaper.isPending} onClick={async () => { try { await addPaper.mutateAsync({ paperId: root.recommendedPaper!.id, proposalReason: `${t("mentorGuidance.recommendedPaper")}: ${root.guidance!.title}` }); await cache.invalidateQueries({ queryKey: ["mentor-access"] }); } catch { /* Retain the recommendation and show the API error. */ } }}>{t("mentorGuidance.addLiterature")}</Button>)}</> : t("mentorGuidance.paperUnavailable")}</div>}
        {root.response && <p className="research-guidance-response"><strong>{t("mentorGuidance.teamResponse")}: </strong>{root.response}</p>}
        {(root.relatedTasks ?? []).map(task => <Link key={task.id} className="research-guidance-task" to={`/projects/${projectId}?tab=tasks&task=${task.id}`}>{t("mentorGuidance.resultingTask")}: {task.title}</Link>)}
        {team && canWrite && (root.guidance?.type === "SUGGESTION" || root.kind === "SUGGESTION") && !["RESOLVED", "REJECTED"].includes(root.status) && <Button asChild size="sm" variant="outline"><Link to={`/projects/${projectId}?tab=tasks&task=new&linkKind=MENTOR_FEEDBACK&linkId=${root.id}`}>{t("mentorGuidance.createTask")}</Link></Button>}
        <ol className="research-guidance-replies">{replies.map(item => <li key={item.id}><p className="research-guidance-meta"><strong>{item.authorName}</strong> · <WorkspaceDate value={item.createdAt} /></p><p className="research-guidance-body">{item.body}</p></li>)}</ol>
        {thread.data && (thread.data.hasNext || replyPage > 1) && <div className="research-guidance-actions"><Button type="button" size="sm" variant="outline" disabled={replyPage === 1} onClick={() => setReplyPage(value => value-1)}>{t("mentorGuidance.previous")}</Button><Button type="button" size="sm" variant="outline" disabled={!thread.data.hasNext} onClick={() => setReplyPage(value => value+1)}>{t("mentorGuidance.next")}</Button></div>}
        {canWrite && !sourceReadOnly && !sourceUnavailable && !["RESOLVED", "REJECTED"].includes(root.status) && <form className="research-guidance-compose" onSubmit={async event => { event.preventDefault(); if (reply.trim() && await run("reply", { kind: root.guidance || !root.shareId ? "MESSAGE" : "COMMENT", body: reply.trim(), shareId: root.shareId, replyToId: root.id })) setReply(""); }}><label>{t("mentorGuidance.reply")}<textarea maxLength={2000} rows={3} value={reply} onChange={event => setReply(event.target.value)} disabled={command.isPending} /></label><div className="research-guidance-actions"><Button type="submit" size="sm" disabled={!reply.trim() || command.isPending}>{t("mentorGuidance.sendReply")}</Button>{team && root.guidance?.type === "SUGGESTION" && root.status === "PENDING" && <><Button type="button" size="sm" variant="outline" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "ACCEPTED", response: reply.trim() })) setReply(""); }}>{t("mentorGuidance.acceptSuggestion")}</Button><Button type="button" size="sm" variant="ghost" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "REJECTED", response: reply.trim() })) setReply(""); }}>{t("mentorGuidance.declineSuggestion")}</Button></>}{team && <Button type="button" size="sm" variant="outline" disabled={reply.trim().length < 3 || command.isPending} onClick={async () => { if (await run("resolve", { expectedVersion: root.version, status: "RESOLVED", response: reply.trim() })) setReply(""); }}>{t(root.status === "ACCEPTED" ? "mentorGuidance.reportResult" : "mentorGuidance.resolve")}</Button>}</div></form>}
      </>}
      {thread.isLoading && <p role="status">{t("mentorGuidance.loading")}</p>}
    </section> : <>
      {topics.isLoading && <p role="status">{t("mentorGuidance.loading")}</p>}
      {!denied && topics.data?.total === 0 && <p className="research-guidance-empty">{t("mentorGuidance.empty")}</p>}
      <ol className="research-guidance-topics">{!denied && topics.data?.items.map(item => <li key={item.id}><button type="button" onClick={() => open(item.id)}><span><strong>{item.guidance?.title ?? item.body.slice(0, 100)}</strong><small>{t(`mentorGuidance.${item.guidance?.type === "CHECK_IN" ? "checkIn" : item.guidance?.type === "SUGGESTION" ? "suggestion" : "question"}`)} · {item.authorName}</small></span><span data-resolved={["RESOLVED", "REJECTED"].includes(item.status)}>{status(item)}</span></button></li>)}</ol>
      {topics.data && (topics.data.hasNext || page > 1) && <div className="research-guidance-actions"><Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(value => value-1)}>{t("mentorGuidance.previous")}</Button><Button type="button" size="sm" variant="outline" disabled={!topics.data.hasNext} onClick={() => setPage(value => value+1)}>{t("mentorGuidance.next")}</Button></div>}
    </>}
    {(!canWrite || denied || focus && (sourceReadOnly || sourceUnavailable)) && <p className="research-guidance-empty">{t("mentorGuidance.readOnly")}</p>}
  </section>;
}
