import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/utils/cn";

export interface TabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Small count shown after the label. */
  count?: number | string;
  disabled?: boolean;
}

interface TabsProps<T extends string> {
  items: readonly TabItem<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix for tab / panel ids; pair with <TabPanel idBase=... />. */
  idBase: string;
  className?: string;
  /** "line" = underline tabs (default); "pill" = filled pill tabs. */
  variant?: "line" | "pill";
}

export const tabId = (idBase: string, value: string) => `${idBase}-tab-${value}`;
export const tabPanelId = (idBase: string, value: string) => `${idBase}-panel-${value}`;

/**
 * Underlined tab list (WAI-ARIA tabs pattern): roving tabindex, arrow keys,
 * Home / End. Panels are rendered separately with <TabPanel />.
 */
export function Tabs<T extends string>({ items, value, onValueChange, label, idBase, className, variant = "line" }: TabsProps<T>) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const enabled = items.filter((item) => !item.disabled);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = enabled.findIndex((item) => item.value === value);
    let next: TabItem<T> | undefined;
    if (event.key === "ArrowRight") next = enabled[(index + 1) % enabled.length];
    else if (event.key === "ArrowLeft") next = enabled[(index - 1 + enabled.length) % enabled.length];
    else if (event.key === "Home") next = enabled[0];
    else if (event.key === "End") next = enabled[enabled.length - 1];
    if (!next) return;
    event.preventDefault();
    onValueChange(next.value);
    refs.current.get(next.value)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "flex min-w-0 max-w-full items-end overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        variant === "line" ? "gap-5 border-b border-border-strong/70" : "gap-1",
        className,
      )}
    >
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(node) => {
              if (node) refs.current.set(item.value, node);
              else refs.current.delete(item.value);
            }}
            type="button"
            role="tab"
            id={tabId(idBase, item.value)}
            aria-selected={selected}
            aria-controls={tabPanelId(idBase, item.value)}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onValueChange(item.value)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
              variant === "line"
                ? cn("h-10 px-0.5", selected ? "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary" : "text-muted-foreground hover:text-foreground")
                : cn("h-8 rounded-pill px-3", selected ? "bg-foreground text-background" : "text-muted-foreground hover:bg-surface-3 hover:text-foreground"),
            )}
          >
            {item.icon}
            {item.label}
            {item.count !== undefined ? (
              <span className={cn("rounded-pill px-1.5 font-mono text-[11px] leading-5", selected && variant === "pill" ? "bg-background/20" : "bg-surface-3 text-muted-foreground")}>
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

interface TabPanelProps {
  idBase: string;
  value: string;
  children: ReactNode;
  className?: string;
}

export function TabPanel({ idBase, value, children, className }: TabPanelProps) {
  return (
    <div role="tabpanel" id={tabPanelId(idBase, value)} aria-labelledby={tabId(idBase, value)} tabIndex={0} className={cn("focus-visible:outline-none", className)}>
      {children}
    </div>
  );
}
