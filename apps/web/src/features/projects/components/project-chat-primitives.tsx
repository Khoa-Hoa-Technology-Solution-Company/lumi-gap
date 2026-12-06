import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";

function authorInitials(name: string): string {
  const clean = name.replace(/\([^)]*\)/g, "").replace(/\b(TS|ThS|GS|PGS|Dr|Prof)\b\.?/gi, "").trim() || name.trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toLocaleUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "?").toLocaleUpperCase();
}

export function ChatLayout({
  chrome = "embedded",
  className = "",
  children,
}: {
  chrome?: "embedded" | "panel";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`cui-chat-layout ${className}`.trim()}
      data-control-family="chat-layout"
      data-slot="root"
      data-chrome={chrome}
    >
      {children}
    </div>
  );
}

export function ChatHeader({
  leading,
  title,
  badge,
  description,
  actions,
  compact = false,
  className = "",
}: {
  leading?: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <header
      className={`cui-chat-header ${className}`.trim()}
      data-control-family="chat-layout"
      data-slot="header"
      data-compact={compact}
    >
      <div className="cui-chat-header-main">
        {leading && <div className="cui-chat-header-leading">{leading}</div>}
        <div className="cui-chat-header-copy">
          <div className="cui-chat-header-title-row">
            <div className="cui-chat-header-title" data-slot="title">
              {title}
            </div>
            {badge}
          </div>
          {description && (
            <div className="cui-chat-header-description" data-slot="description">
              {description}
            </div>
          )}
        </div>
      </div>
      {actions && (
        <div className="cui-chat-header-actions" data-slot="actions">
          {actions}
        </div>
      )}
    </header>
  );
}

export function ChatScrollToBottomButton({
  visible,
  hasNewMessages = false,
  label,
  onClick,
}: {
  visible: boolean;
  hasNewMessages?: boolean;
  label: string;
  onClick: () => void;
}) {
  if (!visible) return null;
  return (
    <div
      className="project-chat-scroll-anchor"
      data-control-family="chat-thread"
      data-slot="anchor-layer"
    >
      <button
        type="button"
        className="project-chat-jump"
        data-control-family="chat-thread"
        data-slot="scroll-anchor"
        data-has-new={hasNewMessages}
        onClick={onClick}
        aria-label={label}
        title={label}
      >
        <ArrowDown size={15} aria-hidden="true" />
        <span>{label}</span>
      </button>
    </div>
  );
}

export function ProjectChatDateDivider({ dateTime, label }: { dateTime: string; label: string }) {
  return (
    <div className="project-chat-date" role="separator" data-control-family="transcript-divider" data-slot="root">
      <time dateTime={dateTime}>{label}</time>
    </div>
  );
}

export const ChatDateDivider = ProjectChatDateDivider;

export function isWithinChatGroup(previousTime: string, currentTime: string): boolean {
  const elapsed = Date.parse(currentTime) - Date.parse(previousTime);
  return elapsed >= 0 && elapsed < 5 * 60_000;
}

/** Presentation only. Each conversation keeps its own API and access rules. */
export function ProjectChatMessage({
  own,
  author,
  roleBadge,
  avatarUrl,
  createdAt,
  locale,
  content,
  deleted = false,
  actions,
  meta,
  children,
  grouped = false,
}: {
  own: boolean;
  author: string;
  roleBadge?: string;
  avatarUrl?: string;
  createdAt: string;
  locale: string;
  content: string;
  deleted?: boolean;
  actions?: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  grouped?: boolean;
}) {
  const date = new Date(createdAt);
  const shortTime = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const fullTime = date.toLocaleString(locale);

  return (
    <div
      className="project-chat-message"
      data-control-family="chat-message"
      data-slot="row"
      data-own={own}
      data-deleted={deleted}
      data-grouped={grouped}
      data-continuation={grouped || undefined}
    >
      {!own && (
        <div className="project-chat-gutter" data-slot="avatar" aria-hidden="true">
          {!grouped && (
            <div className="project-chat-avatar" data-mentor={Boolean(roleBadge)}>
              <AvatarImage src={avatarUrl} fallback={authorInitials(author)} />
            </div>
          )}
        </div>
      )}
      <div className="project-chat-message-main" data-slot="body">
        <div className={grouped ? "sr-only" : "project-chat-message-meta"} data-slot="header">
          {!own && <strong data-slot="author">{author}</strong>}
          {!own && !grouped && roleBadge && <span className="project-chat-role-badge">{roleBadge}</span>}
          <time dateTime={createdAt} aria-label={fullTime} title={fullTime} data-slot="time">{shortTime}</time>
        </div>
        <div className="project-chat-message-line">
          <div className="project-chat-bubble" data-slot="content" title={grouped ? fullTime : undefined}>
            {children}
            {content && <p>{content}</p>}
          </div>
          {actions && <div className="project-chat-message-actions" data-slot="actions">{actions}</div>}
        </div>
        {meta && <div className="project-chat-message-status" data-slot="footer">{meta}</div>}
      </div>
    </div>
  );
}

