import type { ReactNode } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Right-aligned action area (buttons, links). */
  actions?: ReactNode;
  /** Small label above the title (scope, section, breadcrumb-like context). */
  eyebrow?: ReactNode;
  /** Rich lede under the title; rendered instead of `description` when given. */
  lede?: ReactNode;
  /** Facet / filter pills row under the lede. */
  facets?: ReactNode;
  className?: string;
}

/**
 * Standard page header, open on the page ground (no box): optional eyebrow,
 * Inter Tight title, lede, then facet pills. String props go through `t()`.
 */
export function PageHeader({ title, description, actions, eyebrow, lede, facets, className }: PageHeaderProps) {
  const { t } = useI18n();

  return (
    <div className={cn("mb-6 flex min-w-0 flex-col gap-4 pt-1 sm:mb-7", className)}>
      <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-2">
          {eyebrow ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
              {typeof eyebrow === "string" ? t(eyebrow) : eyebrow}
            </div>
          ) : null}
          <h1 className="break-words font-display text-[1.625rem] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground sm:text-[2rem]">{t(title)}</h1>
          {lede ? (
            <div className="max-w-3xl text-[0.9375rem] leading-relaxed text-foreground-2">{lede}</div>
          ) : description ? (
            <p className="max-w-3xl text-[0.9375rem] leading-relaxed text-muted-foreground">{t(description)}</p>
          ) : null}
        </div>
        {actions && <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-shrink-0 [&>*]:min-w-0 max-sm:[&>*]:flex-1">{actions}</div>}
      </div>
      {facets ? <div className="flex min-w-0 flex-wrap items-center gap-2">{facets}</div> : null}
    </div>
  );
}
