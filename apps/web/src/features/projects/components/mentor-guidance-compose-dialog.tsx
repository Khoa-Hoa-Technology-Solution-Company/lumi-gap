import { useEffect, useState } from "react";
import type { AssignMentorTaskInput, MentorGuidanceIntent, MentorResourceSummary, MentorTaskAssignee } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { WorkspaceError } from "./workspace-common";

const emptyDraft = { title: "", body: "", shareId: "", due: "", assigneeId: "", audience: "TEAM" as "TEAM" | "MEMBER", priority: "MEDIUM" as NonNullable<AssignMentorTaskInput["priority"]> };
type Draft = typeof emptyDraft;

function readDraft(key: string, suggestedTitle: string, initialShare: string): Draft {
  const fallback = { ...emptyDraft, title: suggestedTitle, shareId: initialShare };
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    if (!stored) return fallback;
    return {
      title: typeof stored.title === "string" ? stored.title.slice(0, 160) : fallback.title,
      body: typeof stored.body === "string" ? stored.body.slice(0, 5000) : "",
      shareId: typeof stored.shareId === "string" ? stored.shareId : fallback.shareId,
      due: typeof stored.due === "string" ? stored.due : "",
      audience: stored.audience === "MEMBER" ? "MEMBER" : "TEAM",
      assigneeId: typeof stored.assigneeId === "string" ? stored.assigneeId : "",
      priority: stored.priority && ["LOW", "MEDIUM", "HIGH", "URGENT"].includes(stored.priority) ? stored.priority : "MEDIUM",
    };
  } catch { return fallback; }
}

export function MentorGuidanceComposeDialog({ draftKey, shares, initialShare = "", source, assignableMembers, pending, error, onClose, onSend, onAssign }: {
  draftKey: string;
  shares: MentorResourceSummary[];
  initialShare?: string;
  source?: { id: string; title: string };
  assignableMembers?: MentorTaskAssignee[];
  onAssign?: (input: Omit<AssignMentorTaskInput, "clientKey">) => Promise<boolean>;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onSend: (input: { kind: "MESSAGE"; body: string; shareId: string | null; guidance: MentorGuidanceIntent }) => Promise<boolean>;
}) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const [draft, setDraft] = useState(() => readDraft(draftKey, source?.title.slice(0, 160) ?? "", initialShare));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }));
  useEffect(() => {
    try { sessionStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* The current draft stays in memory. */ }
  }, [draft, draftKey]);
  const title = draft.title.trim(), body = draft.body.trim();
  const staleShare = Boolean(draft.shareId && !shares.some(share => share.id === draft.shareId));
  const direct = draft.audience === "MEMBER" && assignableMembers !== undefined;
  const invalidAssignee = direct && !assignableMembers.some(member => member.id === draft.assigneeId);
  const invalid = title.length < 3 || body.length < 3 || staleShare || invalidAssignee;

  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-no-i18n>
      <DialogHeader>
        <DialogTitle>{t("mentorGuidance.assignTask")}</DialogTitle>
        <DialogDescription>{t("mentorGuidance.assignmentHint")}</DialogDescription>
      </DialogHeader>
      <form className="research-guidance-compose !m-0 !border-0 !p-0" onSubmit={async event => {
        event.preventDefault();
        if (pending || invalid) return;
        const dueAt = draft.due ? `${draft.due}T00:00:00.000Z` : null;
        const guidance: MentorGuidanceIntent = {
          type: "SUGGESTION",
          title,
          responseRequested: true,
          taskProposal: { title, expectedOutcome: body, suggestedDueAt: dueAt, sourceFeedbackId: source?.id ?? null },
        };
        const saved = direct
          ? await onAssign?.({ title, expectedOutcome: body, dueAt, assigneeId: draft.assigneeId, shareId: draft.shareId || null, sourceFeedbackId: source?.id ?? null, priority: draft.priority })
          : await onSend({ kind: "MESSAGE", body, shareId: draft.shareId || null, guidance });
        if (saved) {
          try { sessionStorage.removeItem(draftKey); } catch { /* Nothing to clear in unavailable storage. */ }
          onClose();
        }
      }}>
        <fieldset disabled={pending}>
          {source && <p className="research-guidance-meta">{vi ? "Nguồn" : "Source"} · {source.title}</p>}
          <label>{t("mentorGuidance.proposalTaskName")}
            <input required minLength={3} maxLength={160} value={draft.title} onChange={event => set("title", event.target.value)} />
          </label>
          <label>{t("mentorGuidance.proposalOutcome")}
            <textarea required minLength={3} maxLength={4000} rows={4} value={draft.body} onChange={event => set("body", event.target.value)} />
          </label>
          <label>{t("mentorGuidance.assignTo")}
            <select aria-label={t("mentorGuidance.assignTo")} value={direct ? "MEMBER" : "TEAM"} onChange={event => set("audience", event.target.value === "MEMBER" ? "MEMBER" : "TEAM")}>
              <option value="TEAM">{t("mentorGuidance.assignTeam")}</option>
              <option value="MEMBER" disabled={!assignableMembers?.length}>{t("mentorGuidance.assignMember")}</option>
            </select>
          </label>
          {!assignableMembers?.length && <p className="research-guidance-meta">{t(assignableMembers ? "mentorGuidance.noAssignableMembers" : "mentorGuidance.assignmentPermissionNeeded")}</p>}
          {direct && <label>{t("mentorGuidance.assignee")}
            <select aria-label={t("mentorGuidance.assignee")} required value={draft.assigneeId} onChange={event => set("assigneeId", event.target.value)}>
              <option value="">{t("mentorGuidance.selectAssignee")}</option>
              {assignableMembers.map(member => <option key={member.id} value={member.id}>{member.name}{member.role === "OWNER" ? (vi ? " (Chủ dự án)" : " (Project owner)") : ""}</option>)}
            </select>
          </label>}
          <label>{t("mentorGuidance.proposalDueOptional")}<input type="date" value={draft.due} onChange={event => set("due", event.target.value)} /></label>
          {direct && <details className="mt-2 text-sm">
            <summary className="cursor-pointer">{t("mentorGuidance.assignmentOptions")}</summary>
            <label>{t("Priority")}
              <select value={draft.priority} onChange={event => set("priority", event.target.value as Draft["priority"])}>
                {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map(priority => <option key={priority} value={priority}>{t({ LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" }[priority])}</option>)}
              </select>
            </label>
          </details>}
          {(shares.length > 0 || staleShare) && <label>{t("mentorGuidance.relatedArtifact")}
            <select value={draft.shareId} onChange={event => set("shareId", event.target.value)}>
              <option value="">{t("mentorGuidance.noArtifact")}</option>
              {staleShare && <option value={draft.shareId} disabled>{t("mentorGuidance.unavailableArtifact")}</option>}
              {shares.map(share => <option key={share.id} value={share.id}>{share.title}</option>)}
            </select>
          </label>}
          {Boolean(error) && <WorkspaceError error={error} />}
          <DialogFooter className="pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
            <Button type="submit" disabled={invalid}>
              {t(pending ? "mentorGuidance.sending" : direct ? "mentorGuidance.assignTask" : "mentorGuidance.sendProposal")}
            </Button>
          </DialogFooter>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>;
}
