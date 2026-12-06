import { useState, type ReactNode } from "react";
import { useAcademicAvatar } from "@/features/academic-profile/hooks/use-academic-profile";
import { cn } from "@/utils/cn";

export function getUserInitials(name?: string | null, maxChars: 1 | 2 = 2): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (maxChars === 1) return (parts[0]?.charAt(0) || "?").toLocaleUpperCase("vi-VN");
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase("vi-VN");
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toLocaleUpperCase("vi-VN");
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
