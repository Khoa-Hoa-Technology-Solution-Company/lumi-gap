import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, MessageSquarePlus, PanelRightOpen, SendHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { openAgentPanel, useAgentChat } from "../hooks/use-agent-chat";
import { AGENT_SUGGESTIONS, MessageBubble } from "./agent-message";
import { AgentPersonaPicker } from "./agent-persona-picker";

const HOME_CONVERSATION_KEY = "lumigap.agent.homeConversation";

/**
 * The home hero's chat box: asks LumiGap Agent directly and shows the conversation inline. The thread can be moved to
 * the floating panel to keep chatting on other pages.
 */
export function HomeAgentChat() {
  const { t } = useI18n();
  const chat = useAgentChat(HOME_CONVERSATION_KEY);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hasThread = chat.messages.length > 0 || !!chat.pendingText;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.pendingText, chat.sending]);
  // Grow the textarea with its content, up to its max height.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }, [draft]);

  function submit(text: string) { if (chat.submit(text)) setDraft(""); }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(draft); }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_8px_30px_rgb(15_23_32/0.08)]" data-testid="home-agent-chat">
      {hasThread && (
        <>
          <div className="flex items-center gap-2 border-b px-4 py-2">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium" data-no-i18n>{chat.title ?? "LumiGap Agent"}</p>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => openAgentPanel(chat.conversationId)} disabled={!chat.conversationId}>
              <PanelRightOpen className="mr-1.5 h-4 w-4" />{t("Open in side panel")}
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => { chat.reset(); inputRef.current?.focus(); }}>
              <MessageSquarePlus className="mr-1.5 h-4 w-4" />{t("New chat")}
            </Button>
          </div>
          <div ref={scrollRef} className="max-h-[460px] space-y-4 overflow-y-auto px-4 py-4">
            {chat.messages.map((message) => <MessageBubble key={message.id} message={message} onNavigate={() => undefined} />)}
            {chat.pendingText && (
              <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-blue-600/80 px-3.5 py-2 text-sm text-white" data-no-i18n>{chat.pendingText}</div></div>
            )}
            {chat.sending && <div className="flex items-center gap-2 pl-9 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t("Thinking and checking LumiGap data…")}</div>}
          </div>
        </>
      )}
      {chat.error && (
        <div role="alert" className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <p>{chat.error}</p>
          {chat.canRetry && <Button size="sm" variant="outline" className="mt-2 h-8" onClick={chat.retry}>{t("Try again")}</Button>}
        </div>
      )}
      <form className="p-3 sm:p-4" onSubmit={(event) => { event.preventDefault(); submit(draft); }}>
        <div className="flex items-end gap-3">
          <Sparkles className="mb-2.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <textarea ref={inputRef} value={draft} rows={1} maxLength={4000} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown}
            placeholder={t(hasThread ? "Ask a follow-up…" : "Ask LumiGap Agent about papers, trends, gaps or your projects…")}
            aria-label={t("Message LumiGap Agent")}
            className="min-h-[44px] flex-1 resize-none bg-transparent py-2.5 text-[0.95rem] outline-none placeholder:text-muted-foreground" />
          <Button type="submit" className="h-11 shrink-0 gap-2 px-5" disabled={!draft.trim() || chat.sending}>
            {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
            <span className="hidden sm:inline">{t("Ask")}</span>
          </Button>
        </div>
        {!hasThread && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
            <span className="text-xs text-muted-foreground">{t("Try asking:")}</span>
            {AGENT_SUGGESTIONS.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => submit(t(suggestion))}
                className="rounded-full border bg-background px-3 py-1 text-xs text-foreground-2 transition hover:border-primary/50 hover:text-primary">
                {t(suggestion)}
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">{t("Changes run only after you confirm. Never share passwords or API keys.")}</p>
          <AgentPersonaPicker />
        </div>
      </form>
    </div>
  );
}
