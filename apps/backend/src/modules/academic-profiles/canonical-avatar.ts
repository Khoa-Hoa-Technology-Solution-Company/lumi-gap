import type { Prisma } from "../../generated/prisma/client.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";

export type AvatarProfileFields = {
  userId: string;
  avatarStorageKey: string | null;
  avatarUpdatedAt: Date | null;
  profileVisibility?: string | null;
};

export type AvatarUserFields = {
  id: string;
  legacyMongoId?: string | null;
  avatarUrl: string | null;
};

export type CanonicalAvatarOptions = {
  viewerId?: string | null;
  /** True when the request is known to be from a signed-in user even if their specific ID is not threaded down. */
  authenticatedViewer?: boolean;
  isSelf?: boolean;
};

/**
 * Resolve a user's canonical avatar URL, preferring their uploaded AcademicProfile
 * avatar when visible to the viewer and falling back to `user.avatarUrl` (e.g. Google OAuth).
 *
 * Visibility rules mirror `academicProfileAvatarService.publicLocation` and `forum.service.ts`:
 * - Self always sees their uploaded academic avatar.
 * - `PUBLIC` profiles are visible to all viewers.
 * - `MEMBERS_ONLY` profiles are visible to authenticated viewers.
 * - `PRIVATE` profiles hide the uploaded academic avatar from other viewers (`undefined`).
 */
export function resolveCanonicalAvatarUrl(
  user: AvatarUserFields,
  profile?: Pick<AvatarProfileFields, "avatarStorageKey" | "avatarUpdatedAt" | "profileVisibility"> | null,
  options?: CanonicalAvatarOptions,
): string | undefined {
  const publicId = publicDatabaseId({ id: user.id, legacyMongoId: user.legacyMongoId ?? null });
  if (profile?.avatarStorageKey) {
    const viewerId = options?.viewerId ?? undefined;
    const isSelf = options?.isSelf === true || (Boolean(viewerId) && (viewerId === user.id || viewerId === publicId));
    const isAuthenticated = options?.authenticatedViewer === true || Boolean(viewerId);
    const visibility = profile.profileVisibility ?? "PUBLIC";
    const canView = isSelf || visibility === "PUBLIC" || (visibility === "MEMBERS_ONLY" && isAuthenticated);
    if (!canView) return undefined;
    const version = profile.avatarUpdatedAt?.getTime() ?? 1;
    return `/academic-profiles/${encodeURIComponent(publicId)}/avatar?v=${version}`;
  }
  return user.avatarUrl ?? undefined;
}

type AcademicProfileReader = {
  academicProfile?: {
    findMany?: (args: {
      where: { userId: { in: string[] } };
      select: { userId: true; avatarStorageKey: true; avatarUpdatedAt: true; profileVisibility: true };
    }) => Promise<AvatarProfileFields[]>;
  };
};

/**
 * Batch-resolve canonical avatar URLs for a list of users using a single
 * `academic_profiles` query. Safely falls back to `user.avatarUrl` when a
 * partial Prisma transaction mock in unit tests omits `academicProfile.findMany`.
 */
export async function resolveCanonicalAvatarMap(
  users: readonly AvatarUserFields[],
  options?: CanonicalAvatarOptions & { db?: Pick<Prisma.TransactionClient, "academicProfile"> | AcademicProfileReader },
): Promise<Map<string, string | undefined>> {
  const result = new Map<string, string | undefined>();
  if (!users.length) return result;

  const ids = [...new Set(users.map((user) => user.id))];
  const client = (options?.db ?? getPrisma()) as AcademicProfileReader | undefined;
  const findMany = client?.academicProfile?.findMany;

  let profiles: AvatarProfileFields[] = [];
  if (typeof findMany === "function") {
    try {
      const rows = await findMany({
        where: { userId: { in: ids } },
        select: { userId: true, avatarStorageKey: true, avatarUpdatedAt: true, profileVisibility: true },
      });
      if (Array.isArray(rows)) profiles = rows;
    } catch {
      profiles = [];
    }
  }

  const profileByUser = new Map(profiles.map((profile) => [profile.userId, profile]));
  for (const user of users) {
    result.set(user.id, resolveCanonicalAvatarUrl(user, profileByUser.get(user.id), options));
  }
  return result;
}
