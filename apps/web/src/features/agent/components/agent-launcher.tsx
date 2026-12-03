import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Loader2, MessageSquarePlus, SendHorizontal, Settings2, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { agentApi, agentKeys } from "../api/agent.api";
import { AGENT_OPEN_EVENT, readAgentStorage, useAgentChat, writeAgentStorage } from "../hooks/use-agent-chat";
import { AGENT_SUGGESTIONS, MessageBubble } from "./agent-message";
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
  const [draft, setDraft] = useState("");
  const chat = useAgentChat(CONVERSATION_KEY, open);
  const { setConversationId } = chat;
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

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

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.pendingText, chat.sending, open]);
  useEffect(() => { if (open && !showHistory) inputRef.current?.focus(); }, [open, showHistory]);

  function submit(text: string) { if (chat.submit(text)) setDraft(""); }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(draft); }
  }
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
      className="fixed inset-0 z-50 flex flex-col bg-background sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,calc(100vh-2.5rem))] sm:w-[420px] sm:overflow-hidden sm:rounded-2xl sm:border sm:shadow-2xl">
      <header className="flex items-center gap-2 border-b bg-gradient-to-r from-blue-600 to-indigo-500 px-3 py-2.5 text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><Sparkles className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">LumiGap Agent</h2>
          <p className="truncate text-[11px] text-white/80">{showHistory ? "Conversation history" : chat.title ?? "Your research assistant"}</p>
        </div>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("Conversation history")} title={t("Conversation history")} onClick={() => setShowHistory((value) => !value)}><History className="h-4 w-4" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("New conversation")} title={t("New conversation")} onClick={newChat}><MessageSquarePlus className="h-4 w-4" /></Button>
        <Button asChild size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white"><Link to="/settings/assistant" onClick={closeOnMobile} aria-label={t("Assistant settings")} title={t("Assistant settings")}><Settings2 className="h-4 w-4" /></Link></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-white hover:bg-white/20 hover:text-white" aria-label={t("Close")} onClick={() => setOpen(false)}><X className="h-4 w-4" /></Button>
      </header>

      {!showHistory && (
        <div className="flex justify-center border-b px-3 py-2">
          <AgentPersonaPicker />
        </div>
      )}

      {showHistory ? (
        <div className="flex-1 overflow-y-auto p-2">
          {conversations.isLoading && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
          {conversations.data?.length === 0 && <p className="p-3 text-sm text-muted-foreground">No conversations yet.</p>}
          {conversations.data?.map((item) => (
            <div key={item.id} className={cn("group flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-muted", item.id === chat.conversationId && "bg-muted")}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setConversationId(item.id); setShowHistory(false); }}>
                <p className="truncate text-sm font-medium" data-no-i18n>{item.title}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(item.lastMessageAt).toLocaleString()}</p>
              </button>
              <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={t("Delete conversation")}
                onClick={async () => { await agentApi.deleteConversation(item.id); if (item.id === chat.conversationId) newChat(); void queryClient.invalidateQueries({ queryKey: agentKeys.conversations }); }}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {chat.loading && <p className="text-center text-sm text-muted-foreground">Loading…</p>}
          {!chat.messages.length && !chat.pendingText && !chat.loading && (
            <div className="space-y-4 px-1 pt-6 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-500 text-white"><Sparkles className="h-6 w-6" /></span>
              <div>
                <p className="font-semibold">How can I help with your research?</p>
                <p className="mt-1 text-xs text-muted-foreground">I can search papers, explain trends and gaps, manage your Library and reports, and guide you around LumiGap. I remember your preferences to personalize answers.</p>
              </div>
              <div className="grid gap-2">
                {AGENT_SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => submit(t(suggestion))} className="rounded-xl border bg-background px-3 py-2 text-left text-sm hover:border-blue-400 hover:bg-blue-50/60 dark:hover:bg-blue-950/30">{suggestion}</button>
                ))}
              </div>
            </div>
          )}
          {chat.messages.map((message) => <MessageBubble key={message.id} message={message} onNavigate={closeOnMobile} />)}
          {chat.pendingText && (
            <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-blue-600/80 px-3.5 py-2 text-sm text-white" data-no-i18n>{chat.pendingText}</div></div>
          )}
          {chat.sending && <div className="flex items-center gap-2 pl-9 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Thinking and checking LumiGap data…</div>}
          {chat.error && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <p>{chat.error}</p>
              {chat.canRetry && <Button size="sm" variant="outline" className="mt-2 h-8" onClick={chat.retry}>Try again</Button>}
            </div>
          )}
        </div>
      )}

      {!showHistory && (
        <form className="border-t p-3" onSubmit={(event) => { event.preventDefault(); submit(draft); }}>
          <div className="flex items-end gap-2 rounded-xl border bg-background px-3 py-2 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-400/20">
            <textarea ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} rows={1} maxLength={4000}
              placeholder={t("Ask LumiGap Agent anything…")} aria-label={t("Message LumiGap Agent")}
              className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            <Button type="submit" size="icon" className="h-8 w-8 shrink-0" disabled={!draft.trim() || chat.sending} aria-label={t("Send")}>
              {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
            </Button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-muted-foreground">Changes run only after you confirm. Never share passwords or API keys.</p>
        </form>
      )}
    </section>
  );
}
