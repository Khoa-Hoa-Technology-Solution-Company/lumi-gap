import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, Cpu, KeyRound, Loader2, Pencil, Plus, Power, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import type { PlatformApiKey, PlatformApiKeyProvider, PlatformApiKeyPurpose, PlatformApiKeySettings, PlatformApiKeyStatus } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { apiKeysApi, type ApiKeyChanges } from "../api/api-keys.api";
import { AdminErrorPanel } from "./admin-state-panels";
import { parseApiKeyJson, type ParsedApiKey } from "../utils/parse-api-key-json";

const queryKey = ["admin", "api-keys"];
type Translate = ReturnType<typeof useI18n>["t"];

function errorMessage(error: unknown, t: Translate) {
  return (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? t("Could not complete this request. Please try again.");
}

const STATUS_STYLE: Record<PlatformApiKeyStatus, string> = {
  ACTIVE: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  COOLDOWN: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  INVALID: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  DISABLED: "border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300",
};

function StatusBadge({ status, t }: { status: PlatformApiKeyStatus; t: Translate }) {
  const label = { ACTIVE: t("Ready"), COOLDOWN: t("Cooling down"), INVALID: t("Rejected"), DISABLED: t("Disabled") }[status];
  return <Badge variant="outline" className={cn("whitespace-nowrap", STATUS_STYLE[status])}>{label}</Badge>;
}

interface Form { label: string; apiKey: string; priority: string; purpose: PlatformApiKeyPurpose; baseUrl: string; model: string }
const emptyForm = (priority: number): Form => ({ label: "", apiKey: "", priority: String(priority), purpose: "ALL", baseUrl: "", model: "" });
/** OPENAI_COMPATIBLE: an endpoint with its own base URL and model, used only for paper extraction. */
const hasEndpoint = (provider: PlatformApiKeyProvider) => provider === "OPENAI_COMPATIBLE";

const PURPOSE_LABEL: Record<PlatformApiKeyPurpose, string> = {
  ALL: "All calls",
  GENERATE: "Extraction & LLM only",
  EMBED: "Embeddings only",
  KNOWLEDGE_EMBED: "Knowledge embeddings",
};

function KeyForm({ form, onChange, keyRequired, busy, submitLabel, onSubmit, onCancel, t, showPurpose, showEndpoint = false }: {
  form: Form; onChange: (form: Form) => void; keyRequired: boolean; busy: boolean; submitLabel: string;
  onSubmit: () => void; onCancel: () => void; t: Translate; showPurpose: boolean; showEndpoint?: boolean;
}) {
  const valid = form.label.trim() && (!keyRequired || form.apiKey.trim().length >= 8) && /^\d+$/.test(form.priority)
    && (!showEndpoint || (/^https?:\/\/\S+$/i.test(form.baseUrl.trim()) && /^\S+$/.test(form.model.trim())));
  return <form className={cn("grid gap-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 sm:items-end dark:border-blue-900 dark:bg-blue-950/20", showEndpoint ? "sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1fr_1fr_7rem_auto]" : showPurpose ? "sm:grid-cols-[1fr_1.4fr_7rem_11rem_auto]" : "sm:grid-cols-[1fr_1.4fr_7rem_auto]")} onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(); }}>
    <div className="space-y-1.5"><Label htmlFor="api-key-label">{t("Name")}</Label>
      <Input id="api-key-label" value={form.label} maxLength={100} placeholder={showEndpoint ? t("e.g. LM Studio on my PC") : t("e.g. Project lumiGAP")} onChange={(event) => onChange({ ...form, label: event.target.value })} /></div>
    {showEndpoint ? <div className="space-y-1.5"><Label htmlFor="api-key-base-url">{t("Base URL")}</Label>
      <Input id="api-key-base-url" value={form.baseUrl} maxLength={500} spellCheck={false} placeholder="http://localhost:1234/v1" onChange={(event) => onChange({ ...form, baseUrl: event.target.value })} /></div> : null}
    {showEndpoint ? <div className="space-y-1.5"><Label htmlFor="api-key-model">{t("Model")}</Label>
      <Input id="api-key-model" value={form.model} maxLength={200} spellCheck={false} placeholder="qwen2.5-7b-instruct" onChange={(event) => onChange({ ...form, model: event.target.value })} /></div> : null}
    <div className="space-y-1.5"><Label htmlFor="api-key-secret">{keyRequired ? t("API key") : t("New API key (optional)")}</Label>
      <Input id="api-key-secret" type="password" autoComplete="off" spellCheck={false} value={form.apiKey} placeholder={keyRequired ? t("Paste the key") : t("Leave empty to keep the current key")} onChange={(event) => onChange({ ...form, apiKey: event.target.value })} /></div>
    <div className="space-y-1.5"><Label htmlFor="api-key-priority">{t("Priority")}</Label>
      <Input id="api-key-priority" inputMode="numeric" value={form.priority} onChange={(event) => onChange({ ...form, priority: event.target.value.replace(/\D/g, "").slice(0, 5) })} /></div>
    {showPurpose ? <div className="space-y-1.5"><Label htmlFor="api-key-purpose">{t("Used for")}</Label>
      <select id="api-key-purpose" value={form.purpose} onChange={(event) => onChange({ ...form, purpose: event.target.value as PlatformApiKeyPurpose })}
        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
        {(Object.keys(PURPOSE_LABEL) as PlatformApiKeyPurpose[]).map((purpose) => <option key={purpose} value={purpose}>{t(PURPOSE_LABEL[purpose])}</option>)}
      </select></div> : null}
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={!valid || busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}{submitLabel}</Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t("Cancel")}</Button>
    </div>
  </form>;
}

