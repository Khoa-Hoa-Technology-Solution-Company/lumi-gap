import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { AiConnectionProvider } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { agentAiApi, type AgentAiDraft } from "../api/agent-ai.api";

type Model = { id: string; name: string };
const defaults: Record<AiConnectionProvider, string> = { gemini: "https://generativelanguage.googleapis.com", "openai-compatible": "https://api.openai.com/v1" };
const fresh = (): AgentAiDraft => ({ name: "", provider: "gemini", baseUrl: defaults.gemini, apiKey: "", model: "" });
const queryKey = ["admin", "agent-connections"];
function message(error: unknown) {
  return (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? "Could not complete this request. Please try again.";
}

/**
 * The API key, endpoint and model used only by LumiGap Agent, separate from the platform AI connection so the
 * assistant has its own quota. Without one the agent uses the platform AI connection (or the server defaults).
 */
export function AgentAiSettings() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AgentAiDraft | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const query = useQuery({ queryKey, queryFn: agentAiApi.get });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const discover = useMutation({ mutationFn: agentAiApi.models });
  const save = useMutation({ mutationFn: agentAiApi.save });
  const activate = useMutation({ mutationFn: agentAiApi.activate });
  const remove = useMutation({ mutationFn: agentAiApi.remove });
  const busy = discover.isPending || save.isPending || activate.isPending || remove.isPending;
  const settings = query.data;

  const update = (field: keyof AgentAiDraft, value: string) => {
    if (!draft) return;
    const next = { ...draft, [field]: value };
    if (field === "provider") next.baseUrl = defaults[value as AiConnectionProvider];
    if (["provider", "baseUrl", "apiKey"].includes(field)) { setModels([]); next.model = ""; }
    setDraft(next); setError(""); setNotice("");
  };
  const run = async <T,>(work: () => Promise<T>, done: string | ((result: T) => string)) => {
    setError("");
    try { const result = await work(); setNotice(typeof done === "function" ? done(result) : done); await refresh(); } catch (err) { setError(message(err)); }
  };
  async function fetchModels() {
    if (!draft) return;
    setError(""); setNotice("");
    try {
      const result = await discover.mutateAsync(draft);
      setModels(result);
      setDraft({ ...draft, model: result.some((model) => model.id === draft.model) ? draft.model : "" });
      setNotice(`Found ${result.length} models. Choose the agent's model.`);
    } catch (err) { setModels([]); setError(message(err)); }
  }

  const canSave = draft && draft.name.trim() && models.some((model) => model.id === draft.model);
  return <section className="space-y-4 rounded-2xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-4 shadow-sm sm:p-6 dark:border-white/10">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-blue-600" />LumiGap Agent AI connection</h2>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">A separate API key, endpoint and model for the in-app assistant, so its chat traffic has its own quota. Users' personal AI connections are never used by the agent. Without an active connection the agent uses the platform AI connection above. Changes apply within 30 seconds.</p>
      </div>
      <Button size="sm" disabled={busy} onClick={() => { setDraft(fresh()); setModels([]); setError(""); setNotice(""); }}><Plus className="mr-2 h-4 w-4" />Add connection</Button>
    </header>

    {(error || query.isError) && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error || message(query.error)}</p>}
    {notice && <p role="status" className="flex gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><CheckCircle2 className="h-4 w-4 shrink-0" />{notice}</p>}

    <div className="rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Platform AI (default)</h3>
          <p className="mt-1 text-xs text-muted-foreground">The agent shares the platform AI connection and its fast model.</p>
        </div>
        {!settings?.activeConnectionId ? <Badge>Active</Badge> : <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => activate.mutateAsync(null), "The agent now uses the platform AI.")}>Use platform AI</Button>}
      </div>
    </div>

    {query.isLoading ? <p role="status" className="text-sm text-muted-foreground">Loading connections…</p> : settings?.connections.map((connection) => <article key={connection.id} className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{connection.name}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{connection.provider === "gemini" ? "Gemini" : "OpenAI-compatible"} · {connection.hasApiKey ? "API key saved" : "No API key"}</p>
          <p className="mt-2 break-all text-xs">model: <span className="font-mono">{connection.model}</span></p>
          <p className="mt-1 break-all text-xs text-muted-foreground">{connection.baseUrl}</p>
        </div>
        {connection.isActive && <Badge>Active</Badge>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!connection.isActive && <Button size="sm" disabled={busy} onClick={() => void run(() => activate.mutateAsync(connection.id), `The agent now uses "${connection.name}".`)}>Use for the agent</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { setDraft({ connectionId: connection.id, name: connection.name, provider: connection.provider, baseUrl: connection.baseUrl, apiKey: "", model: connection.model }); setModels([]); setError(""); setNotice(""); }}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeleteId(connection.id)}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete</Button>
      </div>
      {deleteId === connection.id && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm"><span>Delete this connection? If it is active, the agent falls back to the platform AI.</span><Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(async () => { await remove.mutateAsync(connection.id); setDeleteId(null); if (draft?.connectionId === connection.id) setDraft(null); }, "Connection deleted.")}>Confirm delete</Button><Button size="sm" variant="ghost" onClick={() => setDeleteId(null)}>Cancel</Button></div>}
    </article>)}

    {draft && <form onSubmit={(event) => { event.preventDefault(); void run(async () => { const saved = await save.mutateAsync(draft); setDraft(null); setModels([]); return saved; },
      (saved) => saved.isActive ? `Connection saved. The agent now uses "${saved.name}".` : "Connection saved. Select Use for the agent to switch to it."); }} className="space-y-4 rounded-xl border bg-muted/20 p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4" />{draft.connectionId ? "Edit agent AI connection" : "Add agent AI connection"}</h3>
      <div className="space-y-2"><Label htmlFor="agent-ai-name">Connection name</Label><Input id="agent-ai-name" value={draft.name} maxLength={100} required disabled={busy} onChange={(event) => update("name", event.target.value)} placeholder="e.g. Agent Gemini key" /></div>
      <div className="space-y-2"><Label htmlFor="agent-ai-provider">API protocol</Label><select id="agent-ai-provider" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={draft.provider} disabled={busy} onChange={(event) => update("provider", event.target.value)}><option value="gemini">Gemini</option><option value="openai-compatible">OpenAI-compatible (OpenAI, OpenRouter, gateways)</option></select></div>
      <div className="space-y-2"><Label htmlFor="agent-ai-base-url">Base URL</Label><Input id="agent-ai-base-url" type="url" value={draft.baseUrl} required disabled={busy} onChange={(event) => update("baseUrl", event.target.value)} /><p className="text-xs text-muted-foreground">OpenAI-compatible endpoints usually include /v1. The model must support tool (function) calling.</p></div>
      <div className="space-y-2"><Label htmlFor="agent-ai-api-key">API key</Label><Input id="agent-ai-api-key" type="password" autoComplete="new-password" value={draft.apiKey} disabled={busy} onChange={(event) => update("apiKey", event.target.value)} placeholder={draft.connectionId ? "Leave blank to keep the saved key at the same endpoint" : "Enter the API key"} /><p className="text-xs text-muted-foreground">Encrypted and never shown again. A new endpoint requires entering its key again.</p></div>
      <Button type="button" variant="outline" onClick={() => void fetchModels()} disabled={busy || !draft.baseUrl.trim()}>{discover.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Fetch models</Button>
      <div className="space-y-2"><Label htmlFor="agent-ai-model">Model</Label>
        <select id="agent-ai-model" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={models.length ? draft.model : ""} disabled={!models.length || busy} required onChange={(event) => update("model", event.target.value)}>
          <option value="">{models.length ? "Choose a model" : "Fetch models first"}</option>
          {models.map((model) => <option key={model.id} value={model.id}>{model.name === model.id ? model.id : `${model.name} (${model.id})`}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">A quick model with good tool calling works best for chat.</p>
      </div>
      <div className="flex gap-2"><Button type="submit" disabled={busy || !canSave}>{save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save connection</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { setDraft(null); setModels([]); setError(""); }}>Cancel</Button></div>
    </form>}
  </section>;
}
