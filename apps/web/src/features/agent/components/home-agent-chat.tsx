import { useRef } from "react";
import { MessageSquarePlus, PanelRightOpen, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { openAgentPanel, useAgentChat } from "../hooks/use-agent-chat";
import { AGENT_SUGGESTIONS } from "./agent-message";
import { AgentComposer, AgentThread, type AgentComposerHandle } from "./agent-conversation";
import { AgentPersonaPicker } from "./agent-persona-picker";

const HOME_CONVERSATION_KEY = "lumigap.agent.homeConversation";

/**
 * The home hero's chat box: asks LumiGap Agent directly and shows the conversation inline. The thread can be moved to
 * the floating panel to keep chatting on other pages.
 */
export function HomeAgentChat() {
  const { t } = useI18n();
  const chat = useAgentChat(HOME_CONVERSATION_KEY);
  const composerRef = useRef<AgentComposerHandle>(null);
  const hasThread = chat.messages.length > 0 || !!chat.pendingText || chat.loading;

  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-[0_12px_40px_rgb(15_23_32/0.08)]" data-testid="home-agent-chat">
      {hasThread && (
        <>
          <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium" data-no-i18n>{chat.title ?? "LumiGap Agent"}</p>
            <Button type="button" size="sm" variant="ghost" className="h-8 rounded-lg" onClick={() => openAgentPanel(chat.conversationId)} disabled={!chat.conversationId}>
              <PanelRightOpen className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">{t("Open in side panel")}</span>
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8 rounded-lg" onClick={() => { chat.reset(); composerRef.current?.focus(); }}>
              <MessageSquarePlus className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">{t("New chat")}</span>
            </Button>
          </div>
          <AgentThread chat={chat} className="max-h-[480px]" />
        </>
      )}
      {!hasThread && chat.error && <AgentThread chat={chat} />}
      <AgentComposer ref={composerRef} chat={chat} className="p-3 sm:p-4"
        placeholder={t(hasThread ? "Ask a follow-up…" : "Ask LumiGap Agent about papers, trends, gaps or your projects…")}
        footer={<>
          {!hasThread && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("Try asking:")}</span>
              {AGENT_SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} type="button" onClick={() => chat.submit(t(suggestion))} disabled={chat.sending}
                  className="rounded-full border bg-background px-3 py-1 text-xs text-foreground-2 transition hover:border-primary/50 hover:bg-primary/5 hover:text-primary disabled:opacity-50">
                  {t(suggestion)}
                </button>
              ))}
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">{t("Changes run only after you confirm. Never share passwords or API keys.")}</p>
            <AgentPersonaPicker />
          </div>
        </>} />
    </div>
  );
}
