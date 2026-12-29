import path from "node:path";
import { build, type Plugin } from "vite";

const LOCALES_DIR = path.resolve(__dirname, "src/i18n/locales").replace(/\\/g, "/");
const LOCALES = ["en", "vi", "es", "fr", "de", "pt", "zh", "ja", "ko", "ru", "id"];

type Dictionary = Record<string, string>;

/** Bundles one locale entry in memory and returns the dictionary it exports. */
async function evaluateLocale(locale: string): Promise<Dictionary> {
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: "error",
    publicDir: false,
    build: { ssr: `${LOCALES_DIR}/${locale}.ts`, write: false, minify: false, target: "node20" },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!output || !("output" in output)) throw new Error(`Could not bundle locale ${locale}`);
  const code = output.output[0].code;
  const module = (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)) as Record<string, Dictionary>;
  const dictionary = module[locale];
  if (!dictionary) throw new Error(`Locale ${locale} does not export "${locale}"`);
  return dictionary;
}

/**
 * Production only: replaces each locale entry with the final dictionary as one JSON string.
 *
 * The source files keep the English and Vietnamese strings of a feature side by side, so Rollup shipped both languages
 * to every visitor. Entries that only repeat their key are dropped as well, because `t()` and the DOM translator
 * already fall back to the key. An entry is kept when English gives that key another text, so the English fallback can
 * never replace it. Dev and tests use the source files unchanged.
 */
export function flattenLocales(): Plugin {
  const cache = new Map<string, Promise<Dictionary>>();
  const dictionary = (locale: string) => {
    let pending = cache.get(locale);
    if (!pending) cache.set(locale, (pending = evaluateLocale(locale)));
    return pending;
  };
  return {
    name: "lumigap:flatten-locales",
    apply: "build",
    enforce: "pre",
    async load(id) {
      const file = id.replace(/\\/g, "/").split("?")[0] ?? "";
      const locale = LOCALES.find((code) => file === `${LOCALES_DIR}/${code}.ts`);
      if (!locale) return null;
      const [english, own] = await Promise.all([dictionary("en"), dictionary(locale)]);
      const kept = Object.fromEntries(
        Object.entries(own).filter(([key, value]) => value !== key || (english[key] ?? key) !== key),
      );
      // JSON.parse of a string is also much faster for the browser than evaluating an object literal this large.
      return { code: `export const ${locale} = JSON.parse(${JSON.stringify(JSON.stringify(kept))});`, map: null };
    },
  };
}
