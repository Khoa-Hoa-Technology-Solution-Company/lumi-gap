import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, GitMerge, RefreshCw, RotateCcw, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import type { Tag, TagSuggestion, TagSuggestionStatus } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { tagsApi } from "../api/catalog.api";
import {
  useAcceptTagSuggestion,
  useDelayedTagRefresh,
  useDismissTagSuggestion,
  useMergeTagSuggestion,
  useRefreshTagSuggestions,
  useRestoreTagSuggestion,
  useTagSuggestions,
} from "../hooks/use-tags";
import { AsyncPicker } from "./async-picker";
import { LevelBadge } from "./catalog-badges";
import { apiErr, ErrorState, formatDateTime } from "./catalog-ui";

function KindBadge({ kind }: { kind: TagSuggestion["kind"] }) {
  const { t } = useI18n();
  if (kind === "keyword") return <Badge variant="outline">{t("Keyword")}</Badge>;
  return <LevelBadge level={kind} />;
}

/** "+180% in 2 years (167 vs 43)" or, with nothing in the prior window, "new: 120 papers in the last 2 years". */
function GrowthText({ suggestion }: { suggestion: TagSuggestion }) {
  const { t } = useI18n();
  if (suggestion.priorCount === 0) {
    return <span>{t("new: {{count}} papers in the last 2 years", { count: suggestion.recentCount })}</span>;
  }
  const percent = Math.round(suggestion.growthRate * 100);
  const rising = percent >= 20;
  return (
    <span className={rising ? "font-medium text-emerald-700 dark:text-emerald-400" : undefined}>
      {t("{{growth}} in 2 years ({{recent}} vs {{prior}})", {
        growth: `${percent >= 0 ? "+" : ""}${percent}%`,
        recent: suggestion.recentCount,
        prior: suggestion.priorCount,
      })}
    </span>
  );
}

