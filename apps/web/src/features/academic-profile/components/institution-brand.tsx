import { useEffect, useState } from "react";
import { University } from "lucide-react";
import { cn } from "@/utils/cn";
import { resolveInstitutionBrand, type InstitutionRef } from "../utils/institution-branding";

/**
 * Compact institution chip for profile metadata rows: a white logo tile plus the name in a faint
 * brand tint. Hover adds a soft glow, a light sweep and a small logo lift (disabled for reduced
 * motion). The logo is decorative and the chip carries no verification meaning.
 */
export function InstitutionBrand({ name, institution, className }: { name: string; institution?: InstitutionRef; className?: string }) {
  const brand = institution ? resolveInstitutionBrand(institution) : null;
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => setLogoFailed(false), [brand?.logoSrc]);
  const showLogo = Boolean(brand) && !logoFailed;
  return (
    <span
      data-institution-brand={brand?.key ?? "generic"}
      className={cn(
        "group relative inline-flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-2xl border py-0.5 pl-0.5 pr-2.5 align-middle text-[13px] leading-5 transition-[border-color,background-color,box-shadow] duration-300 motion-reduce:transition-none",
        brand ? brand.chipClassName : "border-border/70 bg-muted/40 hover:border-border hover:bg-muted/60",
        className,
      )}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-full -translate-x-full bg-gradient-to-r from-transparent via-white/70 to-transparent opacity-0 transition-[transform,opacity] duration-700 ease-out group-hover:translate-x-full group-hover:opacity-100 motion-reduce:hidden dark:via-white/15" />
      <span className="relative flex h-5 w-8 shrink-0 items-center justify-center rounded-full bg-white shadow-[inset_0_0_0_1px_rgb(15_23_42/0.06)] transition-transform duration-300 ease-out group-hover:scale-110 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-500 motion-reduce:transform-none">
        {showLogo ? (
          <img src={brand!.logoSrc} alt="" loading="lazy" decoding="async" onError={() => setLogoFailed(true)} className="h-auto w-5 max-w-full shrink-0 object-contain" />
        ) : (
          <University className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
        )}
      </span>
      <span className={cn("relative min-w-0 break-words [overflow-wrap:anywhere]", brand ? cn("font-semibold", brand.nameClassName) : "font-medium text-foreground/85")}>{name}</span>
    </span>
  );
}