export const ChatMessage = ProjectChatMessage;

export function ProjectChatComposer({
  value,
  onChange,
  onSend,
  disabled,
  pending,
  label,
  placeholder,
  sendLabel,
  keyboardHint,
  mobileHint,
  textareaRef,
  minLength = 1,
  maxLength = 2000,
  leading,
  preview,
  hasAttachment = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  pending: boolean;
  label: string;
  placeholder: string;
  sendLabel: string;
  keyboardHint?: string;
  mobileHint?: string;
  textareaRef?: RefObject<HTMLTextAreaElement>;
  minLength?: number;
  maxLength?: number;
  leading?: ReactNode;
  preview?: ReactNode;
  hasAttachment?: boolean;
}) {
  const localRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const wasPendingRef = useRef(false);
  const restoreFocusRef = useRef(false);
  const ref = textareaRef ?? localRef;
  const showCharCount = value.length > maxLength * 0.8;

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.value) el.style.height = `${el.scrollHeight}px`;
  }, [ref]);

  useLayoutEffect(() => {
    syncHeight();
  }, [syncHeight, value]);

  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form || typeof ResizeObserver === "undefined") return;
    let width = form.clientWidth;
    const observer = new ResizeObserver(() => {
      if (form.clientWidth === width) return;
      width = form.clientWidth;
      syncHeight();
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, [syncHeight]);

  useEffect(() => {
    if (wasPendingRef.current && !pending && !disabled && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      const active = document.activeElement;
      if (!active || active === document.body || formRef.current?.contains(active)) {
        ref.current?.focus({ preventScroll: true });
      }
    }
    wasPendingRef.current = pending;
  }, [pending, disabled, ref]);

  const canSubmit = !disabled && !pending && (hasAttachment || value.trim().length >= minLength) && value.length <= maxLength;

  const submit = () => {
    if (canSubmit) {
      restoreFocusRef.current = true;
      ref.current?.focus({ preventScroll: true });
      onSend();
    }
  };

  const handleShellMouseDown = (event: React.MouseEvent<HTMLFormElement>) => {
    if (disabled) return;
    const target = event.target as HTMLElement | null;
    if (!target || target === ref.current) return;
    if (target.closest("button, a, input, select, textarea, [role='button'], .project-chat-compose-header")) {
      return;
    }
    event.preventDefault();
    ref.current?.focus({ preventScroll: true });
  };

  return (
    <div
      className="project-chat-compose"
      data-control-family="chat-composer"
      data-slot="root"
      data-composer="hybrid"
      data-draft={value.length > 0 ? "true" : undefined}
    >
      <form
        ref={formRef}
        data-slot="shell"
        aria-busy={pending}
        onMouseDown={handleShellMouseDown}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {preview && (
          <div className="project-chat-compose-header" data-slot="header">
            {preview}
          </div>
        )}
        <textarea
          ref={ref}
          data-slot="textarea"
          value={value}
          onChange={(event) => {
            if (!pending) onChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter"
              && !event.shiftKey
              && !event.nativeEvent.isComposing
              && event.keyCode !== 229
              && !window.matchMedia?.("(pointer: coarse)").matches
            ) {
              event.preventDefault();
              submit();
            }
          }}
          maxLength={maxLength}
          rows={1}
          aria-label={label}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={pending}
          aria-disabled={disabled || pending}
        />
        <div className="project-chat-compose-toolbar" data-slot="toolbar">
          <div className="project-chat-compose-tools" data-slot="tools">
            {leading}
            {keyboardHint && <span className="project-chat-keyboard-hint">{keyboardHint}</span>}
            {mobileHint && <span className="project-chat-mobile-hint">{mobileHint}</span>}
          </div>
          <div className="project-chat-send-actions">
            {showCharCount && <small>{value.length}/{maxLength}</small>}
            <Button
              type="submit"
              size="sm"
              className="cui-chat-submit-btn"
              data-slot="submit"
              disabled={!canSubmit}
            >
              {pending ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp size={14} aria-hidden="true" />
              )}
              <span>{sendLabel}</span>
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

export const ChatComposer = ProjectChatComposer;
