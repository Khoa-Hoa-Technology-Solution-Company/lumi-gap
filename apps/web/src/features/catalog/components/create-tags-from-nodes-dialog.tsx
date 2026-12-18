import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { TagFromTaxonomyResult, TagFromTaxonomySkipReason, TaxonomyNode } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useCreateTagsFromTaxonomy } from "../hooks/use-tags";
import { LevelBadge } from "./catalog-badges";
import { apiErr, slugify } from "./catalog-ui";

export type SelectedNode = Pick<TaxonomyNode, "id" | "name" | "level" | "paperCount">;

const SKIP_LABELS: Record<TagFromTaxonomySkipReason, string> = {
  ALREADY_COVERED: "An active tag already includes this node",
  SLUG_TAKEN: "A tag with this name already exists",
  NOT_FOUND: "Node not found",
};

/**
 * Step 1 of tag automation: turn admin-picked taxonomy nodes into tags, one per node. Each tag is named after its
 * node and gets a single include rule on it; the local paper count is what the tag will hold before embedding
 * expansion. Nothing is created until the admin confirms.
 */
export function CreateTagsFromNodesDialog({ open, nodes: selected, onOpenChange, onCreated }: {
  open: boolean;
  nodes: SelectedNode[];
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const create = useCreateTagsFromTaxonomy();
  const [result, setResult] = useState<TagFromTaxonomyResult>();
  // Frozen while open: the page clears its selection after a create, but the dialog keeps showing what was sent.
  const [nodes, setNodes] = useState(selected);
  useEffect(() => { if (open) setNodes(selected); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function close(next: boolean) {
    if (!next) setResult(undefined);
    onOpenChange(next);
  }

  async function submit() {
    try {
      const data = await create.mutateAsync(nodes.map((node) => node.id));
      setResult(data);
      if (data.created.length) {
        toast.success(t("Created {{count}} tags. Papers are being tagged in the background.", { count: data.created.length }));
        onCreated();
      }
      if (!data.skipped.length) close(false);
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  const total = nodes.reduce((sum, node) => sum + node.paperCount, 0);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Create tags from {{count}} nodes", { count: nodes.length })}</DialogTitle>
          <DialogDescription>
            {t("Each node becomes one tag named after it, with one include rule on the node. You can rename a tag or add rules afterwards.")}
          </DialogDescription>
        </DialogHeader>

        {result?.skipped.length ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("Skipped {{count}} nodes:", { count: result.skipped.length })}</p>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto text-sm">
              {result.skipped.map((item) => (
                <li key={item.nodeId} className="rounded-md border px-3 py-2">
                  <div className="font-medium">{item.name ?? item.nodeId}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(SKIP_LABELS[item.reason])}
                    {item.tagId ? (
                      <>
                        {" · "}
                        <Link to={`/admin/tags/${item.tagId}`} className="underline" onClick={() => close(false)}>{t("Open tag")}</Link>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-sm">
            {nodes.map((node) => (
              <li key={node.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{node.name}</div>
                  <div className="truncate font-mono text-xs text-muted-foreground">{slugify(node.name)}</div>
                </div>
                <LevelBadge level={node.level} />
                <span className="w-24 text-right tabular-nums text-muted-foreground">
                  {t("{{count}} papers", { count: node.paperCount.toLocaleString("en") })}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!result ? (
          <p className="text-xs text-muted-foreground">
            {t("{{count}} local papers under the selected nodes in total. Nodes that an active tag already includes are skipped.", { count: total.toLocaleString("en") })}
          </p>
        ) : null}

        <DialogFooter>
          {result ? (
            <Button onClick={() => close(false)}>{t("Close")}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)} disabled={create.isPending}>{t("Cancel")}</Button>
              <Button onClick={submit} disabled={create.isPending || nodes.length === 0}>
                {create.isPending ? t("Creating…") : t("Create {{count}} tags", { count: nodes.length })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
