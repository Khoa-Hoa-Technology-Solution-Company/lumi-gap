import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { TagDeleteBlocker, TagDetail } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { useDeleteTagPermanently, useTagDeleteImpact } from "../hooks/use-tags";
import { apiErr, ErrorState } from "./catalog-ui";

const BLOCKER_LABELS: Record<TagDeleteBlocker, string> = {
  NOT_ARCHIVED: "Archive the tag first.",
  LIVE_CAMPAIGN: "An ingest campaign planned from this tag is still planned, running or paused. Finish or cancel it on the pipeline page.",
  LIVE_BACKFILL: "An OpenAlex import for this tag is still queued or running. Wait for it to finish.",
};

function ImpactRow({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-1.5">
      <span>
        {label}
        {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
      </span>
      <span className="tabular-nums font-medium">{value.toLocaleString("en")}</span>
    </li>
  );
}

/**
 * Permanent deletion of an archived tag. Shows what goes with it, lists anything that blocks the deletion, and asks
 * the admin to type the tag name. Archive remains the reversible option.
 */
export function DeleteTagDialog({ tag, open, onOpenChange }: {
  tag: Pick<TagDetail, "id" | "name">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const impact = useTagDeleteImpact(tag.id, open);
  const remove = useDeleteTagPermanently();
  const [typed, setTyped] = useState("");
  useEffect(() => { if (!open) setTyped(""); }, [open]);

  const data = impact.data;
  const nameMatches = typed.trim() === tag.name.trim();
  const canSubmit = Boolean(data?.canDelete) && nameMatches && !remove.isPending;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    try {
      const result = await remove.mutateAsync({ id: tag.id, confirmName: typed });
      toast.success(t("Tag “{{name}}” deleted permanently.", { name: result.name }));
      onOpenChange(false);
      navigate("/admin/tags", { replace: true });
    } catch (error) {
      toast.error(t(apiErr(error)));
      void impact.refetch();
    }
  }

  const paperTotal = data ? data.papers.rule + data.papers.embedding + data.papers.manual : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" />
              {t("Delete “{{name}}” permanently", { name: tag.name })}
            </DialogTitle>
            <DialogDescription>
              {t("This cannot be undone. Papers themselves are kept; only their link to this tag is removed. If you may need the tag again, keep it archived instead.")}
            </DialogDescription>
          </DialogHeader>

          {impact.isError ? (
            <ErrorState onRetry={() => impact.refetch()} />
          ) : !data ? (
            <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
          ) : (
            <>
              <ul className="divide-y rounded-md border px-3 text-sm">
                <ImpactRow
                  label={t("Papers losing this tag")}
                  value={paperTotal}
                  note={t("{{rule}} by rule · {{embedding}} by similarity · {{manual}} added by hand", {
                    rule: data.papers.rule, embedding: data.papers.embedding, manual: data.papers.manual,
                  })}
                />
                <ImpactRow label={t("Rules")} value={data.rules} />
                {data.papers.blocked ? <ImpactRow label={t("Papers an admin removed from the tag")} value={data.papers.blocked} /> : null}
                {data.watches.total ? (
                  <ImpactRow
                    label={t("Daily OpenAlex watches deleted")}
                    value={data.watches.total}
                    note={data.watches.enabled ? t("{{count}} still enabled", { count: data.watches.enabled }) : undefined}
                  />
                ) : null}
                {data.backfillRuns.total ? <ImpactRow label={t("Finished OpenAlex imports deleted")} value={data.backfillRuns.total} /> : null}
                {data.campaigns.total ? (
                  <ImpactRow label={t("Ingest campaigns unlinked")} value={data.campaigns.total} note={t("Imported papers stay in the corpus.")} />
                ) : null}
                {data.suggestions ? (
                  <ImpactRow label={t("Suggestions returned to the queue")} value={data.suggestions} />
                ) : null}
              </ul>

              {data.blockers.length ? (
                <div role="alert" className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
                  <p className="font-medium">{t("This tag cannot be deleted yet:")}</p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {data.blockers.map((blocker) => <li key={blocker}>{t(BLOCKER_LABELS[blocker])}</li>)}
                  </ul>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="confirm-tag-name" className="text-sm font-medium">
                    {t("Type {{name}} to confirm", { name: tag.name })}
                  </label>
                  <Input
                    id="confirm-tag-name"
                    autoComplete="off"
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    aria-invalid={typed.length > 0 && !nameMatches}
                  />
                </div>
              )}
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={remove.isPending}>{t("Cancel")}</Button>
            <Button type="submit" variant="destructive" disabled={!canSubmit}>
              {remove.isPending ? t("Deleting…") : t("Delete tag permanently")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
