import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Teach tailwind-merge the LumiGlass tokens from tailwind.config.js, so that a
 * caller's `rounded-md` or `shadow-none` still overrides a component default of
 * `rounded-pill` or `shadow-glass` instead of both classes surviving.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      borderRadius: ["pill"],
    },
    classGroups: {
      shadow: [{ shadow: ["glass", "float"] }],
      duration: [{ duration: ["fast", "base", "slow", "page"] }],
      ease: [{ ease: ["spring", "out-soft"] }],
    },
  },
});

/** shadcn-standard className combinator. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
