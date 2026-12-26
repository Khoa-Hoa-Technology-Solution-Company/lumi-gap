import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CircleAlert, History } from "lucide-react";
import type {
  IntegrityAiDeclarationInput,
  IntegrityReadiness,
  IntegrityRightsInput,
  IntegrityStoredRecord,
  ManuscriptAttributionHistoryItem,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { manuscriptIntegrityApi as api } from "./manuscript-integrity.api";
import { manuscriptsApi } from "./manuscripts.api";
import { ManuscriptAttributionDialog } from "./components/manuscript-attribution-dialog";
import { canLeaveWorkspace } from "@/features/projects/components/workspace-common";

function formatShortDateTime(iso: string, language: string): string {
  const locale = language === "vi" ? "vi-VN" : "en-US";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(parsed);
}

function formatSnapshotCaption(label: string, language: string): string {
  const locale = language === "vi" ? "vi-VN" : "en-US";
  return label
    .replace(/^PDF\s*·\s*/i, "")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, iso => {
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) return iso;
      return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(parsed);
    })
    .trim();
}

const integrityLabelKey = (value: string) => `integrity.${value}`;
const control =
  "w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

function isScopedAccessFallbackError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status === 403 || status === 404;
}

function Failure({ error }: { error: unknown }) {
  const { t } = useI18n();
  const reason = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(reason ?? "Integrity evidence could not be loaded or saved. Your input is retained.")}
    </p>
  );
}

type Save = (input: unknown) => Promise<IntegrityStoredRecord>;

function Acknowledge({
  record,
  save,
  permitted,
  busy,
  viewerId,
}: {
  record?: IntegrityStoredRecord;
  save: Save;
  permitted: boolean;
  busy: boolean;
  viewerId?: string;
}) {
  const { t } = useI18n();
  const user = useAuthStore(state => state.user?.id);
  const [confirmed, setConfirmed] = useState(false);
  if (!record || !permitted) return null;
  const did = record.acknowledgedBy.some(ack => ack.userId === (viewerId ?? user));
  return (
    <div className="space-y-3 border-t pt-4">
      <p className="text-xs text-muted-foreground">
        {t("Author acknowledgments")}: {record.acknowledgedBy.length}
      </p>
      {did ? (
        <p className="text-sm">{t("You acknowledged this declaration.")}</p>
      ) : (
        <>
          <label className="flex items-start gap-2 text-sm leading-6">
            <input
              type="checkbox"
              className="mt-1.5"
              checked={confirmed}
              onChange={event => setConfirmed(event.target.checked)}
              disabled={busy}
            />
            {t("I reviewed this snapshot's declaration and accept responsibility for checking its accuracy, claims, citations, methods and conclusions.")}
          </label>
          <Button
            disabled={!confirmed || busy}
            onClick={() =>
              void save({
                kind: "ACKNOWLEDGE",
                recordId: record.id,
                evidenceDigest: record.evidenceDigest,
                confirmed: true,
              }).catch(() => {})
            }
          >
            {t(record.kind === "AI_DECLARATION" ? "Confirm AI disclosure" : "Acknowledge as myself")}
          </Button>
        </>
      )}
    </div>
  );
}

function DeclarationDetails({ record }: { record: IntegrityStoredRecord }) {
  const { t } = useI18n();
  const content = record.content as Partial<IntegrityRightsInput & IntegrityAiDeclarationInput> & {
    internalOperations?: IntegrityReadiness["aiOperations"];
  };
  const facts =
    record.kind === "AI_DECLARATION"
      ? [
          ["AI disclosure wording", content.disclosure],
          ["Venue or institutional AI policy", content.venuePolicy],
        ]
      : [
          ["Claimed rights holders (one per line)", content.holders?.join("\n")],
          ["Basis of the rights claim", content.basis ? t(integrityLabelKey(content.basis)) : undefined],
          ["Explanation and basis", content.basisExplanation],
          ["Institutional or contractual arrangement", content.institutionalArrangement],
          ["Third-party content and licenses", content.thirdPartyContent],
          ["Sharing or publication restrictions", content.restrictions],
          ["Unresolved ownership questions", content.unresolvedQuestions],
        ];
  return (
    <div className="space-y-5">
      <dl className="space-y-4">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm font-medium">{t(label!)}</dt>
              <dd className="mt-1 max-w-prose whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                {value}
              </dd>
            </div>
          ))}
      </dl>
      {content.prohibitsInternalSubmission && (
        <p className="text-sm font-medium text-destructive">
          {t("A documented restriction prohibits internal submission of this snapshot.")}
        </p>
      )}
      {content.externalUsage?.map((tool, index) => (
        <div key={index} className="border-t pt-3 text-sm">
          <p className="font-medium">
            {tool.tool} · {t(integrityLabelKey(tool.category))}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words leading-6">{tool.purpose}</p>
          {tool.affectedSections && (
            <p className="mt-1 text-muted-foreground">
              {t("Affected manuscript sections")}: {tool.affectedSections}
            </p>
          )}
        </div>
      ))}
      {content.internalOperations?.map(operation => (
        <p key={operation.id} className="border-t pt-3 text-sm">
          {operation.actorName} · {t(integrityLabelKey(operation.category))} · {t("Recorded accepted edits")}:{" "}
          {operation.acceptedEdits.length}
        </p>
      ))}
      {content.supportingReferences?.map(href => (
        <a key={href} className="block break-all text-sm text-primary underline" href={href} target="_blank" rel="noopener noreferrer">
          {href}
        </a>
      ))}
    </div>
  );
}

