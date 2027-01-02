import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { isAxiosError } from "axios";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { WorkspaceComment, WorkspaceLink, WorkspaceLinkKind, WorkspacePage, WorkspacePerson, WorkspaceRevision } from "@trend/shared-types";
import { AlertCircle, Check, ChevronLeft, ChevronRight, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { useAuthStore } from "@/stores/auth-store";
import { confirmUnsavedChanges } from "@/services/confirmation";

export const stageLabels = { DISCOVERY: "Literature discovery", SCREENING: "Screening", EXTRACTION: "Evidence extraction", GAP_VALIDATION: "Gap validation", DESIGN: "Research design", WRITING: "Writing", REVIEW: "Review" } as const;
export const taskLabels = { TODO: "To do", IN_PROGRESS: "In progress", BLOCKED: "Blocked", DONE: "Done" } as const;
export const approachLabels = { UNDECIDED: "Undecided", EXPLORATORY: "Exploratory research", LITERATURE_REVIEW: "Literature review", EMPIRICAL: "Empirical research" } as const;
export const linkLabels: Record<WorkspaceLinkKind, string> = { PAPER: "Paper", SCREENING: "Screening work item", EVIDENCE: "Evidence", GAP: "Research gap", QUESTION: "Research question", MANUSCRIPT: "Writing workspace", MANUSCRIPT_SNAPSHOT: "Manuscript snapshot", MENTOR_FEEDBACK: "Mentor feedback request", PLAN: "About project", REVIEW_REQUEST: "Review request", PLAN_REVISION: "Plan revision", REPORT: "Research output", TREND: "Trend evidence", TEAM_MESSAGE: "Source message" } as const;
export function projectSectionHref(id: string, tab: string, extra?: Record<string, string>) {
  return `/projects/${encodeURIComponent(id)}?${new URLSearchParams({ tab, ...extra })}`;
}
export function formatRelativeActivity(value: string, language: string, t: (key: string) => string): string {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  if (!Number.isFinite(elapsed)) return t("Date unavailable");
  const unit = elapsed < 60 * 60 * 1000 ? "minute" : elapsed < 24 * 60 * 60 * 1000 ? "hour" : "day";
  const divisor = unit === "minute" ? 60_000 : unit === "hour" ? 3_600_000 : 86_400_000;
  const amount = Math.max(1, Math.floor(elapsed / divisor));
  return new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-amount, unit);
}
export function useWorkspaceSelection(key: string) {
  const [params, setParams] = useSearchParams();
  return [params.get(key), (value: string | null) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); }] as const;
}
const checkedLeaveEvents = new WeakSet<Event>();
let approvedLinkClick = false;
export function useUnsavedWorkspace(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { if (!approvedLinkClick) { event.preventDefault(); event.returnValue = ""; } };
    const leave = (event: Event) => { event.preventDefault(); };
    const click = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!approvedLinkClick && !event.defaultPrevented && event.button === 0 && anchor instanceof HTMLAnchorElement && anchor.href !== window.location.href && anchor.origin === window.location.origin && !anchor.target && !anchor.hasAttribute("download") && !anchor.hasAttribute("data-artifact-popup") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && !checkedLeaveEvents.has(event)) {
        checkedLeaveEvents.add(event);
        event.preventDefault(); event.stopPropagation();
        const href = anchor.href;
        void confirmUnsavedChanges().then(confirmed => {
          if (!confirmed || !anchor.isConnected || anchor.href !== href) return;
          approvedLinkClick = true;
          try { anchor.click(); } finally { approvedLinkClick = false; }
        });
      }
    };
    window.addEventListener("beforeunload", unload); window.addEventListener("project-workspace-leave", leave); document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); window.removeEventListener("project-workspace-leave", leave); document.removeEventListener("click", click, true); };
  }, [dirty]);
}
export const canLeaveWorkspace = async (): Promise<boolean> => approvedLinkClick || window.dispatchEvent(new Event("project-workspace-leave", { cancelable: true })) || confirmUnsavedChanges();
export function WorkspaceLoading() {
  const { t } = useI18n();
  return <div className="coord-loading" role="status" aria-label={t("Loading workspace")}><Skeleton className="h-7 w-52" /><Skeleton className="mt-4 h-4 w-3/4" /><Skeleton className="mt-8 h-48 w-full" /></div>;
}
export function WorkspaceError({ error, retry, showBadRequest = false }: { error: unknown; retry?: () => void; showBadRequest?: boolean }) {
  const { t } = useI18n();
  const status = isAxiosError(error) ? error.response?.status : undefined;
  const code = isAxiosError(error) ? error.response?.data?.error?.code : undefined;
  const detail = showBadRequest && status === 400 && isAxiosError(error) ? error.response?.data?.error?.message : undefined;
  const message = typeof detail === "string" && detail.trim() ? detail : undefined;
  return <div className="coord-error" role="alert"><AlertCircle size={18} aria-hidden="true" /><div><p>{t(message ?? (code === "TASK_SUBTASKS_OPEN" ? "Complete all subtasks before completing this task." : code === "TASK_PARENT_DONE" ? "Reopen the parent task before adding or reopening unfinished work." : code === "TASK_HAS_SUBTASKS" ? "Delete or detach subtasks before deleting their parent." : code === "TASK_PARENT_INVALID" ? "Subtasks support exactly one level within the same project." : code === "TASK_BOARD_CHANGED" ? "The board changed. It has been refreshed; try moving the task again." : code === "QUESTION_IN_USE" ? "This question is linked to research work. Keep it in the plan or update its links before removing it." : status === 409 ? "This item changed since you opened it. Your draft is kept; reload the latest version before saving again." : status === 403 || status === 404 ? "This resource is unavailable or your access has changed." : "Could not complete this request. Your input is kept. Please try again."))}</p>{retry && <Button type="button" size="sm" variant="outline" onClick={retry}>{t("Try again")}</Button>}</div></div>;
}
export function WorkspaceHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <header className="coord-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header>;
}
export function WorkspaceDate({ value }: { value: string | null }) {
  const { language, t } = useI18n();
  return value ? <time dateTime={value}>{new Intl.DateTimeFormat(language, { day: "numeric", month: "short", year: "numeric" }).format(new Date(value))}</time> : <span>{t("No deadline")}</span>;
}
export function WorkspacePager({ data, page, onPage }: { data?: Pick<WorkspacePage<unknown>, "total" | "hasNext">; page: number; onPage: (page: number) => void }) {
  const { t } = useI18n();
  if (!data || page === 1 && !data.hasNext) return null;
  return <nav className="coord-pagination" aria-label={t("Pagination")}><Button size="sm" variant="ghost" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label={t("Previous page")}><ChevronLeft size={16} /></Button><span>{t("Page {{page}}", { page })}</span><Button size="sm" variant="ghost" disabled={!data.hasNext} onClick={() => onPage(page + 1)} aria-label={t("Next page")}><ChevronRight size={16} /></Button></nav>;
}
export function WorkspacePeoplePicker({ projectId, value, onChange, multiple = false, hideLabel = false, label, emptyLabel }: { projectId: string; value: string[]; onChange: (ids: string[]) => void; multiple?: boolean; hideLabel?: boolean; label?: string; emptyLabel?: string }) {
  const { t, language } = useI18n();
  const pickerLabel = label ?? t(multiple ? "Notify team members" : "Assignee");
  const isVi = language === "vi";
  const id = useId();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const people = useWorkspaceResource(projectId, "people", () => workspaceApi.people(projectId, q, page), { q, page });
  const togglePerson = (personId: string) => {
    if (multiple) {
      onChange(value.includes(personId) ? value.filter(selected => selected !== personId) : [...value, personId]);
    } else {
      onChange(personId ? [personId] : []);
    }
  };
  return (
    <div className="coord-people-picker space-y-2">
      {!hideLabel && (
        <label htmlFor={id} className="block text-xs font-medium text-foreground">
          {pickerLabel}
        </label>
      )}
      <input
        id={id}
        type="search"
        aria-label={t("Find a team member")}
        value={q}
        onChange={e => { setQ(e.target.value); setPage(1); }}
        placeholder={isVi ? "Tìm theo tên hoặc email…" : t("Find a team member")}
        maxLength={200}
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/30"
      />
      <div
        role="listbox"
        aria-label={pickerLabel}
        aria-multiselectable={multiple || undefined}
        className="max-h-48 overflow-y-auto rounded-md border border-border bg-background divide-y divide-border/70"
      >
        {!multiple && (
          <button
            type="button"
            role="option"
            aria-selected={!value[0]}
            onClick={() => togglePerson("")}
            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
              !value[0] ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            }`}
          >
            <span>{emptyLabel ?? t("Unassigned")}</span>
            {!value[0] && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          </button>
        )}
        {value.filter(selected => !people.data?.items.some(person => person.id === selected)).map(selected => (
          <button
            key={selected}
            type="button"
            role="option"
            aria-selected
            onClick={() => togglePerson(selected)}
            className="flex w-full items-center justify-between gap-2 bg-primary/10 px-3 py-2 text-left text-xs font-medium text-primary"
          >
            <span>{t("Current selection")}</span>
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        ))}
        {people.data?.items.map(person => {
          const isSelected = value.includes(person.id);
          return (
            <button
              key={person.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => togglePerson(person.id)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                isSelected ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted/50"
              }`}
            >
              <UserAvatar src={person.avatarUrl} name={person.name} className="h-7 w-7 shrink-0 rounded-full text-[11px]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className={`truncate text-xs ${isSelected ? "font-semibold" : "font-medium"}`}>{person.name}</span>
                  {person.isSelf && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {isVi ? "Bạn" : "You"}
                    </span>
                  )}
                </span>
                {person.email && (
                  <span className="block truncate text-[11px] text-muted-foreground">{person.email}</span>
                )}
              </span>
              {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {people.isError && <WorkspaceError error={people.error} retry={() => void people.refetch()} />}
      <WorkspacePager data={people.data} page={page} onPage={setPage} />
      {multiple && (
        <small className="block text-[11px] leading-snug text-muted-foreground">
          {isVi
            ? "Thành viên đã chọn sẽ nhận thông báo. Nhấn để chọn nhiều người."
            : "Selected members receive a notification. Click to select more than one."}
        </small>
      )}
    </div>
  );
}
export function WorkspaceArtifactPicker({ projectId, value, onChange, allowedKinds, onSelectItem }: { projectId: string; value: WorkspaceLink | null; onChange: (link: WorkspaceLink | null) => void; allowedKinds?: WorkspaceLink["kind"][]; onSelectItem?: (item: WorkspaceLink | null) => void }) {
  const { t } = useI18n(); const inputId = useId(); const [q, setQ] = useState("");
  const singleKind = allowedKinds?.length === 1 ? allowedKinds[0]! : undefined;
  const [kind, setKind] = useState<WorkspaceLink["kind"] | "">(value?.kind ?? singleKind ?? "");
  useEffect(() => {
    if (singleKind && kind !== singleKind) {
      setKind(singleKind);
      setQ("");
    }
  }, [singleKind, kind]);
  const choices = useWorkspaceResource(projectId, "artifacts", () => workspaceApi.artifacts(projectId, kind as WorkspaceLink["kind"], q), { kind, q }, Boolean(kind));
  useEffect(() => { if (choices.isError && value) { onChange(null); onSelectItem?.(null); } }, [choices.isError, value, onChange, onSelectItem]);
  return <fieldset className="coord-artifact-picker"><legend><Link2 size={14} aria-hidden="true" />{singleKind ? t(linkLabels[singleKind]) : t("Linked research artifact")}</legend><div className="coord-form-pair">
    {!singleKind && <label>{t("Resource type")}<select value={kind} onChange={e => { setKind(e.target.value as typeof kind); setQ(""); onChange(null); onSelectItem?.(null); }}><option value="">{t("No linked artifact")}</option>{Object.entries(linkLabels).filter(([key]) => !allowedKinds || allowedKinds.includes(key as WorkspaceLink["kind"])).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>}
    {kind && <div><label htmlFor={inputId}>{t("Find an artifact")}<input id={inputId} type="search" value={q} onChange={e => setQ(e.target.value)} maxLength={200} /></label><select aria-label={t("Select an artifact")} disabled={choices.isError} value={value?.id ?? ""} onChange={e => { const item = !choices.isError ? choices.data?.find(choice => choice.id === e.target.value) : undefined; onChange(item ? { kind: item.kind, id: item.id } : null); onSelectItem?.(item ?? null); }}><option value="">{t("Choose an artifact")}</option>{value && !choices.isError && !choices.data?.some(item => item.id === value.id) && <option value={value.id}>{t("Current linked artifact")}</option>}{!choices.isError && choices.data?.map(item => <option key={item.id} value={item.id}>{item.label ?? t(linkLabels[item.kind])}</option>)}</select>{!choices.isLoading && !choices.isError && choices.data?.length === 0 && <small>{t("No matching artifacts in this project.")}</small>}</div>}
    </div>{choices.isError && <WorkspaceError error={choices.error} retry={() => void choices.refetch()} />}</fieldset>;
}
export function WorkspaceArtifactLink({
  projectId,
  link,
  label,
  openInNewTab = false,
  popup = false,
  onOpenArtifact,
}: {
  projectId: string;
  link: WorkspaceLink | null;
  label?: string;
  openInNewTab?: boolean;
  popup?: boolean;
  onOpenArtifact?: (link: WorkspaceLink, href: string) => boolean | void;
}) {
  const { t } = useI18n();
  const needsResolution = Boolean(link && ["MANUSCRIPT_SNAPSHOT", "MENTOR_FEEDBACK"].includes(link.kind));
  const resolved = useWorkspaceResource(projectId, "artifact-href", () => workspaceApi.artifactHref(projectId, link!), link, needsResolution);
  if (!link) return null;
  const linkLabel = label ?? t(linkLabels[link.kind]);
  const linkTargetProps = popup
    ? { "data-artifact-popup": "true" as const }
    : openInNewTab
      ? { target: "_blank" as const, rel: "noopener noreferrer" }
      : {};
  const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => {
    if (!onOpenArtifact) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (onOpenArtifact(link, href)) {
      event.preventDefault();
    }
  };
  if (needsResolution) {
    return resolved.data
      ? <Link className="coord-inline-link" to={resolved.data.href} {...linkTargetProps} onClick={event => handleClick(event, resolved.data!.href)}><Link2 size={14} aria-hidden="true" />{linkLabel}</Link>
      : <span className="coord-muted">{t(resolved.isError ? "Linked artifact is unavailable" : "Loading linked artifact…")}</span>;
  }
  const url = link.kind === "TEAM_MESSAGE" ? projectSectionHref(projectId, "chat", { channel: "team-chat", message: link.id }) : link.kind === "PLAN" ? projectSectionHref(projectId, "plan") : link.kind === "MANUSCRIPT" ? `/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(link.id)}` : link.kind === "EVIDENCE" ? projectSectionHref(projectId, "papers", { view: "evidence", evidence: link.id }) : link.kind === "PAPER" ? projectSectionHref(projectId, "papers", { paper: link.id }) : link.kind === "REPORT" ? `/reports/${encodeURIComponent(link.id)}` : link.kind === "TREND" ? projectSectionHref(projectId, "overview", { trend: link.id }) + `#trend-${link.id}` : link.kind === "REVIEW_REQUEST" ? `/review-requests/${encodeURIComponent(link.id)}` : link.kind === "QUESTION" ? projectSectionHref(projectId, "plan", { question: link.id }) + `#question-${link.id}` : link.kind === "PLAN_REVISION" ? projectSectionHref(projectId, "plan", { revision: link.id }) : projectSectionHref(projectId, link.kind === "GAP" ? "gaps" : link.kind === "SCREENING" ? "papers" : "manuscripts");
  return <Link className="coord-inline-link" to={url} {...linkTargetProps} onClick={event => handleClick(event, url)}><Link2 size={14} aria-hidden="true" />{linkLabel}</Link>;
}
export function WorkspaceComments({ projectId, targetKind, targetId, readOnly, mentor = false }: { projectId: string; targetKind: "TASK" | "PLAN_REVISION"; targetId: string; readOnly: boolean; mentor?: boolean }) {
  const { t } = useI18n();
  const userId = useAuthStore(state => state.user?.id);
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const comments = useWorkspaceResource(projectId, "comments", () => workspaceApi.comments(projectId, targetKind, targetId, page), { targetKind, targetId, page });
  const add = useMutation({
    mutationFn: (data: { body: string; mentions: string[]; clientKey: string }) => workspaceApi.comment(projectId, { ...data, targetKind, targetId }),
    onSuccess: () => {
      void Promise.all([
        client.invalidateQueries({ queryKey: ["project-workspace", userId, projectId, "comments"] }),
        client.invalidateQueries({ queryKey: ["project-workspace", userId, projectId, "task"] }),
        client.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
  });
  return <section className="coord-comments"><h3>{t("Comments")}</h3>{comments.isLoading ? <Skeleton className="h-16 w-full" /> : comments.isError ? <WorkspaceError error={comments.error} retry={() => void comments.refetch()} /> : <><CommentItems items={comments.data?.items ?? []} /><WorkspacePager data={comments.data} page={page} onPage={setPage} /></>}
    {!readOnly && <WorkspaceComposer projectId={projectId} allowMentions={!mentor} pending={add.isPending} error={add.error} onSubmit={data => add.mutateAsync(data)} />}</section>;
}
export function CommentItems({ items }: { items: WorkspaceComment[] }) {
  const { t } = useI18n();
  return items.length ? (
    <ol className="coord-comment-list space-y-2.5">
      {items.map(item => (
        <li key={item.id} className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5">
          <UserAvatar src={item.author.avatarUrl} name={item.author.name} className="mt-0.5 h-7 w-7 shrink-0 rounded-full text-[11px]" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="text-xs font-semibold text-foreground">{item.author.name}</strong>
              <span className="text-[11px] text-muted-foreground"><WorkspaceDate value={item.createdAt} /></span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{item.body}</p>
          </div>
        </li>
      ))}
    </ol>
  ) : (
    <p className="coord-muted text-xs text-muted-foreground">{t("No comments yet. Leave a question or a suggestion for the team.")}</p>
  );
}
export function WorkspaceComposer({ projectId, allowMentions = true, pending, error, onSubmit }: { projectId: string; allowMentions?: boolean; pending: boolean; error: unknown; onSubmit: (data: { body: string; mentions: string[]; clientKey: string }) => Promise<unknown> }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const attempt = useRef<{ content: string; key: string }>();
  const busy = useRef(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useUnsavedWorkspace(Boolean(body.trim()) || pending);
  return (
    <form
      className="coord-composer space-y-3"
      onSubmit={async e => {
        e.preventDefault();
        if (pending || busy.current || !body.trim()) return;
        const content = JSON.stringify({ body, mentions });
        if (attempt.current?.content !== content) attempt.current = { content, key: crypto.randomUUID() };
        busy.current = true;
        try {
          await onSubmit({ body, mentions, clientKey: attempt.current.key });
          setBody("");
          setMentions([]);
          if (detailsRef.current) detailsRef.current.open = false;
          attempt.current = undefined;
        } catch { /* Input remains available for retry. */ }
        finally { busy.current = false; }
      }}
    >
      <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
        <span>{t("Add a comment")}</span>
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          maxLength={10000}
          rows={3}
          required
          disabled={pending}
          placeholder={isVi ? "Nhập câu hỏi hoặc góp ý cho nhóm…" : "Write a question or suggestion for the team…"}
          className="min-h-[84px] w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
      </label>
      {allowMentions && (
        <fieldset disabled={pending} className="rounded-md border border-border/70 bg-muted/20 px-3 py-2">
          <details ref={detailsRef} className="space-y-2">
            <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
              {t("Notify a teammate")}
              {mentions.length > 0 && (
                <span className="ml-1.5 text-muted-foreground">({mentions.length})</span>
              )}
            </summary>
            <div className="pt-1">
              <WorkspacePeoplePicker projectId={projectId} value={mentions} onChange={setMentions} multiple hideLabel />
            </div>
          </details>
        </fieldset>
      )}
      {Boolean(error) && <WorkspaceError error={error} />}
      <div className="flex justify-end">
        <Button size="sm" disabled={pending || !body.trim()}>
          {t(pending ? "Sending…" : "Send comment")}
        </Button>
      </div>
    </form>
  );
}
export function WorkspaceHistory({ items }: { items: WorkspaceRevision[] }) {
  const { t } = useI18n();
  return <ol className="coord-history">{items.map(item => <li key={item.id}><details><summary><span>{t("Version {{version}}", { version: item.version })} · {item.actor.name}</span><WorkspaceDate value={item.createdAt} /></summary><dl>{Object.entries(item.snapshot).filter(([key]) => !["projectId", "clientKey", "id", "createdById", "recordedById", "authorId", "creationInput"].includes(key)).map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{typeof value === "object" ? JSON.stringify(value) : String(value ?? "")}</dd></div>)}</dl></details></li>)}</ol>;
}
export function WorkspaceEmpty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="coord-empty"><h3>{title}</h3><div>{children}</div></div>;
}
export type { WorkspacePerson };
