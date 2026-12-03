import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import type { useAgentChat } from "../hooks/use-agent-chat";
import { AgentAvatar, MessageBubble } from "./agent-message";

type AgentChat = ReturnType<typeof useAgentChat>;

/** Animated "thinking" row shown while the agent works. */
function TypingIndicator() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3" role="status" aria-live="polite">
      <AgentAvatar />
      <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-md border bg-muted/40 px-3.5 py-2.5">
        <span className="flex gap-1" aria-hidden="true">
          {[0, 150, 300].map((delay) => <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary/70" style={{ animationDelay: `${delay}ms` }} />)}
        </span>
        <span className="text-xs text-muted-foreground">{t("Thinking and checking LumiGap data…")}</span>
      </div>
    </div>
  );
}

/** Message list with the optimistic user bubble, typing indicator and error state. */
export const AgentThread = forwardRef<HTMLDivElement, {
  chat: AgentChat;
  onNavigate?: () => void;
  empty?: ReactNode;
  className?: string;
}>(function AgentThread({ chat, onNavigate = () => undefined, empty, className }, forwardedRef) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current!);
  useEffect(() => {
    const el = ref.current;
    if (el && typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.pendingText, chat.sending, chat.error]);
  const isEmpty = !chat.messages.length && !chat.pendingText && !chat.loading;
  return (
    <div ref={ref} className={cn("overflow-y-auto overscroll-contain", className)}>
      {chat.loading && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Loading…")}</div>
      )}
      {isEmpty ? empty : (
        <div className="space-y-5 px-4 py-5">
          {chat.messages.map((message) => <MessageBubble key={message.id} message={message} onNavigate={onNavigate} />)}
          {chat.pendingText && (
            <div className="flex justify-end">
              <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/80 px-4 py-2.5 text-[0.9rem] leading-relaxed text-primary-foreground" data-no-i18n>{chat.pendingText}</div>
            </div>
          )}
          {chat.sending && <TypingIndicator />}
        </div>
      )}
      {chat.error && (
        <div role="alert" className="mx-4 mb-4 flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="min-w-0 flex-1">{chat.error}</p>
          {chat.canRetry && (
            <Button size="sm" variant="outline" className="h-7 shrink-0 rounded-lg border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={chat.retry}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />{t("Try again")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
});

export interface AgentComposerHandle { focus: () => void }

/** Auto-growing message box: Enter sends, Shift+Enter adds a line. */
export const AgentComposer = forwardRef<AgentComposerHandle, {
  chat: AgentChat;
  placeholder: string;
  footer?: ReactNode;
  className?: string;
  maxHeight?: number;
}>(function AgentComposer({ chat, placeholder, footer, className, maxHeight = 160 }, forwardedRef) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(forwardedRef, () => ({ focus: () => inputRef.current?.focus() }));
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, maxHeight)}px`;
  }, [draft, maxHeight]);

  function send() { if (chat.submit(draft)) setDraft(""); }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
  }
  const canSend = !!draft.trim() && !chat.sending;
  return (
    <form className={cn("p-3", className)} onSubmit={(event) => { event.preventDefault(); send(); }}>
      <div className="flex items-end gap-2 rounded-2xl border bg-background py-1.5 pl-4 pr-1.5 shadow-sm transition focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-primary/10">
        <textarea ref={inputRef} value={draft} rows={1} maxLength={4000} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown}
          placeholder={placeholder} aria-label={t("Message LumiGap Agent")}
          className="min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[0.9rem] leading-relaxed outline-none placeholder:text-muted-foreground" />
        <Button type="submit" size="icon" disabled={!canSend} aria-label={t("Send")} title={t("Send")}
          className="mb-0.5 h-9 w-9 shrink-0 rounded-xl transition disabled:opacity-40">
          {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </Button>
      </div>
      {footer}
    </form>
  );
});

/** Welcome block with starter prompts, shown in an empty conversation. */
export function AgentWelcome({ chat, title, description, suggestions, compact = false }: {
  chat: AgentChat;
  title: string;
  description?: string;
  suggestions: readonly string[];
  compact?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("flex flex-col items-center px-5 text-center", compact ? "py-5" : "py-8")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/25">
        <Sparkles className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="mt-3 text-base font-semibold text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>}
      <div className={cn("mt-4 grid w-full gap-2", !compact && "sm:grid-cols-2")}>
        {suggestions.map((suggestion) => (
          <button key={suggestion} type="button" disabled={chat.sending} onClick={() => chat.submit(t(suggestion))}
            className="group flex items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-left text-[0.82rem] leading-snug text-foreground transition hover:-translate-y-px hover:border-primary/40 hover:bg-primary/[0.04] hover:shadow-sm disabled:opacity-50">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary/60 transition group-hover:text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">{t(suggestion)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
