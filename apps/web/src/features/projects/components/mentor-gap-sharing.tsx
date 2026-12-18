import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { WorkspaceError } from "./workspace-common";
import type { MentorPermission } from "@trend/shared-types";

/** Explicit, owner-controlled snapshot sharing using the existing policy transaction. */
export function MentorGapSharing({ projectId, gapId }: { projectId: string; gapId: string }) {
  const { t } = useI18n(), actor = useAuthStore(state => state.user?.id), cache = useQueryClient();
  const [accessId, setAccessId] = useState("");
  const workspace = useQuery({ queryKey: ["mentor-access", actor, projectId, "gap-sharing"], queryFn: () => mentorAccessApi.workspace(projectId, 1, true), retry: false });
  const available = workspace.data?.policies.filter(item => item.policy.effective) ?? [];
  const entry = available.find(item => item.policy.id === accessId) ?? (available.length === 1 ? available[0] : undefined);
  const shared = entry?.shares.find(share => share.kind === "GAP" && share.resourceId === gapId && !share.revokedAt);
  const catalog = useQuery({ queryKey: ["mentor-access", actor, projectId, "gap-catalog", gapId], queryFn: () => mentorAccessApi.catalog(projectId, "GAP", 1, "", gapId), enabled: Boolean(workspace.data?.canManage && entry && !shared), retry: false });
  const candidate = catalog.data?.items.find(item => item.resourceId === gapId);
  const send = useMutation({ mutationFn: () => {
    if (!entry || !candidate) throw Error("Choose an active mentor and an available candidate.");
    return mentorAccessApi.configure(projectId, entry.policy.id, { preset: entry.policy.preset, permissions: [...new Set<MentorPermission>([...entry.policy.permissions, "GAPS_VIEW", "MENTOR_CHAT"])], expiresAt: entry.policy.expiresAt, expectedVersion: entry.policy.version, reason: "Share selected research gap for guidance", shares: [{ kind: "GAP", resourceId: gapId, sectionKey: "", title: candidate.title, content: candidate.content }] });
  }, onSuccess: async () => { await cache.invalidateQueries({ queryKey: ["mentor-access"] }); } });
  if (!workspace.data || available.length === 0 || workspace.data.readOnly) return null;
  return <section className="my-4 space-y-2 border-y py-3" aria-label={t("mentorGuidance.gapSharing")} data-no-i18n>
    <h3 className="text-sm font-semibold">{t("mentorGuidance.gapSharing")}</h3>
    <label className="block text-sm">{t("mentorGuidance.recipient")}<select aria-label={t("mentorGuidance.recipient")} className="ml-2 rounded border bg-background px-2 py-1" value={entry?.policy.id ?? ""} onChange={event => setAccessId(event.target.value)}><option value="" disabled>{t("Select an accepted mentor")}</option>{available.map(item => <option key={item.policy.id} value={item.policy.id}>{item.mentorName}</option>)}</select></label>
    {shared && entry ? <Button asChild size="sm" variant="outline"><Link to={`/projects/${projectId}?tab=chat&channel=mentors&guidance=1&guidanceCompose=1&mentorAccess=${entry.policy.id}&guidanceKind=GAP&guidanceResource=${gapId}`}>{t("mentorGuidance.requestGapFeedback")}</Link></Button> : workspace.data.canManage ? <><p className="text-xs text-muted-foreground">{t("mentorGuidance.gapShareNotice")}</p>{candidate && <p className="whitespace-pre-wrap text-sm">{candidate.content}</p>}<Button type="button" size="sm" variant="outline" disabled={!entry || !candidate || send.isPending} onClick={() => send.mutate()}>{t("mentorGuidance.shareGap")}</Button></> : <p className="text-xs text-muted-foreground">{t("mentorGuidance.ownerShareGap")}</p>}
    {(send.error || catalog.error) && <WorkspaceError error={send.error || catalog.error} />}
  </section>;
}