function KeyRow({ item, busy, selected, onSelect, onTest, onUpdate, onRemove, t, formatDate }: {
  item: PlatformApiKey; busy: boolean; selected: boolean; onSelect: (selected: boolean) => void;
  onTest: () => void; onUpdate: (changes: ApiKeyChanges) => Promise<boolean>; onRemove: () => void;
  t: Translate; formatDate: (value: string | null) => string;
}) {
  const [editing, setEditing] = useState<Form | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (editing) {
    return <li className="py-3"><KeyForm form={editing} onChange={setEditing} keyRequired={false} busy={busy} submitLabel={t("Save")} t={t} showPurpose={item.provider === "GEMINI"} showEndpoint={hasEndpoint(item.provider)}
      onCancel={() => setEditing(null)}
      onSubmit={async () => {
        const ok = await onUpdate({ label: editing.label.trim(), priority: Number(editing.priority), ...(item.provider === "GEMINI" ? { purpose: editing.purpose } : {}), ...(hasEndpoint(item.provider) ? { baseUrl: editing.baseUrl.trim(), model: editing.model.trim() } : {}), ...(editing.apiKey.trim() ? { apiKey: editing.apiKey.trim() } : {}) });
        if (ok) setEditing(null);
      }} /></li>;
  }
  return <li className={cn("grid gap-3 py-3 lg:grid-cols-[1.5rem_3rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] lg:items-center", selected && "bg-blue-50/60 dark:bg-blue-950/20")}>
    <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={selected} disabled={busy} aria-label={t("Select {{name}}", { name: item.label })} onChange={(event) => onSelect(event.target.checked)} />
    <span className="text-xs font-semibold tabular-nums text-muted-foreground" title={t("Priority")}>#{item.priority}</span>
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
        <span className="truncate">{item.label}</span>
        {item.inUse ? <Badge className="bg-blue-600 text-white hover:bg-blue-600">{t("In use")}</Badge> : null}
        {item.purpose !== "ALL" ? <Badge variant="outline" className="border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300">{t(PURPOSE_LABEL[item.purpose])}</Badge> : null}
      </div>
      <p className="font-mono text-xs text-muted-foreground">••••{item.keyHint}</p>
      {item.baseUrl ? <p className="truncate font-mono text-xs text-muted-foreground" title={`${item.model} · ${item.baseUrl}`}>{item.model} · {item.baseUrl}</p> : null}
    </div>
    <div className="space-y-1 text-xs text-muted-foreground">
      <StatusBadge status={item.status} t={t} />
      {item.status === "COOLDOWN" && item.cooldownUntil ? <p>{t("Retried after {{time}}", { time: formatDate(item.cooldownUntil) })}</p> : null}
      <p className="tabular-nums">{t("{{ok}} ok · {{failed}} rejected", { ok: item.successCount.toLocaleString(), failed: item.failureCount.toLocaleString() })}</p>
      <p>{t("Last used: {{time}}", { time: formatDate(item.lastUsedAt) })}</p>
    </div>
    <p className={cn("line-clamp-3 break-words text-xs", item.lastError ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground")} title={item.lastError ?? undefined}>
      {item.lastError ? `${formatDate(item.lastErrorAt)} · ${item.lastError}` : t("No errors")}
    </p>
    <div className="flex flex-wrap gap-1.5 lg:justify-end">
      <Button size="sm" variant="outline" disabled={busy} onClick={onTest} title={t("Call the provider with this key")}><RefreshCw className="mr-1.5 h-3.5 w-3.5" />{t("Test")}</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void onUpdate({ isEnabled: !item.isEnabled })}><Power className="mr-1.5 h-3.5 w-3.5" />{item.isEnabled ? t("Disable") : t("Enable")}</Button>
      <Button size="sm" variant="ghost" disabled={busy} aria-label={t("Edit")} onClick={() => setEditing({ label: item.label, apiKey: "", priority: String(item.priority), purpose: item.purpose, baseUrl: item.baseUrl ?? "", model: item.model ?? "" })}><Pencil className="h-3.5 w-3.5" /></Button>
      {confirmDelete
        ? <Button size="sm" variant="destructive" disabled={busy} onClick={onRemove} onBlur={() => setConfirmDelete(false)}>{t("Confirm delete")}</Button>
        : <Button size="sm" variant="ghost" disabled={busy} aria-label={t("Delete")} onClick={() => setConfirmDelete(true)}><Trash2 className="h-3.5 w-3.5 text-rose-600" /></Button>}
    </div>
  </li>;
}

/** File.text() where available; FileReader otherwise (older browsers and jsdom). */
function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

interface ImportDraft { fileName: string; keys: ParsedApiKey[]; invalidEntries: number[]; priority: string; purpose: PlatformApiKeyPurpose }

/** Preview of a parsed JSON key file: how many keys were read, and the purpose and priority they will get. */
function ImportPanel({ draft, onChange, busy, showPurpose, onSubmit, onCancel, t }: {
  draft: ImportDraft; onChange: (draft: ImportDraft) => void; busy: boolean; showPurpose: boolean;
  onSubmit: () => void; onCancel: () => void; t: Translate;
}) {
  const valid = draft.keys.length > 0 && /^\d+$/.test(draft.priority);
  return <form aria-label={t("Import keys from JSON")} className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/20" onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(); }}>
    <p className="text-sm font-semibold text-slate-900 dark:text-white">{t("{{count}} keys read from {{file}}", { count: draft.keys.length, file: draft.fileName })}</p>
    {draft.invalidEntries.length ? <p className="text-xs text-amber-700 dark:text-amber-300">{t("Skipped entries without a valid apiKey: {{rows}}", { rows: draft.invalidEntries.slice(0, 20).join(", ") + (draft.invalidEntries.length > 20 ? "…" : "") })}</p> : null}
    <ul className="max-h-32 overflow-y-auto rounded-lg border bg-white/70 px-3 py-2 text-xs text-muted-foreground dark:bg-slate-950/40">
      {draft.keys.map((key, index) => <li key={index} className="truncate">{key.label} <span className="font-mono">••••{key.apiKey.slice(-4)}</span></li>)}
    </ul>
    <div className={cn("grid gap-3 sm:items-end", showPurpose ? "sm:grid-cols-[7rem_11rem_auto]" : "sm:grid-cols-[7rem_auto]")}>
      <div className="space-y-1.5"><Label htmlFor="api-key-import-priority">{t("Priority")}</Label>
        <Input id="api-key-import-priority" inputMode="numeric" value={draft.priority} onChange={(event) => onChange({ ...draft, priority: event.target.value.replace(/\D/g, "").slice(0, 5) })} /></div>
      {showPurpose ? <div className="space-y-1.5"><Label htmlFor="api-key-import-purpose">{t("Used for")}</Label>
        <select id="api-key-import-purpose" value={draft.purpose} onChange={(event) => onChange({ ...draft, purpose: event.target.value as PlatformApiKeyPurpose })}
          className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
          {(Object.keys(PURPOSE_LABEL) as PlatformApiKeyPurpose[]).map((purpose) => <option key={purpose} value={purpose}>{t(PURPOSE_LABEL[purpose])}</option>)}
        </select></div> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}{t("Import {{count}} keys", { count: draft.keys.length })}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t("Cancel")}</Button>
      </div>
    </div>
    <p className="text-xs text-muted-foreground">{t("Keys are not tested on import. Use Refresh status afterwards to test them.")}</p>
  </form>;
}

