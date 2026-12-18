import { useEffect, useRef, useState } from "react";
import { Copy, Quote } from "lucide-react";
import { toast } from "sonner";
import type { Paper } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useI18n } from "@/i18n";
import { buildCitation, type CitationFormat } from "./paper-citation";

const FORMATS: ReadonlyArray<{ value: CitationFormat; label: string }> = [
  { value: "apa", label: "APA" },
  { value: "ieee", label: "IEEE" },
  { value: "bibtex", label: "BibTeX" },
];

export function PaperCitePopover({ paper }: { paper: Paper }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<CitationFormat>("apa");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const text = buildCitation(paper, format, t("Unknown author"));

  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => toast.success(t("Citation copied to clipboard.")),
      () => toast.error(t("Could not copy citation.")),
    );
  };

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="outline"
        data-testid="paper-cite-button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="paper-cite-popover"
        onClick={() => setOpen((current) => !current)}
      >
        <Quote /> {t("Cite")}
      </Button>
      {open && (
        <div
          id="paper-cite-popover"
          role="dialog"
          aria-label={t("Cite this paper")}
          className="absolute left-0 z-50 mt-2 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-3 shadow-lg"
        >
          <Tabs
            items={FORMATS}
            value={format}
            onValueChange={setFormat}
            label={t("Citation format")}
            idBase="paper-cite"
            variant="pill"
          />
          <TabPanel idBase="paper-cite" value={format} className="mt-3">
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-2 p-3 font-mono text-xs leading-relaxed text-foreground-2">
              {text}
            </pre>
          </TabPanel>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{t("Check it again before you submit.")}</span>
            <Button size="sm" onClick={copy}>
              <Copy /> {t("Copy")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
