// UI redesign strings (shell). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignShellKeys = [
  "Ctrl K",
  "Ctrl B",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignShellStrings: Record<string, string> = Object.fromEntries(redesignShellKeys.map((key) => [key, key]));

export const redesignShellViStrings: Record<(typeof redesignShellKeys)[number], string> = {
  "Ctrl K": "Ctrl K",
  "Ctrl B": "Ctrl B",
};