function DeclarationPacket({
  projectId,
  manuscriptId,
  snapshotId,
  recordId,
}: {
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  recordId: string;
}) {
  const { t } = useI18n();
  const cache = useQueryClient();
  const user = useAuthStore(state => state.user?.id);
  const key = ["integrity-declaration-packet", user, projectId, manuscriptId, snapshotId, recordId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.packet(projectId, manuscriptId, snapshotId, recordId),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (input: unknown) => api.command(projectId, manuscriptId, snapshotId, input),
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
  if (query.isLoading) return <Skeleton className="h-64" />;
  if (!query.data || query.isError) {
    return (
      <div className="space-y-3">
        <Failure error={query.error} />
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t("Try again")}
        </Button>
      </div>
    );
  }
  return (
    <section className="space-y-5">
      <h2 className="text-lg font-semibold">{t("Snapshot declaration for author review")}</h2>
      <p className="text-sm text-muted-foreground">
        {t("This limited author packet does not grant access to manuscript sources or private project resources.")}
      </p>
      <DeclarationDetails record={query.data.record} />
      {query.data.stale && (
        <p role="status" className="text-sm text-amber-700">
          {t("This declaration no longer matches the current evidence. Review the latest version or ask the owner to update it.")}
          {query.data.latestRecordId !== recordId && (
            <Link className="ml-2 text-primary underline" to={`?snapshot=${snapshotId}&declaration=${query.data.latestRecordId}`}>
              {t("Load current declaration")}
            </Link>
          )}
        </p>
      )}
      <p className="text-xs [overflow-wrap:anywhere]">
        {t("Snapshot checksum")}: {query.data.snapshotChecksum}
      </p>
      <Acknowledge
        record={query.data.record}
        viewerId={query.data.viewerId}
        save={mutation.mutateAsync}
        permitted={!query.data.stale && query.data.canAcknowledge}
        busy={mutation.isPending}
      />
      {mutation.isError && <Failure error={mutation.error} />}
      <p className="text-sm text-muted-foreground">{t(query.data.notice)}</p>
    </section>
  );
}

