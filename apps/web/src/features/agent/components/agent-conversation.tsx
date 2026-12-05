import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, ArrowUpRight, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import type { useAgentChat } from "../hooks/use-agent-chat";
import { MessageBubble } from "./agent-message";
import { LumiCrocMascot, type LumiMascotVariant } from "./lumi-croc-mascot";
import { LumiOwlMascot } from "./lumi-owl-mascot";

type AgentChat = ReturnType<typeof useAgentChat>;
export type AgentAssistantKind = "research" | "admin";

const WAITING_PHRASES: Record<AgentAssistantKind, readonly string[]> = {
  research: [
    "Professor Owl is flipping through the LumiGap library for you…",
    "Cross-checking relevant studies — take a quick breath…",
    "Gathering the clearest evidence and recent trends…",
    "Double-checking citations so every detail stays grounded…",
    "Organizing a clear, easy-to-scan answer for you…",
    "Polishing a few helpful next steps for your research…",
  ],
  admin: [
    "Ops Croc is reading live platform telemetry…",
    "Checking queues, workers, and recent alerts calmly…",
    "Connecting root causes with practical next fixes…",
    "Putting together a clean, actionable summary…",
  ],
};

/** Animated thinking row with the active mascot (Owl for users, Crocodile for admin) and rotating status phrases. */
function TypingIndicator({ kind = "research" }: { kind?: AgentAssistantKind }) {
  const { t } = useI18n();
  const phrases = WAITING_PHRASES[kind];
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
    const interval = window.setInterval(() => {
      setStep((prev) => (prev + 1) % phrases.length);
    }, 2800);
    return () => window.clearInterval(interval);
  }, [phrases]);

  const currentPhrase = phrases[step % phrases.length] ?? phrases[0] ?? "";
  const Mascot = kind === "admin" ? LumiCrocMascot : LumiOwlMascot;

  return (
    <div className="flex items-center gap-3" role="status" aria-live="polite">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal/25 bg-teal-soft/50 p-0.5">
        <Mascot mood="thinking" size="md" showThoughtBubbles className="h-full w-full" />
      </div>
      <div className="min-w-0 rounded-xl border border-border bg-surface-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex shrink-0 gap-1" aria-hidden="true">
            {[0, 180, 360].map((delay) => (
              <span
                key={delay}
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </span>
          <span key={step} className="lumi-waiting-phrase text-xs leading-snug text-foreground-2">
            {t(currentPhrase)}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Message list with the optimistic user bubble, lively thinking indicator, speaking state, and error state. */
export const AgentThread = forwardRef<HTMLDivElement, {
  chat: AgentChat;
  assistantKind?: AgentAssistantKind;
  onNavigate?: () => void;
  empty?: ReactNode;
  className?: string;
}>(function AgentThread({ chat, assistantKind = "research", onNavigate = () => undefined, empty, className }, forwardedRef) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current!);
  useEffect(() => {
    const el = ref.current;
    if (el && typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.pendingText, chat.sending, chat.error]);

  const isEmpty = !chat.messages.length && !chat.pendingText && !chat.loading;
  const mascot: LumiMascotVariant = assistantKind === "admin" ? "croc" : "owl";
  const ErrorMascot = mascot === "croc" ? LumiCrocMascot : LumiOwlMascot;

  return (
    <div ref={ref} className={cn("overflow-y-auto overscroll-contain", className)}>
      {chat.loading && (
        <div className="space-y-4 px-4 py-5" aria-busy="true" aria-label={t("Loading…")}>
          <div className="flex justify-end"><Skeleton className="h-9 w-48 rounded-2xl" /></div>
          <div className="flex items-start gap-2.5">
            <Skeleton className="h-8 w-8 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/4 rounded" />
              <Skeleton className="h-3.5 w-1/2 rounded" />
            </div>
          </div>
        </div>
      )}
      {isEmpty ? empty : (
        <div className="space-y-4 px-4 py-4">
          {chat.messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              mascot={mascot}
              speaking={message.role === "assistant" && chat.speakingMessageId === message.id}
              onNavigate={onNavigate}
            />
          ))}
          {chat.pendingText && (
            <div className="flex justify-end">
              <div
                className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary/80 px-3.5 py-2 text-[0.875rem] leading-relaxed text-primary-foreground"
                data-no-i18n
              >
                {chat.pendingText}
              </div>
            </div>
          )}
          {chat.sending && <TypingIndicator kind={assistantKind} />}
        </div>
      )}
      {chat.error && (
        <div role="alert" className="mx-4 mb-4 flex items-center gap-3 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
          <ErrorMascot mood="sad" size="sm" className="shrink-0" />
          <p className="min-w-0 flex-1 leading-relaxed">{chat.error}</p>
          {chat.canRetry && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 shrink-0 rounded-md border-destructive/30 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={chat.retry}
            >
              <RotateCcw className="mr-1 h-3 w-3" />{t("Try again")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
});

export interface AgentComposerHandle { focus: () => void }

/**
 * Unified auto-growing message box: Enter sends, Shift+Enter adds a line.
 * Supports an integrated bottom toolbar (`toolbarLeft` / `toolbarRight`) so mode & session controls
 * sit naturally inside the input surface without nested double-bordered boxes.
 */
export const AgentComposer = forwardRef<AgentComposerHandle, {
  chat: AgentChat;
  placeholder: string;
  leading?: ReactNode;
  toolbarLeft?: ReactNode;
  toolbarRight?: ReactNode;
  footer?: ReactNode;
  /** Flush inside a parent card/dialog surface (no extra outer box border). */
  embedded?: boolean;
  className?: string;
  maxHeight?: number;
}>(function AgentComposer(
  { chat, placeholder, leading, toolbarLeft, toolbarRight, footer, embedded = false, className, maxHeight = 160 },
  forwardedRef,
) {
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
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  const canSend = !!draft.trim() && !chat.sending;
  const hasToolbar = Boolean(toolbarLeft || toolbarRight);

  if (embedded) {
    return (
      <form className={cn("bg-card", className)} onSubmit={(event) => { event.preventDefault(); send(); }}>
        <div className={cn("px-3.5 pt-2.5 pb-1.5", leading && "flex items-start gap-2.5")}>
          {leading && <div className="shrink-0 pt-0.5">{leading}</div>}
          <textarea
            ref={inputRef}
            value={draft}
            rows={1}
            maxLength={4000}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label={t("Message LumiGap Agent")}
            className="min-h-[40px] w-full min-w-0 flex-1 resize-none bg-transparent py-1 text-[0.9rem] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {toolbarLeft}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {toolbarRight}
            <Button
              type="submit"
              size="icon"
              disabled={!canSend}
              aria-label={t("Send")}
              title={t("Send")}
              className="h-8 w-8 shrink-0 rounded-lg transition-all disabled:opacity-35"
            >
              {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        {footer}
      </form>
    );
  }

  return (
    <form className={cn("p-3", className)} onSubmit={(event) => { event.preventDefault(); send(); }}>
      <div className="rounded-xl border border-border bg-card transition-colors focus-within:border-primary/50 focus-within:ring-[3px] focus-within:ring-primary/10">
        {hasToolbar ? (
          <>
            <div className="px-3.5 pt-2.5 pb-1">
              <textarea
                ref={inputRef}
                value={draft}
                rows={1}
                maxLength={4000}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                aria-label={t("Message LumiGap Agent")}
                className="min-h-[38px] w-full resize-none bg-transparent py-1 text-[0.9rem] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2 pt-0.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">{toolbarLeft}</div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                {toolbarRight}
                <Button
                  type="submit"
                  size="icon"
                  disabled={!canSend}
                  aria-label={t("Send")}
                  title={t("Send")}
                  className="h-8 w-8 shrink-0 rounded-lg transition-all disabled:opacity-35"
                >
                  {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-end gap-2 py-1.5 pl-3.5 pr-1.5">
            <textarea
              ref={inputRef}
              value={draft}
              rows={1}
              maxLength={4000}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              aria-label={t("Message LumiGap Agent")}
              className="min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-[0.875rem] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!canSend}
              aria-label={t("Send")}
              title={t("Send")}
              className="mb-0.5 h-8 w-8 shrink-0 rounded-lg transition-all disabled:opacity-35"
            >
              {chat.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </Button>
          </div>
        )}
      </div>
      {footer}
    </form>
  );
});

/** Welcome block with the active mascot (Owl for users, Crocodile for admin) and starter prompts. */
export function AgentWelcome({ chat, title, description, suggestions, compact = false, mascot = "owl" }: {
  chat: AgentChat;
  title: string;
  description?: string;
  suggestions: readonly string[];
  compact?: boolean;
  mascot?: LumiMascotVariant;
}) {
  const { t } = useI18n();
  const Mascot = mascot === "croc" ? LumiCrocMascot : LumiOwlMascot;
  return (
    <div className={cn("flex flex-col items-center px-5 text-center", compact ? "py-5" : "py-7")}>
      <Mascot mood="idle" size={compact ? "lg" : "xl"} interactive />
      <p className="mt-2 font-display text-[15px] font-semibold tracking-tight text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>}
      <div className={cn("mt-4 grid w-full gap-1.5", !compact && "sm:grid-cols-2")}>
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={chat.sending}
            onClick={() => chat.submit(t(suggestion))}
            className="group flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-left text-[12.5px] leading-snug text-foreground-2 transition-colors hover:border-primary/40 hover:bg-primary-soft/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            <span className="min-w-0 flex-1">{t(suggestion)}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