const PROVIDER_COPY: Record<PlatformApiKeyProvider, { name: string; usage: string; icon: typeof Sparkles }> = {
  GEMINI: { name: "Gemini (Google AI Studio)", usage: "Embeddings, paper analysis, reports, research gaps and chat for users without a personal AI connection.", icon: Sparkles },
  OPENALEX: { name: "OpenAlex", usage: "Paper sync, million-scale ingest campaigns, taxonomy sync and trend lookups.", icon: BookOpen },
  OPENAI_COMPATIBLE: { name: "OpenAI-compatible endpoint (extraction only)", usage: "Paper extraction (AI Knowledge) only: a model on your machine (LM Studio, Ollama, vLLM) or a service such as OpenRouter. Embeddings stay on Gemini. When no endpoint is ready, extraction falls back to Gemini.", icon: Cpu },
};

function ProviderSection({ entry, t, formatDate }: { entry: PlatformApiKeySettings["providers"][number]; t: Translate; formatDate: (value: string | null) => string }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const create = useMutation({ mutationFn: (draft: Parameters<typeof apiKeysApi.create>[0]) => apiKeysApi.create(draft) });
  const update = useMutation({ mutationFn: ({ id, changes }: { id: string; changes: ApiKeyChanges }) => apiKeysApi.update(id, changes) });
  const test = useMutation({ mutationFn: (id: string) => apiKeysApi.test(id) });
  const remove = useMutation({ mutationFn: (id: string) => apiKeysApi.remove(id) });
  const removeMany = useMutation({ mutationFn: (ids: string[]) => apiKeysApi.removeMany(ids) });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  // Only ids still in the list count; a key deleted or moved elsewhere drops out of the selection.
  const selected = entry.keys.filter((key) => selectedIds.has(key.id));
  const selectKeys = (ids: string[], on: boolean) => {
    setConfirmBulkDelete(false);
    setSelectedIds((current) => { const next = new Set(current); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; });
  };
  const selectOnly = (keys: PlatformApiKey[]) => { setConfirmBulkDelete(false); setSelectedIds(new Set(keys.map((key) => key.id))); };
  const refreshAll = useMutation({ mutationFn: () => apiKeysApi.refresh(entry.provider) });
  const importKeys = useMutation({ mutationFn: (input: Parameters<typeof apiKeysApi.importMany>[0]) => apiKeysApi.importMany(input) });
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = create.isPending || update.isPending || test.isPending || remove.isPending || refreshAll.isPending || importKeys.isPending || removeMany.isPending;

  const readFile = async (file: File) => {
    setNotice(null);
    setForm(null);
    let raw: string;
    try {
      raw = await readFileText(file);
    } catch {
      setNotice({ ok: false, text: t("Could not read {{file}}.", { file: file.name }) });
      return;
    }
    try {
      const parsed = parseApiKeyJson(raw);
      if (!parsed.keys.length) { setNotice({ ok: false, text: t("No valid keys found in {{file}}.", { file: file.name }) }); return; }
      setImportDraft({ fileName: file.name, ...parsed, priority: String(nextPriority), purpose: "ALL" });
    } catch (error) {
      setNotice({ ok: false, text: (error as Error).message === "NOT_JSON" ? t("{{file}} is not valid JSON.", { file: file.name }) : t("The JSON file must be a list of keys, e.g. [{\"keyName\": \"…\", \"apiKey\": \"…\"}].") });
    }
  };
  const copy = PROVIDER_COPY[entry.provider];
  const Icon = copy.icon;
  const nextPriority = (entry.keys.at(-1)?.priority ?? 0) + 10;
  const usable = entry.keys.some((key) => key.status === "ACTIVE");

  const run = async <T,>(work: () => Promise<T>, done: (result: T) => { ok: boolean; text: string }) => {
    setNotice(null);
    try { const result = await work(); setNotice(done(result)); await refresh(); return true; } catch (error) { setNotice({ ok: false, text: errorMessage(error, t) }); return false; }
  };

  return <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900" aria-labelledby={`api-keys-${entry.provider}`}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id={`api-keys-${entry.provider}`} className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Icon className="h-4 w-4 text-blue-600" />{t(copy.name)}</h2>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{t(copy.usage)}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <Badge variant="outline">{t("{{count}} keys in the pool", { count: entry.keys.length })}</Badge>
          {hasEndpoint(entry.provider)
            ? <Badge variant="outline" className={usable ? "" : STATUS_STYLE.COOLDOWN}>{usable ? t("Extraction runs on the endpoint in use") : t("Extraction uses Gemini now")}</Badge>
            : <>
              <Badge variant="outline" className={entry.hasEnvKey ? "" : "text-muted-foreground"}>{entry.hasEnvKey ? t("Env key set (last fallback)") : t("No env key")}</Badge>
              {entry.usingEnvKey ? <Badge variant="outline" className={STATUS_STYLE.COOLDOWN}>{t("Calls use the env key now")}</Badge> : null}
              {!usable && !entry.hasEnvKey ? <Badge variant="outline" className={STATUS_STYLE.INVALID}>{t("No usable key")}</Badge> : null}
            </>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy || entry.keys.length === 0} title={t("Test every enabled key again and update its status")}
          onClick={() => void run(() => refreshAll.mutateAsync(), (result) => result.tested === 0
            ? { ok: true, text: t("No enabled keys to refresh.") }
            : { ok: result.failed === 0, text: t("Refreshed {{tested}} keys: {{ok}} ready, {{failed}} rejected.", { tested: result.tested, ok: result.ok, failed: result.failed }) })}>
          <RefreshCw className={cn("mr-2 h-4 w-4", refreshAll.isPending && "animate-spin")} />{t("Refresh status")}
        </Button>
        <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label={t("Choose a JSON key file")}
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void readFile(file); }} />
        {hasEndpoint(entry.provider) ? null : <Button size="sm" variant="outline" disabled={busy || Boolean(importDraft)} title={t("Add many keys from a JSON file")} onClick={() => fileInput.current?.click()}><Upload className="mr-2 h-4 w-4" />{t("Import JSON")}</Button>}
        <Button size="sm" disabled={busy || Boolean(form)} onClick={() => { setForm(emptyForm(nextPriority)); setImportDraft(null); setNotice(null); }}><Plus className="mr-2 h-4 w-4" />{hasEndpoint(entry.provider) ? t("Add endpoint") : t("Add key")}</Button>
      </div>
    </header>

    {importDraft ? <ImportPanel draft={importDraft} onChange={setImportDraft} busy={busy} showPurpose={entry.provider === "GEMINI"} t={t}
      onCancel={() => setImportDraft(null)}
      onSubmit={async () => {
        const ok = await run(() => importKeys.mutateAsync({ provider: entry.provider, priority: Number(importDraft.priority), keys: importDraft.keys, ...(entry.provider === "GEMINI" ? { purpose: importDraft.purpose } : {}) }),
          (result) => ({
            ok: result.created > 0,
            text: result.skipped.length
              ? t("Imported {{created}} keys, skipped {{skipped}} (already in the pool, repeated in the file or pool full). Use Refresh status to test them.", { created: result.created, skipped: result.skipped.length })
              : t("Imported {{created}} keys. Use Refresh status to test them.", { created: result.created }),
          }));
        if (ok) setImportDraft(null);
      }} /> : null}

    {form ? <KeyForm form={form} onChange={setForm} keyRequired busy={busy} submitLabel={t("Save and test")} t={t} showPurpose={entry.provider === "GEMINI"} showEndpoint={hasEndpoint(entry.provider)}
      onCancel={() => setForm(null)}
      onSubmit={async () => {
        const ok = await run(() => create.mutateAsync({ provider: entry.provider, label: form.label.trim(), apiKey: form.apiKey.trim(), priority: Number(form.priority), ...(entry.provider === "GEMINI" ? { purpose: form.purpose } : {}), ...(hasEndpoint(entry.provider) ? { baseUrl: form.baseUrl.trim(), model: form.model.trim() } : {}) }),
          (result) => ({ ok: result.ok, text: result.ok ? t("Key saved. The provider accepted it.") : t("Key saved, but the test failed: {{message}}", { message: result.message }) }));
        if (ok) setForm(null);
      }} /> : null}

    {notice ? <p role="status" className={cn("rounded-lg border px-3 py-2 text-xs", notice.ok ? STATUS_STYLE.ACTIVE : STATUS_STYLE.INVALID)}>{notice.text}</p> : null}

    {entry.keys.length === 0
      ? <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">{hasEndpoint(entry.provider) ? t("No endpoint yet. Extraction uses Gemini; add an endpoint to move it to your own model.") : entry.hasEnvKey ? t("No pool keys yet. Calls use the env key; add keys here to fail over automatically.") : t("No keys yet. Add a key to enable this provider.")}</p>
      : <>
      <div role="toolbar" aria-label={t("Select keys")} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" className="h-4 w-4 accent-blue-600" disabled={busy}
            checked={selected.length > 0 && selected.length === entry.keys.length}
            ref={(element) => { if (element) element.indeterminate = selected.length > 0 && selected.length < entry.keys.length; }}
            onChange={(event) => selectOnly(event.target.checked ? entry.keys : [])} />
          {t("Select all")}
        </label>
        <span className="text-muted-foreground">{t("Quick select:")}</span>
        {([["INVALID", "Rejected"], ["COOLDOWN", "Cooling down"], ["DISABLED", "Disabled"]] as const).map(([status, label]) => {
          const matching = entry.keys.filter((key) => key.status === status);
          return <Button key={status} type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy || matching.length === 0} onClick={() => selectOnly(matching)}>{t(label)} ({matching.length})</Button>;
        })}
        {selected.length ? <div className="ml-auto flex items-center gap-2">
          <span className="font-semibold tabular-nums">{t("{{count}} selected", { count: selected.length })}</span>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy} onClick={() => selectOnly([])}>{t("Clear")}</Button>
          {confirmBulkDelete
            ? <Button type="button" size="sm" variant="destructive" className="h-7 px-2 text-xs" disabled={busy}
              onClick={async () => {
                const ids = selected.map((key) => key.id);
                const ok = await run(() => removeMany.mutateAsync(ids), (result) => ({ ok: true, text: t("Deleted {{count}} keys.", { count: result.deleted }) }));
                setConfirmBulkDelete(false);
                if (ok) selectKeys(ids, false);
              }}>{removeMany.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}{t("Confirm: delete {{count}} keys permanently", { count: selected.length })}</Button>
            : <Button type="button" size="sm" variant="outline" className="h-7 border-rose-300 px-2 text-xs text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300" disabled={busy} onClick={() => setConfirmBulkDelete(true)}><Trash2 className="mr-1.5 h-3.5 w-3.5" />{t("Delete selected")}</Button>}
        </div> : null}
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {entry.keys.map((item) => <KeyRow key={item.id} item={item} busy={busy} t={t} formatDate={formatDate}
          selected={selectedIds.has(item.id)} onSelect={(on) => selectKeys([item.id], on)}
          onTest={() => void run(() => test.mutateAsync(item.id), (result) => ({ ok: result.ok, text: result.ok ? t("“{{name}}” works and is in rotation.", { name: item.label }) : t("“{{name}}” failed: {{message}}", { name: item.label, message: result.message }) }))}
          onUpdate={(changes) => run(() => update.mutateAsync({ id: item.id, changes }), () => ({ ok: true, text: t("Saved. Every worker uses the change within 30 seconds.") }))}
          onRemove={() => void run(() => remove.mutateAsync(item.id), () => ({ ok: true, text: t("Key deleted.") }))} />)}
      </ul>
      </>}
  </section>;
}

