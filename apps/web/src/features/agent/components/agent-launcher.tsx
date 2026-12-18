import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelLeft,
  Settings2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { AGENT_OPEN_EVENT, readAgentStorage, useAgentChat, writeAgentStorage } from "../hooks/use-agent-chat";
import { ADMIN_AGENT_SUGGESTIONS, AGENT_SUGGESTIONS, AgentAvatar } from "./agent-message";
import { AgentComposer, AgentThread, AgentWelcome, type AgentComposerHandle } from "./agent-conversation";
import { AgentPersonaPicker } from "./agent-persona-picker";
import { AgentSessionDrawer } from "./agent-sessions";
import { LumiCrocMascot } from "./lumi-croc-mascot";
import { LumiOwlMascot } from "./lumi-owl-mascot";

const OPEN_KEY = "lumigap.agent.open";
const EXPANDED_KEY = "lumigap.agent.expanded";
const CONVERSATION_KEY = "lumigap.agent.conversation";
/** The home page has its own agent chat box, so the floating button is not shown there. */
const HOME_PATHS = new Set(["/", "/home"]);

function useIsLargeViewport(): boolean {
  const [large, setLarge] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 1024px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setLarge(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return large;
}

/** Floating LumiGap Agent: available on every page for signed-in users. */
export function AgentLauncher() {
  const { t } = useI18n();
  const location = useLocation();
  const isLarge = useIsLargeViewport();
  const isAdminRoute = location.pathname.startsWith("/admin");
  const mascot = isAdminRoute ? "croc" : "owl";
  const FloatingMascot = isAdminRoute ? LumiCrocMascot : LumiOwlMascot;
  const [open, setOpen] = useState(() => readAgentStorage(OPEN_KEY) === "1");
  const [expanded, setExpanded] = useState(() => readAgentStorage(EXPANDED_KEY) === "1");
  const [showSessions, setShowSessions] = useState(false);
  const isDocked = expanded && isLarge;
  const chat = useAgentChat(CONVERSATION_KEY, open);
  const { setConversationId, reset } = chat;
  const composerRef = useRef<AgentComposerHandle>(null);

  useEffect(() => writeAgentStorage(OPEN_KEY, open ? "1" : null), [open]);
  useEffect(() => writeAgentStorage(EXPANDED_KEY, expanded ? "1" : null), [expanded]);

  // The home chat box hands a conversation over to the panel.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId: string | null }>).detail;
      if (detail?.conversationId) setConversationId(detail.conversationId);
      setShowSessions(false);
      setOpen(true);
    };
    window.addEventListener(AGENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(AGENT_OPEN_EVENT, onOpen);
  }, [setConversationId]);

  useEffect(() => {
    if (open && (!showSessions || isDocked)) composerRef.current?.focus();
  }, [open, showSessions, isDocked]);

  // Escape dismisses the overlay session drawer first, then closes the dialog (ignoring handled dropdown Escapes).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (showSessions && !isDocked) {
        setShowSessions(false);
      } else {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, showSessions, isDocked]);

  const newChat = useCallback(() => {
    reset();
    if (!isDocked) setShowSessions(false);
    composerRef.current?.focus();
  }, [reset, isDocked]);

  const closeOnMobile = () => {
    if (typeof window.matchMedia === "function" && window.matchMedia("(max-width: 639px)").matches) setOpen(false);
  };

  const toggleExpand = () => {
    setExpanded((prev) => {
      const next = !prev;
      setShowSessions(next);
      return next;
    });
  };

  if (!open) {
    if (HOME_PATHS.has(location.pathname)) return null;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("Open LumiGap Agent")}
        title={t("Open LumiGap Agent")}
        className="fixed bottom-5 right-5 z-50 flex h-16 w-16 items-center justify-center rounded-full border border-border-strong bg-card/95 p-1 shadow-float transition-transform duration-fast ease-out-soft hover:-translate-y-0.5 hover:scale-105 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <FloatingMascot mood="idle" size="lg" className="h-14 w-14" />
        {chat.conversationId && (
          <span
            className="absolute right-1 top-1 h-3 w-3 rounded-full bg-teal ring-2 ring-card"
            aria-hidden="true"
          />
        )}
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label="LumiGap Agent"
      className={cn(
        "fixed inset-0 z-50 flex flex-col overflow-hidden bg-card text-foreground transition-[width,height] duration-base ease-out-soft",
        "sm:inset-auto sm:bottom-5 sm:right-5 sm:rounded-2xl sm:border sm:border-border sm:shadow-float",
        expanded
          ? "sm:h-[min(740px,calc(100vh-2.5rem))] sm:w-[min(780px,calc(100vw-2.5rem))]"
          : "sm:h-[min(680px,calc(100vh-2.5rem))] sm:w-[432px]",
      )}
    >
      <header className="flex shrink-0 items-center gap-1.5 border-b border-border bg-card px-2.5 py-2">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-pressed={showSessions}
          aria-label={t(showSessions ? "Hide sessions" : "Show sessions")}
          title={t(showSessions ? "Hide sessions" : "Show sessions")}
          onClick={() => setShowSessions((value) => !value)}
          className={cn(
            "h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground",
            showSessions && "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
          )}
        >
          <PanelLeft className="h-4 w-4" />
        </Button>

        <button
          type="button"
          onClick={() => setShowSessions((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <AgentAvatar
            mascot={mascot}
            mood={chat.sending ? "thinking" : chat.speaking ? "speaking" : chat.error ? "sad" : "idle"}
            className="h-8 w-8"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-[13px] font-semibold leading-tight text-foreground">LumiGap Agent</h2>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden="true" />
            </div>
            <p className="truncate text-[11px] leading-tight text-muted-foreground" data-no-i18n>
              {chat.title ?? t("Your research assistant")}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground"
            aria-label={t("New conversation")}
            title={t("New conversation")}
            onClick={newChat}
          >
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="hidden h-8 w-8 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground lg:inline-flex"
            aria-label={t(expanded ? "Compact panel" : "Expand panel")}
            title={t(expanded ? "Compact panel" : "Expand panel")}
            onClick={toggleExpand}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
          <Button
            asChild
            size="icon"
            variant="ghost"
            className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground"
          >
            <Link to="/settings/assistant" onClick={closeOnMobile} aria-label={t("Assistant settings")} title={t("Assistant settings")}>
              <Settings2 className="h-4 w-4" />
            </Link>
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground"
            aria-label={t("Close")}
            title={t("Close")}
            onClick={() => setOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {showSessions && isDocked && (
          <AgentSessionDrawer
            docked
            activeId={chat.conversationId}
            enabled={open && showSessions}
            onSelect={(id) => setConversationId(id)}
            onNewChat={newChat}
            onNavigate={closeOnMobile}
          />
        )}

        {showSessions && !isDocked && (
          <div className="absolute inset-0 z-20 flex">
            <div className="h-full w-[min(300px,86%)] border-r border-border bg-surface-2 shadow-float">
              <AgentSessionDrawer
                activeId={chat.conversationId}
                enabled={open && showSessions}
                onSelect={(id) => {
                  setConversationId(id);
                  setShowSessions(false);
                }}
                onNewChat={newChat}
                onClose={() => setShowSessions(false)}
                onNavigate={closeOnMobile}
              />
            </div>
            <button
              type="button"
              aria-label={t("Hide sessions")}
              onClick={() => setShowSessions(false)}
              className="flex-1 bg-foreground/15 backdrop-blur-[1px] transition-opacity"
            />
          </div>
        )}

        {/* Active conversation column */}
        <div className="flex min-w-0 flex-1 flex-col bg-card">
          <AgentThread
            chat={chat}
            assistantKind={isAdminRoute ? "admin" : "research"}
            onNavigate={closeOnMobile}
            className="flex-1"
            empty={(
              <AgentWelcome
                chat={chat}
                mascot={mascot}
                compact={!expanded}
                title={t(isAdminRoute ? "Operations assistant" : "How can I help with your research?")}
                description={t(isAdminRoute
                  ? "Ask for a health report, why a worker is down or what to retry. I read live platform data, and changes such as retrying jobs or pausing a queue run only after you confirm them."
                  : "I can search papers, explain trends and gaps, manage your Library and reports, and guide you around LumiGap. I remember your preferences to personalize answers.")}
                suggestions={isAdminRoute ? ADMIN_AGENT_SUGGESTIONS : AGENT_SUGGESTIONS}
              />
            )}
          />

          <div className="border-t border-border bg-card">
            <AgentComposer
              ref={composerRef}
              chat={chat}
              embedded
              maxHeight={128}
              placeholder={t("Ask LumiGap Agent anything…")}
              toolbarLeft={(
                <AgentPersonaPicker
                  variant="dropdown"
                  side="top"
                  align="start"
                  mascot={mascot}
                  showSettingsLink
                  onNavigate={closeOnMobile}
                />
              )}
              footer={(
                <p className="border-t border-border/60 bg-surface-2/60 px-3 py-1.5 text-center text-[10.5px] text-muted-foreground">
                  {t("Changes run only after you confirm. Never share passwords or API keys.")}
                </p>
              )}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
