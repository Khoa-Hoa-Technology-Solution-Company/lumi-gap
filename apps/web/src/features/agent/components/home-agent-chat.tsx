import { useRef } from "react";
import { ArrowUpRight, MessageSquarePlus, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { openAgentPanel, useAgentChat } from "../hooks/use-agent-chat";
import { AGENT_SUGGESTIONS, AgentAvatar } from "./agent-message";
import { AgentComposer, AgentThread, type AgentComposerHandle } from "./agent-conversation";
import { AgentPersonaPicker } from "./agent-persona-picker";
import { AgentSessionPopover } from "./agent-sessions";
import { LumiOwlMascot } from "./lumi-owl-mascot";

const HOME_CONVERSATION_KEY = "lumigap.agent.homeConversation";

/**
 * The home hero's chat box: asks LumiGap Agent directly and shows the conversation inline.
 * Mode (persona) and recent sessions live inside the unified composer toolbar; the active thread
 * can be handed off to the floating side panel to keep chatting across pages.
 */
export function HomeAgentChat() {
  const { t } = useI18n();
  const chat = useAgentChat(HOME_CONVERSATION_KEY);
  const composerRef = useRef<AgentComposerHandle>(null);
  const hasThread = chat.messages.length > 0 || !!chat.pendingText || chat.loading;

  function startNewChat() {
    chat.reset();
    composerRef.current?.focus();
  }

  return (
    <div className="w-full" data-testid="home-agent-chat">
      <div className="overflow-hidden rounded-xl border border-primary/20 bg-card shadow-[0_14px_32px_-16px_hsl(var(--primary)/0.22),0_2px_6px_rgb(15_23_32/0.06)] transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:shadow-[0_16px_36px_-14px_hsl(var(--primary)/0.28),0_0_0_3px_hsl(var(--primary)/0.14)] dark:border-primary/30 dark:shadow-[0_16px_36px_-14px_rgb(0_0_0/0.65),0_0_0_1px_hsl(var(--primary)/0.12)]">
        {hasThread && (
          <>
            <div className="flex items-center gap-2 border-b border-border bg-surface-2/80 px-3.5 py-2">
              <AgentAvatar
                mood={chat.sending ? "thinking" : chat.speaking ? "speaking" : chat.error ? "sad" : "idle"}
                className="h-7 w-7 rounded-lg"
              />
              <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground" data-no-i18n>
                {chat.title ?? "LumiGap Agent"}
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => openAgentPanel(chat.conversationId)}
                disabled={!chat.conversationId}
              >
                <PanelRightOpen className="h-3.5 w-3.5 sm:mr-1.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t("Open in side panel")}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={startNewChat}
              >
                <MessageSquarePlus className="h-3.5 w-3.5 sm:mr-1.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t("New chat")}</span>
              </Button>
            </div>
            <AgentThread chat={chat} className="max-h-[460px] bg-card" />
          </>
        )}

        {!hasThread && chat.error && <AgentThread chat={chat} className="bg-card" />}

        <AgentComposer
          ref={composerRef}
          chat={chat}
          embedded
          leading={!hasThread ? <LumiOwlMascot mood="idle" size="md" interactive /> : undefined}
          className={hasThread ? "border-t border-border" : undefined}
          placeholder={t(hasThread ? "Ask a follow-up…" : "Ask LumiGap Agent about papers, trends, gaps or your projects…")}
          toolbarLeft={(
            <>
              <AgentPersonaPicker variant="dropdown" side="bottom" align="start" showSettingsLink />
              <AgentSessionPopover
                activeId={chat.conversationId}
                activeTitle={hasThread ? chat.title : null}
                onSelect={(id) => chat.setConversationId(id)}
                onNewChat={startNewChat}
                onOpenPanel={() => openAgentPanel(chat.conversationId)}
                side="bottom"
                align="start"
              />
            </>
          )}
          toolbarRight={(
            <span className="hidden text-[11px] text-muted-foreground/80 sm:inline">
              {t("Enter to send")}
            </span>
          )}
        />
      </div>

      {!hasThread && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-xs font-medium text-muted-foreground">{t("Try asking:")}</span>
          {AGENT_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => chat.submit(t(suggestion))}
              disabled={chat.sending}
              className="group inline-flex items-center gap-1 rounded-full border border-border bg-card/85 px-3 py-1 text-xs font-medium text-foreground-2 transition-colors hover:border-primary/45 hover:bg-primary-soft/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <span>{t(suggestion)}</span>
              <ArrowUpRight className="h-3 w-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <p className="mt-2 text-center text-[11px] text-muted-foreground sm:text-left">
        {t("Changes run only after you confirm. Never share passwords or API keys.")}
      </p>
    </div>
  );
}
