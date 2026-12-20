import { Link, Navigate, useLocation } from "react-router-dom";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { PageSkeleton, SectionErrorState } from "@/components/loading";
import { useCurrentUser } from "@/features/auth";
import { useAcademicProfile } from "@/features/academic-profile";
import { resolveAcademicProfilePath } from "@/features/academic-profile/utils/profile-route";
import { useI18n } from "@/i18n";

export function ProfilePage() {
  const { t } = useI18n();
  const location = useLocation();
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const user = currentUser?.user;
  const hasAcademicProfile = Boolean(user?.primaryPosition || user?.onboarding?.completed);
  const {
    data: profile,
    isLoading: profileLoading,
    isFetching: profileFetching,
    error,
    refetch,
  } = useAcademicProfile(hasAcademicProfile);
  if (userLoading || (hasAcademicProfile && profileLoading)) {
    return (
      <main>
        <PageSkeleton variant="profile" label={t("loading.profile")} />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <SectionErrorState title={t("Unable to load your profile.")} />
      </main>
    );
  }

  if (!hasAcademicProfile) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12">
        <Panel className="p-7">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-foreground">{user.fullName}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("Your account does not have an academic profile yet.")}</p>
          <Button asChild variant="outline" className="mt-5 gap-2">
            <Link to="/settings/profile"><Settings2 className="h-4 w-4" />{t("Account settings")}</Link>
          </Button>
        </Panel>
      </main>
    );
  }

  if (error || !profile) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <SectionErrorState
          error={error}
          title={t("Academic profile unavailable")}
          onRetry={() => void refetch()}
          retrying={profileFetching}
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/settings/profile">{t("Account settings")}</Link>
            </Button>
          }
        />
      </main>
    );
  }

  return <Navigate to={`${resolveAcademicProfilePath(profile)}${location.search}${location.hash}`} replace />;
}