function SnapshotWorkspace({
  projectId,
  manuscriptId,
  snapshotId,
  selectedCheckId,
  isHistoricalSnapshot = false,
  latestSnapshot,
  onSelectSnapshot,
  onSelectCheck,
}: {
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  selectedCheckId?: string;
  isHistoricalSnapshot?: boolean;
  latestSnapshot?: { id: string; sourceVersion: number };
  onSelectSnapshot?: (id: string) => void;
  onSelectCheck: (checkId: string | undefined) => void;
}) {
  const { t } = useI18n();
  const user = useAuthStore(state => state.user?.id);
  const key = ["manuscript-integrity", user, projectId, manuscriptId, snapshotId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.overview(projectId, manuscriptId, snapshotId),
    retry: false,
    refetchInterval: 30000,
  });

  const attributionQuery = useQuery({
    queryKey: ["manuscript-attribution-check", projectId, manuscriptId, snapshotId, selectedCheckId ?? "current"],
    queryFn: () => manuscriptsApi.attributionCheck(projectId, manuscriptId, snapshotId, selectedCheckId),
    enabled: Boolean(projectId && manuscriptId && snapshotId) && typeof manuscriptsApi.attributionCheck === "function",
    retry: false,
  });

  if (query.isLoading) return <Skeleton className="h-80" />;
  if (!query.data) {
    if (query.isError && isScopedAccessFallbackError(query.error)) {
      return (
        <Navigate
          replace
          to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}/attribution/${encodeURIComponent(snapshotId)}`}
        />
      );
    }
    return (
      <div className="space-y-3">
        <Failure error={query.error} />
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t("Try again")}
        </Button>
      </div>
    );
  }

  const view = query.data;
  const attributionData = attributionQuery.data;
  const declarationHistory = attributionData?.declarationHistory ?? [];
  const currentDecl = declarationHistory.find(item => item.isCurrent) ?? declarationHistory[0];
  const isHistoricalDeclaration = Boolean(attributionData?.isHistoricalDeclaration && currentDecl);
  const canWrite = isHistoricalSnapshot || isHistoricalDeclaration ? false : view.permissions.canWrite;

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      {isHistoricalSnapshot && latestSnapshot ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p className="leading-6 text-foreground">
              {t(
                "Viewing older version v{{version}} (read-only). Editing declarations and confirmations only apply to the latest version v{{latest}}.",
                { version: view.snapshotVersion, latest: latestSnapshot.sourceVersion },
              )}
            </p>
          </div>
          {onSelectSnapshot && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0 bg-background"
              onClick={() => onSelectSnapshot(latestSnapshot.id)}
            >
              {t("Switch to latest (v{{latest}})", { latest: latestSnapshot.sourceVersion })}
            </Button>
          )}
        </div>
      ) : isHistoricalDeclaration && currentDecl && attributionData ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p className="leading-6 text-foreground">
              {t(
                "Viewing superseded declaration #{{version}} (read-only). Editing and confirmations only apply to the current declaration #{{current}}.",
                { version: attributionData.version, current: currentDecl.version },
              )}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0 bg-background"
            onClick={() => onSelectCheck(undefined)}
          >
            {t("Switch to current (#{{current}})", { current: currentDecl.version })}
          </Button>
        </div>
      ) : !view.currentSnapshot ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm leading-6">
          <CircleAlert className="mt-1 size-4 shrink-0 text-warning" aria-hidden />
          {t("The working manuscript has changed. These results only apply to saved version v{{version}}.", {
            version: view.snapshotVersion,
          })}
        </p>
      ) : null}

      {query.isError && <Failure error={query.error} />}

      <ManuscriptAttributionDialog
        inline
        projectId={projectId}
        manuscriptId={manuscriptId}
        snapshotId={snapshotId}
        checkId={selectedCheckId}
        snapshotLabel={view.authorship.snapshotLabel}
        sourceVersion={view.snapshotVersion}
        canWrite={canWrite}
        readOnlySnapshot={isHistoricalSnapshot || isHistoricalDeclaration}
      />
    </div>
  );
}

export function ManuscriptIntegrityPage() {
  const { projectId = "", id = "" } = useParams();
  const { t, language } = useI18n();
  const [params, setParams] = useSearchParams();
  const user = useAuthStore(state => state.user?.id);
  const declaration = params.get("declaration");
  const requestedSnapshot = params.get("snapshot");
  const requestedCheck = params.get("check") || undefined;

  const versions = useQuery({
    queryKey: ["integrity-snapshots", user, projectId, id],
    queryFn: () => manuscriptsApi.snapshots(projectId, id),
    enabled: !declaration,
    retry: false,
  });

  // Group identical saves, but keep submitted versions distinct from unsubmitted copies.
  const uniqueVersions = (() => {
    const list = versions.data ?? [];
    const byKey = new Map<string, typeof list>();
    for (const item of list) {
      const groupKey = item.checksum && !item.submissionId ? `sha:${item.checksum}` : `id:${item.id}`;
      const bucket = byKey.get(groupKey);
      if (bucket) bucket.push(item);
      else byKey.set(groupKey, [item]);
    }
    return [...byKey.values()].map(
      bucket => (requestedSnapshot ? bucket.find(item => item.id === requestedSnapshot) : undefined) ?? bucket[0]!,
    );
  })();

  const snapshotId = requestedSnapshot ?? uniqueVersions[0]?.id;
  const latestVersion = uniqueVersions[0];
  const selectedVersion = uniqueVersions.find(item => item.id === snapshotId);
  const isHistoricalSnapshot = Boolean(latestVersion && snapshotId && snapshotId !== latestVersion.id);

  const attributionMeta = useQuery({
    queryKey: ["manuscript-attribution-check", projectId, id, snapshotId ?? "", requestedCheck ?? "current"],
    queryFn: () => manuscriptsApi.attributionCheck(projectId, id, snapshotId!, requestedCheck),
    enabled: !declaration && Boolean(projectId && id && snapshotId) && !versions.isError && typeof manuscriptsApi.attributionCheck === "function",
    retry: false,
  });

  if (!declaration && requestedSnapshot && versions.isError && isScopedAccessFallbackError(versions.error)) {
    return (
      <Navigate
        replace
        to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(id)}/attribution/${encodeURIComponent(requestedSnapshot)}`}
      />
    );
  }

  const declarationHistory: ManuscriptAttributionHistoryItem[] = attributionMeta.data?.declarationHistory ?? [];
  const currentDecl = declarationHistory.find(item => item.isCurrent) ?? declarationHistory[0];
  const activeCheckValue = requestedCheck && declarationHistory.some(item => item.checkId === requestedCheck)
    ? requestedCheck
    : currentDecl?.checkId ?? "";

  const selectCheck = (nextCheckId: string | undefined) => {
    void canLeaveWorkspace().then(allowed => {
      if (!allowed) return;
      const next = new URLSearchParams(params);
      if (nextCheckId && nextCheckId !== currentDecl?.checkId) next.set("check", nextCheckId);
      else next.delete("check");
      setParams(next, { replace: true });
    });
  };

  const declarationOptionLabel = (item: ManuscriptAttributionHistoryItem) =>
    [
      t("Declaration #{{version}}", { version: item.version }),
      t(item.isCurrent ? "Current" : "Superseded"),
      formatShortDateTime(item.createdAt, language),
    ]
      .filter(Boolean)
      .join(" · ");

  const staticCaption = selectedVersion
    ? [
        !isHistoricalSnapshot && t("Latest manuscript"),
        selectedVersion.submissionId && t("Submitted for review"),
        formatSnapshotCaption(selectedVersion.label, language),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div
      data-no-i18n
      data-content-layout="contained"
      className="mx-auto w-full min-w-0 max-w-4xl space-y-4 px-4 py-4 sm:space-y-5 sm:px-6 sm:py-7"
    >
      <Link
        to={`/projects/${projectId}/manuscripts/${id}`}
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={16} aria-hidden />
        {t("Back to manuscript")}
      </Link>

      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">
            {t(declaration ? "Research Integrity Center" : "Authorship confirmation")}
          </h1>
          {!declaration && (
            <p className="text-sm leading-6 text-muted-foreground">
              {t("Complete author confirmations to unlock a clean PDF and submit this manuscript.")}
            </p>
          )}
        </div>

        {!declaration && declarationHistory.length >= 2 ? (
          <label className="min-w-0 space-y-1 text-sm sm:w-72 sm:shrink-0">
            <span className="block text-[13px] font-medium">{t("Declaration version")}</span>
            <select
              aria-label={t("Declaration version")}
              className={`${control} truncate bg-card`}
              value={activeCheckValue}
              onChange={event => {
                const nextId = event.target.value;
                selectCheck(nextId === currentDecl?.checkId ? undefined : nextId);
              }}
            >
              {declarationHistory.map(item => (
                <option key={item.checkId} value={item.checkId}>
                  {declarationOptionLabel(item)}
                </option>
              ))}
            </select>
          </label>
        ) : !declaration && staticCaption ? (
          <p className="min-w-0 break-words text-sm text-muted-foreground sm:max-w-72 sm:shrink-0">
            {staticCaption}
          </p>
        ) : null}
      </header>

      {declaration && snapshotId ? (
        <DeclarationPacket
          key={`${user}:${declaration}`}
          projectId={projectId}
          manuscriptId={id}
          snapshotId={snapshotId}
          recordId={declaration}
        />
      ) : versions.isLoading ? (
        <Skeleton className="h-64" />
      ) : versions.isError ? (
        <div className="space-y-3">
          <Failure error={versions.error} />
          <Button onClick={() => void versions.refetch()}>{t("Try again")}</Button>
        </div>
      ) : snapshotId ? (
        <SnapshotWorkspace
          key={`${user}:${projectId}:${id}:${snapshotId}:${requestedCheck ?? "current"}`}
          projectId={projectId}
          manuscriptId={id}
          snapshotId={snapshotId}
          selectedCheckId={requestedCheck}
          isHistoricalSnapshot={isHistoricalSnapshot}
          latestSnapshot={latestVersion ? { id: latestVersion.id, sourceVersion: latestVersion.sourceVersion } : undefined}
          onSelectSnapshot={nextId => {
            void canLeaveWorkspace().then(allowed => {
              if (allowed) setParams({ snapshot: nextId });
            });
          }}
          onSelectCheck={selectCheck}
        />
      ) : (
        <section className="space-y-4 rounded-lg border bg-card p-5">
          <p className="max-w-prose text-sm leading-6">
            {t("Create a saved snapshot from manuscript version history before checking research integrity.")}
          </p>
          <Button asChild size="sm">
            <Link to={`/projects/${projectId}/manuscripts/${id}`}>
              {t("Open manuscript")}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </section>
      )}
    </div>
  );
}
