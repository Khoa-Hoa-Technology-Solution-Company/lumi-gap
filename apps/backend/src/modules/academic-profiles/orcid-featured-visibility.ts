import type { Prisma } from "../../generated/prisma/client.js";

type Work = { profileId: string; source: string; paperId?: string | null; doi?: string | null; title?: string | null };
const doiKey = (value?: string | null) => (value ?? "").trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "");
const titleKey = (value?: string | null) => (value ?? "").trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
/** Keep local/edited featured text for its owner, but never expose stale ORCID-derived mirrors. */
export async function visibleOrcidFeaturedWorks<T extends Work>(db: Prisma.TransactionClient, works: T[], profiles: Array<{ id: string; userId: string }>, ownerViewerId?: string) {
  const users = new Map(profiles.map(profile => [profile.id, profile.userId]));
  const affected = [...new Set(works.filter(work => work.source === "ORCID" && (!ownerViewerId || users.get(work.profileId) !== ownerViewerId)).flatMap(work => users.has(work.profileId) ? [users.get(work.profileId)!] : []))];
  if (!affected.length) return works.filter(work => work.source !== "ORCID" || Boolean(ownerViewerId && users.get(work.profileId) === ownerViewerId));
  const links = await db.academicIdentityLink.findMany({ where: { userId: { in: affected }, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED", profileUrl: { startsWith: "https://orcid.org/" }, visibility: { in: ["PUBLIC", "REGISTERED_USERS"] } }, select: { id: true, userId: true, identifier: true } });
  const records = links.length ? await db.orcidImportedRecord.findMany({ where: { userId: { in: affected }, identityLinkId: { in: links.map(link => link.id) }, environment: "PRODUCTION", recordType: "WORK", withdrawnAt: null, removedByUserAt: null }, select: { userId: true, identityLinkId: true, orcid: true, matchedPaperId: true, doi: true, title: true } }) : [];
  return works.filter(work => {
    if (work.source !== "ORCID" || Boolean(ownerViewerId && users.get(work.profileId) === ownerViewerId)) return true;
    const userId = users.get(work.profileId), link = links.find(item => item.userId === userId);
    return Boolean(link && records.some(record => record.userId === userId && record.identityLinkId === link.id && record.orcid === link.identifier && (
      work.paperId && record.matchedPaperId === work.paperId || doiKey(work.doi) && doiKey(record.doi) === doiKey(work.doi) || titleKey(work.title) && titleKey(record.title) === titleKey(work.title)
    )));
  });
}
