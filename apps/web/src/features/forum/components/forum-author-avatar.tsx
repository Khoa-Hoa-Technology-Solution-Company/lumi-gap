import { useMemo } from "react";
import { BadgeCheck } from "lucide-react";
import { cn } from "@/utils/cn";
import type { ForumAuthorView } from "../api/forum.api";
import { useI18n } from "@/i18n";
import { AvatarImage, getAvatarToneClass, getUserInitials } from "@/components/ui/user-avatar";

interface ForumAuthorAvatarProps {
  author: ForumAuthorView;
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "card";
  showVerifiedBadge?: boolean;
  className?: string;
}

export function getAuthorInitials(name: string): string {
  return getUserInitials(name);
}

const SIZE_CLASSES = {
  xs: "h-6 w-6 text-xs font-medium",
  sm: "h-8 w-8 text-xs font-semibold",
  md: "h-10 w-10 text-sm font-semibold",
  lg: "h-12 w-12 text-base font-bold",
  xl: "h-14 w-14 text-lg font-bold",
  card: "h-24 w-24 text-3xl font-semibold sm:h-32 sm:w-32 sm:text-4xl",
};

const BADGE_SIZES = {
  xs: "h-2.5 w-2.5 -right-0.5 -bottom-0.5",
  sm: "h-3.5 w-3.5 -right-1 -bottom-1",
  md: "h-4 w-4 -right-1 -bottom-1",
  lg: "h-4.5 w-4.5 -right-1 -bottom-1",
  xl: "h-5 w-5 -right-1 -bottom-1",
  card: "h-6 w-6 -right-1 -bottom-1",
};

export function ForumAuthorAvatar({
  author,
  size = "md",
  showVerifiedBadge = false,
  className,
}: ForumAuthorAvatarProps) {
  const { t } = useI18n();
  const initials = useMemo(() => getAuthorInitials(author.fullName), [author.fullName]);
  const color = useMemo(
    () => getAvatarToneClass(author.id || author.fullName),
    [author.id, author.fullName]
  );

  return (
    <div role="img" aria-label={author.fullName} title={author.fullName} className={cn("forum-author-avatar relative inline-flex shrink-0 select-none rounded-full", className)}>
      <div
        className={cn(
          "relative flex items-center justify-center overflow-hidden rounded-full border",
          SIZE_CLASSES[size],
          color
        )}
      >
        <AvatarImage
          src={author.avatarUrl}
          className="h-full w-full object-cover"
          fallback={<span aria-hidden="true" className="leading-none">{initials}</span>}
        />
      </div>

      {showVerifiedBadge && author.fptAffiliationVerified && (
        <span
          className={cn(
            "absolute rounded-full bg-background p-0.5 text-primary shadow-sm",
            BADGE_SIZES[size]
          )}
          title={t("FPT Education affiliation verified")}
        >
          <BadgeCheck className="h-full w-full" />
        </span>
      )}
    </div>
  );
}
