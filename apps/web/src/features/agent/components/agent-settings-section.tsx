import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, CheckCircle2, ListChecks, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import type { AgentMemoryKind } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";
import { useAgentMascotStore } from "../hooks/use-agent-mascot";
import { AgentPersonaPicker } from "./agent-persona-picker";
import { LumiOwlMascot } from "./lumi-owl-mascot";

const card = "space-y-4 rounded-2xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-4 shadow-sm sm:p-6 dark:border-white/10";
const KIND_LABEL: Record<AgentMemoryKind, string> = { fact: "Fact", preference: "Preference", habit: "Habit", goal: "Goal" };

/** Settings → Assistant: how LumiGap Agent personalizes answers for the signed-in user. */
export function AgentSettingsSection() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const mascotAnimated = useAgentMascotStore((state) => state.animated);
  const setMascotAnimated = useAgentMascotStore((state) => state.setAnimated);
  const settings = useQuery({ queryKey: agentKeys.settings, queryFn: agentApi.settings });
  const memories = useQuery({ queryKey: agentKeys.memories, queryFn: agentApi.memories });
  const [instructions, setInstructions] = useState("");
  const [rule, setRule] = useState("");
  const [memory, setMemory] = useState("");
  const [memoryKind, setMemoryKind] = useState<AgentMemoryKind>("fact");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState<"memories" | "history" | null>(null);

  useEffect(() => { setInstructions(settings.data?.customInstructions ?? ""); }, [settings.data?.customInstructions]);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: agentKeys.settings }),
    queryClient.invalidateQueries({ queryKey: agentKeys.memories }),
  ]);
  const action = useMutation({
    mutationFn: async ({ work }: { work: () => Promise<unknown>; done: string }) => work(),
    onSuccess: async (_data, { done }) => { setError(""); setNotice(done); await refresh(); },
    onError: (err) => { setNotice(""); setError(agentErrorMessage(err)); },
  });
  const run = (work: () => Promise<unknown>, done: string) => action.mutate({ work, done });
  const busy = action.isPending;
  const data = settings.data;
  const topTopics = Object.entries(data?.habits.topics ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topTools = Object.entries(data?.habits.tools ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <div className="space-y-5">
      <section className={card}>
        <header>
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <LumiOwlMascot size="xs" staticOnly className="h-5 w-5" />
            LumiGap Agent
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">The assistant in the corner of every page. It searches LumiGap data for you, proposes changes that run only after you confirm, and learns your preferences to personalize answers.</p>
        </header>
        <div className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <p>Your conversations, rules and memories are private to your account. The agent only uses AI providers managed by LumiGap administrators (never a personal AI connection), only reads data you can already access, and removes passwords, API keys and ID numbers before saving memory.</p>
        </div>
        {(error || settings.isError) && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error || agentErrorMessage(settings.error)}</p>}
        {notice && <p role="status" className="flex gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><CheckCircle2 className="h-4 w-4 shrink-0" />{notice}</p>}

        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium">Agent persona</p>
            <p className="mt-1 text-xs text-muted-foreground">Choose how the agent talks with you. Privacy rules and confirmation stay the same for every persona.</p>
          </div>
          <AgentPersonaPicker variant="cards" onSaved={() => { setError(""); setNotice("Persona saved."); }} />
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2">
              <LumiOwlMascot mood="idle" size="md" interactive />
            </div>
            <div>
              <Label htmlFor="agent-mascot-animated" className="text-sm font-medium">{t("Animated 3D Owl mascot")}</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("Show Professor Owl waving, reading and thinking animations during chat. Turn off for a calm, static look.")}
              </p>
            </div>
          </div>
          <Switch
            id="agent-mascot-animated"
            checked={mascotAnimated}
            onCheckedChange={setMascotAnimated}
          />
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
          <div>
            <Label htmlFor="agent-memory-enabled" className="text-sm font-medium">Memory</Label>
            <p className="mt-1 text-xs text-muted-foreground">Remember your research interests, goals and preferences from conversations. Turning it off stops learning and recall; saved memories stay until you delete them.</p>
          </div>
          <Switch id="agent-memory-enabled" checked={data?.memoryEnabled ?? true} disabled={busy || !data}
            onCheckedChange={(checked) => run(() => agentApi.updateSettings({ memoryEnabled: checked }), checked ? "Memory is on." : "Memory is off.")} />
        </div>

        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); run(() => agentApi.updateSettings({ customInstructions: instructions.trim() || null }), "Instructions saved."); }}>
          <Label htmlFor="agent-instructions">Custom instructions</Label>
          <textarea id="agent-instructions" value={instructions} maxLength={2000} rows={4} disabled={busy}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="e.g. I am a master's student in computer vision. Answer in Vietnamese, keep it short, and prefer papers from the last 5 years."
            className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{instructions.length}/2000</span>
            <Button type="submit" size="sm" disabled={busy || instructions === (data?.customInstructions ?? "")}>Save instructions</Button>
          </div>
        </form>
      </section>

      <section className={card}>
        <header>
          <h2 className="flex items-center gap-2 text-sm font-bold"><ListChecks className="h-4 w-4 text-blue-600" />Rules</h2>
          <p className="mt-1 text-xs text-muted-foreground">Short rules the agent always follows, such as answer language, length or citation style.</p>
        </header>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (rule.trim().length >= 3) run(async () => { await agentApi.createRule(rule.trim()); setRule(""); }, "Rule added."); }}>
          <Input value={rule} maxLength={500} disabled={busy} onChange={(event) => setRule(event.target.value)} placeholder="e.g. Always list at most 5 papers with their year" aria-label="New rule" />
          <Button type="submit" disabled={busy || rule.trim().length < 3}><Plus className="mr-1 h-4 w-4" />Add</Button>
        </form>
        {data?.rules.length === 0 && <p className="text-sm text-muted-foreground">No rules yet.</p>}
        <ul className="space-y-2">
          {data?.rules.map((item) => (
            <li key={item.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
              <Switch checked={item.isEnabled} disabled={busy} aria-label="Enable rule" onCheckedChange={(checked) => run(() => agentApi.updateRule(item.id, { isEnabled: checked }), checked ? "Rule enabled." : "Rule disabled.")} />
              <span className="min-w-0 flex-1 break-words text-sm" data-no-i18n>{item.content}</span>
              <Button size="icon" variant="ghost" className="h-8 w-8" disabled={busy} aria-label="Delete rule" onClick={() => run(() => agentApi.deleteRule(item.id), "Rule deleted.")}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold"><Brain className="h-4 w-4 text-blue-600" />Memory <Badge variant="secondary">{data?.memoryCount ?? 0}</Badge></h2>
            <p className="mt-1 text-xs text-muted-foreground">What the agent has learned about you. Only memories relevant to your message are used in each answer.</p>
          </div>
          {!!memories.data?.length && (confirmClear === "memories"
            ? <div className="flex gap-2"><Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirmClear(null); run(() => agentApi.clearMemories(), "All memories deleted."); }}>Delete all</Button><Button size="sm" variant="ghost" onClick={() => setConfirmClear(null)}>Cancel</Button></div>
            : <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClear("memories")}>Clear memory</Button>)}
        </header>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (memory.trim().length >= 3) run(async () => { await agentApi.createMemory({ kind: memoryKind, content: memory.trim() }); setMemory(""); }, "Memory saved."); }}>
          <select value={memoryKind} onChange={(event) => setMemoryKind(event.target.value as AgentMemoryKind)} className="h-10 rounded-md border bg-background px-3 text-sm" aria-label="Memory type">
            {(Object.keys(KIND_LABEL) as AgentMemoryKind[]).map((kind) => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}
          </select>
          <Input value={memory} maxLength={500} disabled={busy} onChange={(event) => setMemory(event.target.value)} placeholder="e.g. My thesis is about medical image segmentation" aria-label="New memory" />
          <Button type="submit" disabled={busy || memory.trim().length < 3}><Plus className="mr-1 h-4 w-4" />Remember</Button>
        </form>
        {memories.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {memories.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing remembered yet. Chat with the agent or add a memory above.</p>}
        <ul className="space-y-2">
          {memories.data?.map((item) => (
            <li key={item.id} className="flex items-start gap-3 rounded-lg border px-3 py-2">
              <Badge variant="outline" className="mt-0.5 shrink-0">{KIND_LABEL[item.kind]}</Badge>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm" data-no-i18n>{item.content}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{item.source === "explicit" ? "Added by you" : "Learned from chat"} · {new Date(item.createdAt).toLocaleDateString()}</p>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" disabled={busy} aria-label="Delete memory" onClick={() => run(() => agentApi.deleteMemory(item.id), "Memory deleted.")}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <header>
          <h2 className="text-sm font-bold">Habits and history</h2>
          <p className="mt-1 text-xs text-muted-foreground">Topics and features you use most help the agent anticipate what you need.</p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Frequent topics</p>
            <div className="flex flex-wrap gap-1.5">{topTopics.length ? topTopics.map(([topic, count]) => <Badge key={topic} variant="secondary" data-no-i18n>{topic} · {count}</Badge>) : <span className="text-sm text-muted-foreground">None yet</span>}</div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Frequent features</p>
            <div className="flex flex-wrap gap-1.5">{topTools.length ? topTools.map(([tool, count]) => <Badge key={tool} variant="secondary" data-no-i18n>{tool.replace(/_/g, " ")} · {count}</Badge>) : <span className="text-sm text-muted-foreground">None yet</span>}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => agentApi.resetHabits(), "Habits reset.")}>Reset habits</Button>
          {confirmClear === "history"
            ? <><Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirmClear(null); run(async () => { await agentApi.clearConversations(); await queryClient.invalidateQueries({ queryKey: ["agent"] }); }, "Conversation history deleted."); }}>Delete all conversations</Button><Button size="sm" variant="ghost" onClick={() => setConfirmClear(null)}>Cancel</Button></>
            : <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClear("history")}>Delete conversation history</Button>}
          {busy && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" />}
        </div>
      </section>
    </div>
  );
}
