import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Loader2, MessageSquarePlus, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { agentApi, agentKeys } from "../api/agent.api";
import { AGENT_OPEN_EVENT, readAgentStorage, useAgentChat, writeAgentStorage } from "../hooks/use-agent-chat";
import { AGENT_SUGGESTIONS } from "./agent-message";
import { AgentComposer, AgentThread, AgentWelcome, type AgentComposerHandle } from "./agent-conversation";
import { AgentPersonaPicker } from "./agent-persona-picker";

const OPEN_KEY = "lumigap.agent.open";
const CONVERSATION_KEY = "lumigap.agent.conversation";
/** The home page has its own agent chat box, so the floating button is not shown there. */
const HOME_PATHS = new Set(["/", "/home"]);

/** Floating LumiGap Agent: available on every page for signed-in users. */
export function AgentLauncher() {
  const { t } = useI18n();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(() => readAgentStorage(OPEN_KEY) === "1");
  const [showHistory, setShowHistory] = useState(false);
  const chat = useAgentChat(CONVERSATION_KEY, open);
  const { setConversationId } = chat;
  const composerRef = useRef<AgentComposerHandle>(null);

  useEffect(() => writeAgentStorage(OPEN_KEY, open ? "1" : null), [open]);
  // The home chat box hands a conversation over to the panel.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId: string | null }>).detail;
      if (detail?.conversationId) setConversationId(detail.conversationId);
      setShowHistory(false);
      setOpen(true);
    };
    window.addEventListener(AGENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(AGENT_OPEN_EVENT, onOpen);
  }, [setConversationId]);

  const conversations = useQuery({ queryKey: agentKeys.conversations, queryFn: agentApi.conversations, enabled: open && showHistory });

  useEffect(() => { if (open && !showHistory) composerRef.current?.focus(); }, [open, showHistory]);

  function newChat() { chat.reset(); setShowHistory(false); }
  const closeOnMobile = () => { if (window.matchMedia("(max-width: 639px)").matches) setOpen(false); };

  if (!open) {
    if (HOME_PATHS.has(location.pathname)) return null;
    return (
      <button type="button" onClick={() => setOpen(true)} aria-label={t("Open LumiGap Agent")} title={t("Open LumiGap Agent")}
        className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-500 text-white shadow-lg shadow-blue-600/30 transition hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400/50">
        <Sparkles className="h-6 w-6" />
      </button>
    );
  }

  return (
    <section role="dialog" aria-label="LumiGap Agent"
      className="fixed inset-0 z-50 flex flex-col bg-background sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,calc(100vh-2.5rem))] sm:w-[440px] sm:overflow-hidden sm:rounded-3xl sm:border sm:shadow-2xl sm:shadow-indigo-950/20">
      <header className="relative flex items-center gap-2 overflow-hidden bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 px-3 py-3 text-white">
        <span className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
        <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur"><Sparkles className="h-4 w-4" /></span>
        <div className="relative min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">LumiGap Agent<span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_0_3px_rgb(110_231_183/0.25)]" aria-hidden="true" /></h2>
          <p className="truncate text-[11px] text-white/80" data-no-i18n>{showHistory ? t("Conversation history") : chat.title ?? t("Your research assistant")}</p>
        </div>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("Conversation history")} title={t("Conversation history")} onClick={() => setShowHistory((value) => !value)}><History className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("New conversation")} title={t("New conversation")} onClick={newChat}><MessageSquarePlus className="h-4 w-4" /></Button>
        <Button asChild size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white"><Link to="/settings/assistant" onClick={closeOnMobile} aria-label={t("Assistant settings")} title={t("Assistant settings")}><Settings2 className="h-4 w-4" /></Link></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("Close")} onClick={() => setOpen(false)}><X className="h-4 w-4" /></Button>
      </header>

      {!showHistory && (
        <div className="flex justify-center border-b bg-muted/20 px-3 py-2">
          <AgentPersonaPicker />
        </div>
      )}

      {showHistory ? (
        <div className="flex-1 overflow-y-auto p-2">
          {conversations.isLoading && <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Loading…")}</p>}
          {conversations.data?.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{t("No conversations yet.")}</p>}
          {conversations.data?.map((item) => (
            <div key={item.id} className={cn("group flex items-center gap-2 rounded-xl px-3 py-2.5 transition hover:bg-muted", item.id === chat.conversationId && "bg-primary/5 ring-1 ring-primary/20")}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setConversationId(item.id); setShowHistory(false); }}>
                <p className="truncate text-sm font-medium" data-no-i18n>{item.title}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(item.lastMessageAt).toLocaleString()}</p>
              </button>
              <Button size="icon" variant="ghost" className="h-7 w-7 opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100" aria-label={t("Delete conversation")}
                onClick={async () => { await agentApi.deleteConversation(item.id); if (item.id === chat.conversationId) newChat(); void queryClient.invalidateQueries({ queryKey: agentKeys.conversations }); }}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <AgentThread chat={chat} onNavigate={closeOnMobile} className="flex-1"
          empty={<AgentWelcome chat={chat} compact title={t("How can I help with your research?")}
            description={t("I can search papers, explain trends and gaps, manage your Library and reports, and guide you around LumiGap. I remember your preferences to personalize answers.")}
            suggestions={AGENT_SUGGESTIONS} />} />
      )}

      {!showHistory && (
        <AgentComposer ref={composerRef} chat={chat} className="border-t bg-muted/20" maxHeight={128} placeholder={t("Ask LumiGap Agent anything…")}
          footer={<p className="mt-1.5 text-center text-[10px] text-muted-foreground">{t("Changes run only after you confirm. Never share passwords or API keys.")}</p>} />
      )}
    </section>
  );
}
