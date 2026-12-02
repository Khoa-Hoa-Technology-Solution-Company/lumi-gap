import { useEffect, useState } from "react";
import { ChevronDown, Globe, Languages, Loader2 } from "lucide-react";
import type { PaperTranslationCapabilities } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { formatLanguageName } from "@/utils/language";

export interface PaperTranslateMenuProps {
  isSignedIn: boolean;
  capabilities?: PaperTranslationCapabilities;
  language: string;
  onLanguageChange: (language: string) => void;
  showTranslation: boolean;
  hasTranslation: boolean;
  isPending: boolean;
  onTranslate: () => void;
  onToggleTranslation: () => void;
}

export function PaperTranslateMenu({
  isSignedIn,
  capabilities,
  language,
  onLanguageChange,
  showTranslation,
  hasTranslation,
  isPending,
  onTranslate,
  onToggleTranslation,
}: PaperTranslateMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onEscape);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const unavailable = !isSignedIn || capabilities?.enabled !== true;

  return (
    <div className="relative inline-block">
      <Button
        data-testid="paper-translate-menu"
        variant={showTranslation ? "default" : "outline"}
        onClick={(event) => {
          event.stopPropagation();
          if (!open) {
            const triggerLeft = event.currentTarget.getBoundingClientRect().left;
            const menuWidth = Math.min(256, window.innerWidth - 32);
            setOffset(Math.max(16 - triggerLeft, Math.min(0, window.innerWidth - 16 - triggerLeft - menuWidth)));
          }
          setOpen(!open);
        }}
        title={t("Translate this paper")}
        aria-label={t("Translate this paper")}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="paper-translation-menu"
      >
        <Globe />
        <span>{showTranslation ? t("View original") : t("Translate")}</span>
        <ChevronDown className="opacity-60" />
      </Button>

      {open && (
        <div
          id="paper-translation-menu"
          role="dialog"
          aria-label={t("Translate paper")}
          onClick={(event) => event.stopPropagation()}
          style={{ left: offset }}
          className="absolute z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-3.5 text-xs shadow-lg"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Languages className="h-3.5 w-3.5 text-primary" />
              {t("Translate paper")}
            </span>
            {showTranslation && (
              <span className="rounded-pill bg-sage-soft px-2 py-0.5 text-[10px] font-semibold text-sage">{t("Active")}</span>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="action-target-language" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                {t("Target Language")}
              </label>
              <select
                id="action-target-language"
                value={language}
                onChange={(event) => onLanguageChange(event.target.value)}
                className="h-9 w-full cursor-pointer rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-ring/50"
              >
                {(capabilities?.targetLanguages ?? []).map((code) => (
                  <option key={code} value={code}>
                    {formatLanguageName(code)}
                  </option>
                ))}
              </select>
            </div>

            {unavailable ? (
              <Button
                type="button"
                disabled
                size="sm"
                className="w-full"
                title={!isSignedIn ? t("Sign in to translate this paper") : capabilities?.message || t("Translation unavailable in this deployment")}
              >
                {t("Translate")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={isPending}
                onClick={() => {
                  onTranslate();
                  setOpen(false);
                }}
              >
                {isPending ? <Loader2 className="animate-spin" /> : <Languages />}
                {isPending ? t("Translating...") : t("Translate")}
              </Button>
            )}

            {hasTranslation && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  onToggleTranslation();
                  setOpen(false);
                }}
              >
                {showTranslation ? t("View original") : t("Show translation")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
