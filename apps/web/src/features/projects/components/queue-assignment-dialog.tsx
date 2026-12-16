import { useState } from "react";
import { toast } from "sonner";
import type { WorkspacePerson } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { screeningApi } from "../api/screening.api";
import { ScreeningError, useScreeningCommand } from "./screening-common";

export function QueueAssignmentDialog({ projectId, title, roundId, remaining, reviewers, onRefresh, onClose }: {
  projectId: string; title: string; roundId: string; remaining: number; reviewers: WorkspacePerson[];
  onRefresh: () => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const command = useScreeningCommand(projectId);
  const [selected, setSelected] = useState<string[]>([]);
  const available = remaining > 0 && reviewers.length > 0;
  const changed = selected.length > remaining || selected.some(id => !reviewers.some(person => person.id === id));
  const canSubmit = available && !changed && selected.length > 0 && !command.isPending;
  const assign = async () => {
    if (!canSubmit) return;
    const payload = { mode: "ADD", roundIds: [roundId], reviewerIds: selected, dueAt: null };
    const ok = await command.run(payload, clientKey => screeningApi.assign(projectId, { ...payload, clientKey }));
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
      {available ? <fieldset disabled={command.isPending} className="min-w-0 space-y-2">
        <legend className="text-sm font-medium">{t(remaining === 1 ? "Choose one reviewer" : "Choose one or two reviewers")}</legend>
        <div className="max-h-[36dvh] overflow-y-auto rounded-md border divide-y">
          {reviewers.map(person => {
            const checked = selected.includes(person.id);
            return <label key={person.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted has-[:checked]:bg-accent has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} disabled={!checked && selected.length >= remaining}
                onChange={() => setSelected(previous => checked ? previous.filter(id => id !== person.id) : [...previous, person.id])} />
              <span className="min-w-0 break-words">{person.name}</span>
            </label>;
          })}
        </div>
        {changed && !command.isPending && <p role="alert" className="text-sm text-destructive">{t("Review slots changed. Please select again.")} <button type="button" className="underline" onClick={() => setSelected([])}>{t("Clear selection")}</button></p>}
        <p className="text-sm text-muted-foreground">{t("Each reviewer gets a task that closes when they submit their review.")}</p>
      </fieldset> : !command.isPending && <p role="status" className="text-sm">{t("This paper is no longer available for assignment.")}</p>}
      <ScreeningError error={command.error} />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={command.isPending} onClick={onClose}>{t("Cancel")}</Button>
        <Button type="button" disabled={!canSubmit} onClick={() => void assign()}>{t(command.isPending ? "Assigning…" : "Confirm assignment")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
