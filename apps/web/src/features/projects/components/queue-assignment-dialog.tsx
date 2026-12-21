import { useState } from "react";
import { toast } from "sonner";
import type { WorkspacePerson } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { screeningApi } from "../api/screening.api";
import { ScreeningError, useScreeningCommand } from "./screening-common";

const DEADLINE_OPTIONS = [
  { value: "", hours: null, labelKey: "No deadline (does not auto-expire)" },
  { value: "24", hours: 24, labelKey: "24 hours" },
  { value: "48", hours: 48, labelKey: "48 hours" },
  { value: "72", hours: 72, labelKey: "72 hours" },
  { value: "168", hours: 168, labelKey: "7 days" },
] as const;

export function QueueAssignmentDialog({ projectId, title, roundId, remaining, reviewers, onRefresh, onClose }: {
  projectId: string; title: string; roundId: string; remaining: number; reviewers: WorkspacePerson[];
  onRefresh: () => void; onClose: () => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const currentUserId = useAuthStore(state => state.user?.id);
  const command = useScreeningCommand(projectId);
  const [selected, setSelected] = useState<string[]>([]);
  const [deadlineValue, setDeadlineValue] = useState<string>("");
  const available = remaining > 0 && reviewers.length > 0;
  const changed = selected.length > remaining || selected.some(id => !reviewers.some(person => person.id === id));
  const canSubmit = available && !changed && selected.length > 0 && !command.isPending;
  const selectedDeadline = DEADLINE_OPTIONS.find(option => option.value === deadlineValue) ?? DEADLINE_OPTIONS[0];
  const assign = async () => {
    if (!canSubmit) return;
    const dueAt = selectedDeadline.hours ? new Date(Date.now() + selectedDeadline.hours * 3600000).toISOString() : null;
    const keyPayload = { mode: "ADD" as const, roundIds: [roundId], reviewerIds: selected, deadlineHours: selectedDeadline.hours };
    const ok = await command.run(keyPayload, clientKey =>
      screeningApi.assign(projectId, { mode: "ADD", roundIds: [roundId], reviewerIds: selected, dueAt, clientKey }),
    );
    if (!ok) { onRefresh(); return; }
    toast.success(t("Review assigned to {{names}}.", { names: reviewers.filter(p => selected.includes(p.id)).map(p => p.name).join(", ") }));
    onClose();
  };
  return <Dialog open onOpenChange={open => { if (!open && !command.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" closeLabel={t("Close")} data-no-i18n>
      <DialogHeader>
        <DialogTitle>{t("Assign review")}</DialogTitle>
        <DialogDescription className="break-words">{title}</DialogDescription>
      </DialogHeader>
      {available ? <fieldset disabled={command.isPending} className="min-w-0 space-y-3">
        <legend className="text-sm font-medium">{t(remaining === 1 ? "Choose one reviewer" : "Choose one or two reviewers")}</legend>
        <div className="max-h-[36dvh] overflow-y-auto rounded-md border divide-y">
          {reviewers.map(person => {
            const checked = selected.includes(person.id);
            const isSelf = Boolean(person.isSelf || (currentUserId && person.id === currentUserId));
            return <label key={person.id} className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted has-[:checked]:bg-accent has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} disabled={!checked && selected.length >= remaining}
                onChange={() => setSelected(previous => checked ? previous.filter(id => id !== person.id) : [...previous, person.id])} />
              <UserAvatar src={person.avatarUrl} name={person.name} className="h-7 w-7 rounded-full text-[11px]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-foreground">{person.name}</span>
                  {isSelf && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                      {isVi ? "Bạn" : "You"}
                    </span>
                  )}
                </span>
                {person.email && (
                  <span className="block truncate text-xs text-muted-foreground">{person.email}</span>
                )}
              </span>
            </label>;
          })}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`assign-deadline-${roundId}`} className="block text-sm font-medium text-foreground">
            {t("Review deadline")}
          </label>
          <select
            id={`assign-deadline-${roundId}`}
            value={deadlineValue}
            onChange={e => setDeadlineValue(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/30"
          >
            {DEADLINE_OPTIONS.map(option => (
              <option key={option.value || "none"} value={option.value}>{t(option.labelKey)}</option>
            ))}
          </select>
        </div>
        {changed && !command.isPending && <p role="alert" className="text-sm text-destructive">{t("Review slots changed. Please select again.")} <button type="button" className="underline" onClick={() => setSelected([])}>{t("Clear selection")}</button></p>}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(selectedDeadline.hours
            ? "Each reviewer gets a timed task (12h grace period before auto-release; extendable +24h)."
            : "Each reviewer gets a task that closes when they submit their review.")}
        </p>
      </fieldset> : !command.isPending && <p role="status" className="text-sm">{t("This paper is no longer available for assignment.")}</p>}
      <ScreeningError error={command.error} />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={command.isPending} onClick={onClose}>{t("Cancel")}</Button>
        <Button type="button" disabled={!canSubmit} onClick={() => void assign()}>{t(command.isPending ? "Assigning…" : "Confirm assignment")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
