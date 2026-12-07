import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/i18n";

interface DataMethodSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Data Scope content (the old "dataset" tab), or a loading / error state while the overview loads. */
  children: ReactNode;
}

/** "Data & method": the data scope, filters and sources behind the trend figures, opened from the page header. */
export function DataMethodSheet({ open, onOpenChange, children }: DataMethodSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent closeLabel={t("Trends data method close")} className="gap-4 p-5 sm:max-w-4xl" data-testid="data-method-sheet">
        <div className="pr-10">
          <SheetTitle>{t("Trends data method")}</SheetTitle>
          <SheetDescription className="mt-1 text-sm text-foreground-2">{t("Trends data method description")}</SheetDescription>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
