import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { AcademicProfile } from "@trend/shared-types";
import { ArrowLeft, Eye, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageSkeleton, SectionErrorState } from "@/components/loading";
import { useCurrentUser } from "@/features/auth";
import {
  AcademicProfileView,
  useAcademicProfile,
  usePublicAcademicProfile,
  usePublicAcademicProfileByHandle,
} from "@/features/academic-profile";
import type { EditSection } from "@/features/academic-profile/components/academic-profile-inline-editor";
import {
  resolveAcademicProfilePath,
  resolveProfileEditSection,
} from "@/features/academic-profile/utils/profile-route";
import { useI18n } from "@/i18n";

export function PublicAcademicProfilePage() {
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userId = "", handle = "" } = useParams();
  const queryClient = useQueryClient();
  const { data: currentUserData } = useCurrentUser();
  const currentUserId = currentUserData?.user?.id;
  const preview = searchParams.get("preview") === "public" ? "public" : undefined;

  const cachedOwnProfile = currentUserId
    ? queryClient.getQueryData<AcademicProfile>(["academic-profile", "me"])
    : undefined;
  const isOwnerById = Boolean(!handle && currentUserId && userId && userId === currentUserId);
  const isOwnerByCachedHandle = Boolean(
    handle &&
    currentUserId &&
    cachedOwnProfile &&
    cachedOwnProfile.userId === currentUserId &&
    cachedOwnProfile.publicHandle?.toLowerCase() === handle.toLowerCase(),
  );
  const byId = usePublicAcademicProfile(handle || (isOwnerById && !preview) ? "" : userId, preview);
  const byHandle = usePublicAcademicProfileByHandle(isOwnerByCachedHandle && !preview ? "" : handle, preview);
  const publicQuery = handle ? byHandle : byId;

  const isOwnerByHandle = Boolean(
    isOwnerByCachedHandle ||
    (handle && currentUserId && byHandle.data?.userId && byHandle.data.userId === currentUserId),
  );
  const isOwnEditableView = Boolean(!preview && (isOwnerById || isOwnerByHandle));
  const ownProfileQuery = useAcademicProfile(isOwnEditableView);

  const editingSection = resolveProfileEditSection(searchParams.get("edit"));
  const setEditing = (section: EditSection | null) =>
    setSearchParams(
      current => {
        const next = new URLSearchParams(current);
        if (section) next.set("edit", section);
        else next.delete("edit");
        return next;
      },
      { replace: true },
    );

  useEffect(() => {
    if (!isOwnEditableView || !ownProfileQuery.data) return;
    const canonicalPath = resolveAcademicProfilePath(ownProfileQuery.data);
    if (location.pathname !== canonicalPath) {
      navigate(`${canonicalPath}${location.search}${location.hash}`, { replace: true });
    }
  }, [isOwnEditableView, ownProfileQuery.data, location.pathname, location.search, location.hash, navigate]);

  if (isOwnEditableView) {
    if (ownProfileQuery.isLoading) {
      return (
        <main>
          <PageSkeleton variant="profile" label={t("loading.profile")} />
        </main>
      );
    }
    if (ownProfileQuery.error || !ownProfileQuery.data) {
      return (
        <main className="mx-auto max-w-2xl px-4 py-12">
          <SectionErrorState
            error={ownProfileQuery.error}
            title={t("Academic profile unavailable")}
            onRetry={() => void ownProfileQuery.refetch()}
            retrying={ownProfileQuery.isFetching}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/settings/profile">{t("Account settings")}</Link>
              </Button>
            }
          />
        </main>
      );
    }
    return (
      <AcademicProfileView
        profile={ownProfileQuery.data}
        editableProfile={ownProfileQuery.data}
        editingSection={editingSection}
        onEdit={setEditing}
        onCloseEdit={() => setEditing(null)}
      />
    );
  }

  const { data: profile, isLoading, error } = publicQuery;

  if (isLoading) {
    return (
      <main>
        <PageSkeleton variant="profile" label={t("loading.profile")} />
      </main>
    );
  }
  if (error || !profile) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <SectionErrorState
          error={error}
          title={t("Academic profile unavailable")}
          description={t("profileRedesign.publicUnavailableHint")}
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/communities">{t("Explore academic communities")}</Link>
            </Button>
          }
        />
      </main>
    );
  }

  const forumProfileBase = resolveAcademicProfilePath(profile);

  if (profile.publicHandle && !userId && location.pathname !== forumProfileBase) {
    return <Navigate to={`${forumProfileBase}${location.search}${location.hash}`} replace />;
  }

  const backParams = new URLSearchParams(searchParams);
  backParams.delete("preview");
  const backSearch = backParams.toString();
  const backToMyProfilePath = backSearch ? `${forumProfileBase}?${backSearch}` : forumProfileBase;

  return (
    <div data-no-i18n>
      {profile.ownerPublicPreview || profile.previewNotice ? (
        <div className="border-b border-border bg-muted/40">
          <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
            <div className="flex items-center gap-2 text-foreground">
              {profile.previewNotice ? (
                <Lock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              )}
              <span>
                {profile.previewNotice === "PRIVATE"
                  ? t("profileRedesign.previewPrivateNotice")
                  : profile.previewNotice === "MEMBERS_ONLY"
                    ? t("profileRedesign.previewMembersNotice")
                    : t("profileRedesign.previewPublicBanner")}
              </span>
            </div>
            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <Link to={backToMyProfilePath}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("profileRedesign.backToMyProfile")}</span>
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      {!profile.previewNotice && <nav
        className="mx-auto flex max-w-[1160px] flex-wrap justify-end gap-2 px-4 pt-4 sm:px-6 lg:px-8"
        aria-label={t("Member profile navigation")}
      >
        <Button asChild variant="ghost" size="sm">
          <Link to={`${forumProfileBase}/summary`}>{t("Forum summary")}</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to={`${forumProfileBase}/activity`}>{t("Forum activity")}</Link>
        </Button>
      </nav>}
      {!profile.previewNotice && <AcademicProfileView profile={profile} />}
    </div>
  );
}
