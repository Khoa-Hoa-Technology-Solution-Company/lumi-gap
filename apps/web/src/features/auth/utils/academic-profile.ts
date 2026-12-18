import type { User } from "@trend/shared-types";

/** All users (including admins) must complete academic onboarding to have a valid profile. */
export function requiresAcademicProfile(user: User | null | undefined): boolean {
  return !user?.onboarding?.completed;
}
