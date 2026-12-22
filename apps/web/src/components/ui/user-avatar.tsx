import { useState, type ReactNode } from "react";
import { useAcademicAvatar } from "@/features/academic-profile/hooks/use-academic-profile";
import { cn } from "@/utils/cn";

const ACADEMIC_TITLE_PREFIX = /^(?:pgs|gs|ts|ths|cn|ks|bs|dr|prof|assoc|asst|mr|ms|mrs)\.?$/i;

/**
 * Single canonical initials extractor across LumiGap (lecturers, students, admins).
 * Strips parenthetical tags (e.g. `(Demo)`, `(Work Queue Demo)`, `(K18 HCM)`) and
 * academic titles (e.g. `PGS.TS.`, `TS.`, `ThS.`, `Dr.`, `Prof.`), then takes the
 * last two meaningful words' initials (Vietnamese-friendly: `TS. Phạm Bảo Ngọc (Demo)` -> `BN`,
 * `Nguyễn Đình Thanh` -> `ĐT`).
 */
export function getUserInitials(name?: string | null, maxChars: 1 | 2 = 2): string {
  const cleaned = (name ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .trim();
  const rawParts = cleaned
    .split(/\s+/)
    .flatMap(token => token.split("."))
    .filter(Boolean);
  const meaningful = rawParts.filter(part => !ACADEMIC_TITLE_PREFIX.test(part));
  const parts = meaningful.length > 0 ? meaningful : rawParts;
  if (!parts.length) return "?";
  if (maxChars === 1) {
    return (parts[parts.length - 1]?.charAt(0) || parts[0]?.charAt(0) || "?").toLocaleUpperCase("vi-VN");
  }
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase("vi-VN");
  const lastTwo = parts.slice(-2);
  return `${lastTwo[0]![0] ?? ""}${lastTwo[1]![0] ?? ""}`.toLocaleUpperCase("vi-VN") || "?";
}

const AVATAR_TONE_CLASSES = [
  "bg-indigo-500/12 text-indigo-700 border-indigo-500/25 dark:bg-indigo-400/15 dark:text-indigo-200 dark:border-indigo-400/25",
  "bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-200 dark:border-emerald-400/25",
  "bg-amber-500/12 text-amber-800 border-amber-500/25 dark:bg-amber-400/15 dark:text-amber-200 dark:border-amber-400/25",
  "bg-sky-500/12 text-sky-700 border-sky-500/25 dark:bg-sky-400/15 dark:text-sky-200 dark:border-sky-400/25",
  "bg-rose-500/12 text-rose-700 border-rose-500/25 dark:bg-rose-400/15 dark:text-rose-200 dark:border-rose-400/25",
  "bg-purple-500/12 text-purple-700 border-purple-500/25 dark:bg-purple-400/15 dark:text-purple-200 dark:border-purple-400/25",
] as const;

export function getAvatarToneClass(seed?: string | null): string {
  const key = (seed ?? "").trim().toLocaleLowerCase("vi-VN");
  if (!key) return "bg-muted text-foreground border-border";
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  }
  return AVATAR_TONE_CLASSES[Math.abs(hash) % AVATAR_TONE_CLASSES.length] ?? AVATAR_TONE_CLASSES[0];
}

/**
 * Resolved avatar `<img>` that seamlessly handles:
 * - Managed Academic Profile paths (`/academic-profiles/:id/avatar?v=...`) via `useAcademicAvatar`
 * - External OAuth URLs (e.g. Google `lh3.googleusercontent.com`) with `referrerPolicy="no-referrer"`
 * - Automatic fallback (initials, icon, or level badge) while loading or on `onError`,
 *   resetting cleanly whenever `src` changes.
 */
export function AvatarImage({
  src,
  alt = "",
  className = "h-full w-full object-cover",
  fallback,
  loading = "lazy",
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  fallback?: ReactNode;
  loading?: "eager" | "lazy";
}) {
  const resolved = useAcademicAvatar(src ?? undefined);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(resolved && resolved !== failedSrc);

  if (!showImage) return <>{fallback ?? null}</>;
  return (
    <img
      src={resolved!}
      alt={alt}
      className={className}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(resolved ?? null)}
    />
  );
}

export function UserAvatar({
  src,
  name,
  alt = "",
  className,
  imageClassName,
  fallback,
  loading = "lazy",
  ariaHidden = true,
}: {
  src?: string | null;
  name?: string | null;
  alt?: string;
  className?: string;
  imageClassName?: string;
  fallback?: ReactNode;
  loading?: "eager" | "lazy";
  ariaHidden?: boolean;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted font-semibold text-foreground select-none",
        className,
      )}
      aria-hidden={ariaHidden || undefined}
    >
      <AvatarImage
        src={src}
        alt={alt}
        loading={loading}
        className={cn("h-full w-full object-cover", imageClassName)}
        fallback={fallback ?? getUserInitials(name)}
      />
    </span>
  );
}