/**
 * Admin → API Keys: the Gemini and OpenAlex key pools. Calls use the ready key with the lowest priority number and
 * move to the next one when the provider rejects a key, so a revoked key, a billing problem or a used-up daily quota
 * does not stop the platform.
 */
export function ApiKeyPool() {
  const { t, language } = useI18n();
  const query = useQuery({ queryKey, queryFn: apiKeysApi.list, refetchInterval: 30_000 });
  const formatDate = (value: string | null) => value ? new Date(value).toLocaleString(language) : t("never");
  return <div className="space-y-6">
    <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-xs text-slate-700 dark:border-blue-900 dark:bg-blue-950/20 dark:text-slate-300">
      <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><KeyRound className="h-4 w-4 text-blue-600" />{t("How key rotation works")}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>{t("Calls use the ready key with the lowest priority number. The env key (.env) is the last fallback.")}</li>
        <li>{t("When the provider rejects a key (invalid, billing, daily quota), the call is repeated with the next key at once and the rejected key rests: 1 hour for Gemini, until the next UTC day for an OpenAlex daily budget.")}</li>
        <li>{t("A rejected key stays out until you test it again or replace it. Keys are stored encrypted and never shown again.")}</li>
        <li>{t("Shared keys (All calls) are split automatically: extraction uses every other key and embeddings the rest, so both run at once on different keys and borrow the other half only when theirs are resting. Used for reserves a key for one kind.")}</li>
        <li>{t("Paper passage embeddings try the Knowledge embeddings keys first, then borrow shared keys other than the one corpus embeddings are using, so a dead dedicated key never stops extraction.")}</li>
        <li>{t("Use extra keys as backups for outages, not to multiply free quota: spreading one workload over many free projects can break the provider's terms.")}</li>
      </ul>
    </section>
    {query.isLoading ? <div className="space-y-4"><Skeleton className="h-48 rounded-2xl" /><Skeleton className="h-48 rounded-2xl" /></div> : null}
    {query.isError ? <AdminErrorPanel message={errorMessage(query.error, t)} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : null}
    {query.data?.providers.map((entry) => <ProviderSection key={entry.provider} entry={entry} t={t} formatDate={formatDate} />)}
  </div>;
}