function SuggestionRow({ suggestion }: { suggestion: TagSuggestion }) {
  const { t } = useI18n();
  const accept = useAcceptTagSuggestion();
  const merge = useMergeTagSuggestion();
  const dismiss = useDismissTagSuggestion();
  const restore = useRestoreTagSuggestion();
  const refreshSoon = useDelayedTagRefresh();
  const [merging, setMerging] = useState(false);
  const busy = accept.isPending || merge.isPending || dismiss.isPending || restore.isPending;

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      toast.success(success);
      refreshSoon();
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{suggestion.name}</span>
            <KindBadge kind={suggestion.kind} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{t("{{count}} papers", { count: suggestion.paperCount.toLocaleString("en") })}</span>
            <span>{t("{{count}} not in any specific tag", { count: suggestion.uncoveredCount.toLocaleString("en") })}</span>
            <GrowthText suggestion={suggestion} />
          </div>
          {suggestion.overlapTag && suggestion.overlapShare ? (
            <p className="text-xs text-muted-foreground">
              {t("{{percent}} of these papers are already in", { percent: `${Math.round(suggestion.overlapShare * 100)}%` })}{" "}
              <Link to={`/admin/tags/${suggestion.overlapTag.id}`} className="underline">{suggestion.overlapTag.name}</Link>
            </p>
          ) : null}
          {suggestion.status === "accepted" && suggestion.createdTagId ? (
            <Link to={`/admin/tags/${suggestion.createdTagId}`} className="text-xs underline">{t("Open tag")}</Link>
          ) : null}
        </div>

        {suggestion.status === "pending" ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => run(
                () => accept.mutateAsync({ id: suggestion.id }),
                t("Tag “{{name}}” created. Papers are being tagged in the background.", { name: suggestion.name }),
              )}
            >
              <Check className="h-4 w-4" />
              {t("Accept")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} aria-expanded={merging} onClick={() => setMerging((value) => !value)}>
              <GitMerge className="h-4 w-4" />
              {t("Merge into tag")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => run(() => dismiss.mutateAsync(suggestion.id), t("Suggestion dismissed. It will not be suggested again."))}
            >
              <X className="h-4 w-4" />
              {t("Dismiss")}
            </Button>
          </div>
        ) : suggestion.status === "dismissed" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(() => restore.mutateAsync(suggestion.id), t("Suggestion restored."))}
          >
            <RotateCcw className="h-4 w-4" />
            {t("Restore")}
          </Button>
        ) : null}
      </div>

      {merging && suggestion.status === "pending" ? (
        <div className="max-w-md space-y-1">
          <p className="text-xs text-muted-foreground">
            {t("Adds “{{name}}” as an include rule of the tag you pick.", { name: suggestion.name })}
          </p>
          <AsyncPicker<Tag>
            label={t("Tag to merge into")}
            placeholder={t("Search active tags…")}
            cacheKey="merge-suggestion-tags"
            fetcher={async (query) => (await tagsApi.list({ ...(query ? { q: query } : {}), status: "active", pageSize: 10 })).data}
            getKey={(tag) => tag.id}
            renderOption={(tag) => (
              <span className="flex w-full justify-between gap-3">
                <span className="truncate">{tag.name}</span>
                <span className="tabular-nums text-muted-foreground">{tag.paperCount.toLocaleString("en")}</span>
              </span>
            )}
            onSelect={(tag) => {
              setMerging(false);
              void run(
                () => merge.mutateAsync({ id: suggestion.id, tagId: tag.id }),
                t("“{{name}}” added to “{{tag}}”. Papers are being re-tagged in the background.", { name: suggestion.name, tag: tag.name }),
              );
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * Step 2 of tag automation: the review queue. The tagging worker suggests topics, subfields and keywords with many
 * local papers that no specific tag covers; nothing reaches search until an admin accepts or merges one.
 */
export function TagSuggestionsPanel() {
  const { t } = useI18n();
  const [status, setStatus] = useState<Extract<TagSuggestionStatus, "pending" | "dismissed">>("pending");
  const suggestions = useTagSuggestions(status);
  const refresh = useRefreshTagSuggestions();
  const refreshSoon = useDelayedTagRefresh();
  const data = suggestions.data;
  const items = data?.suggestions ?? [];

  async function runGenerator() {
    try {
      await refresh.mutateAsync();
      toast.success(t("Looking for new suggestions in the background."));
      refreshSoon();
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  return (
    <section aria-labelledby="tag-suggestions-title" className="rounded-xl border bg-[hsl(var(--content-bg))] shadow-glass">
      <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 id="tag-suggestions-title" className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="h-4 w-4 text-amber-500" aria-hidden="true" />
            {t("Suggested tags")}
            {status === "pending" && data ? <Badge variant="secondary">{items.length}</Badge> : null}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("Topics and keywords with many papers that no specific tag covers yet, ranked by size and growth. Nothing changes until you accept one.")}
          </p>
          {data ? (
            <p className="text-xs text-muted-foreground">
              {data.generatedAt
                ? t("Last run {{time}}", { time: formatDateTime(data.generatedAt) })
                : t("Not run yet")}
              {" · "}
              {t("OpenAlex fields {{fields}} · at least {{min}} papers · up to {{max}} suggestions", {
                fields: data.settings.fieldIds.join(", "),
                min: data.settings.minPapers,
                max: data.settings.max,
              })}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <div role="group" aria-label={t("Suggestion status")} className="flex gap-1">
            {(["pending", "dismissed"] as const).map((item) => (
              <Button key={item} size="sm" variant={item === status ? "default" : "outline"} aria-pressed={item === status} onClick={() => setStatus(item)}>
                {item === "pending" ? t("Pending") : t("Dismissed")}
              </Button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={runGenerator} disabled={refresh.isPending}>
            <RefreshCw className="h-4 w-4" />
            {refresh.isPending ? t("Starting…") : t("Find suggestions")}
          </Button>
        </div>
      </div>

      {suggestions.isError ? (
        <ErrorState onRetry={() => suggestions.refetch()} />
      ) : suggestions.isLoading ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">{t("Loading…")}</p>
      ) : items.length ? (
        <ul className="max-h-[560px] divide-y overflow-y-auto">
          {items.map((suggestion) => <SuggestionRow key={suggestion.id} suggestion={suggestion} />)}
        </ul>
      ) : (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          {status === "pending"
            ? t("No suggestions right now. They are refreshed after every nightly tagging run, or press Find suggestions.")
            : t("No dismissed suggestions.")}
        </p>
      )}
    </section>
  );
}
