// UI redesign strings (library). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignLibraryKeys = [
  "Saved items",
  "No items found matching \"{{query}}\".",
  "+{{n}} others",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignLibraryStrings: Record<string, string> = Object.fromEntries(redesignLibraryKeys.map((key) => [key, key]));

export const redesignLibraryViStrings: Record<(typeof redesignLibraryKeys)[number], string> = {
  "Saved items": "Mục đã lưu",
  "No items found matching \"{{query}}\".": "Không tìm thấy mục nào khớp với \"{{query}}\".",
  "+{{n}} others": "+{{n}} người khác",
};
