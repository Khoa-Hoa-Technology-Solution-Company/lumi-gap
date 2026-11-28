import * as React from "react";

import { cn } from "@/utils/cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Accessible name for the group, e.g. "Time range". */
  "aria-label": string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * iOS-style segmented control: a glass track with a "lens" that slides to the
 * selected segment on a spring. Implemented as a radio group (one tab stop,
 * arrow keys move the selection) so it works for filters and view switches.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  size = "md",
  className,
  ...aria
}: SegmentedControlProps<T>) {
  const track = React.useRef<HTMLDivElement>(null);
  const buttons = React.useRef(new Map<T, HTMLButtonElement>());
  const [lens, setLens] = React.useState<{ left: number; width: number } | null>(null);

  const measure = React.useCallback(() => {
    const button = buttons.current.get(value);
    setLens(button ? { left: button.offsetLeft, width: button.offsetWidth } : null);
  }, [value]);

  React.useLayoutEffect(() => {
    measure();
    const element = track.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, options]);

  const enabled = options.filter((option) => !option.disabled);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const edge = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled[enabled.length - 1] : undefined;
    if (!step && !edge) return;
    event.preventDefault();
    const index = enabled.findIndex((option) => option.value === value);
    const next = edge ?? enabled[(index + (step ?? 0) + enabled.length) % enabled.length];
    if (!next) return;
    onValueChange(next.value);
    buttons.current.get(next.value)?.focus();
  }

  return (
    <div
      ref={track}
      role="radiogroup"
      aria-label={aria["aria-label"]}
      onKeyDown={onKeyDown}
      className={cn("relative inline-flex max-w-full items-center gap-0.5 rounded-pill bg-foreground/[0.06] p-1 dark:bg-white/[0.08]", className)}
    >
      {lens ? (
        <span
          aria-hidden="true"
          data-testid="segmented-lens"
          className="absolute inset-y-1 left-0 rounded-pill bg-[hsl(var(--glass-bg-strong))] shadow-[0_4px_14px_-4px_rgb(15_23_42/0.3),inset_0_1px_0_hsl(var(--glass-highlight))] transition-[transform,width] duration-slow ease-spring motion-reduce:transition-none dark:bg-white/15"
          style={{ width: lens.width, transform: `translateX(${lens.left}px)` }}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              if (node) buttons.current.set(option.value, node);
              else buttons.current.delete(option.value);
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-pill font-semibold transition-colors duration-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
              size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm sm:h-9",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
