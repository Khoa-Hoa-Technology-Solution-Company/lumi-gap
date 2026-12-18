import { expect, it, vi } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { visibleOrcidFeaturedWorks } from "../orcid-featured-visibility.js";

const profiles = [{ id: "profile", userId: "owner" }];
const mirror = { profileId: "profile", source: "ORCID", title: "Evaluation methods", doi: "https://doi.org/10.1000/EVAL" };
function db(links: unknown[], records: unknown[]) {
  return { academicIdentityLink: { findMany: vi.fn().mockResolvedValue(links) }, orcidImportedRecord: { findMany: vi.fn().mockResolvedValue(records) } } as unknown as Prisma.TransactionClient;
}
it("keeps edited ORCID-derived text for its owner but hides it externally after disconnect", async () => {
  const tx = db([], []);
  expect(await visibleOrcidFeaturedWorks(tx, [mirror], profiles, "owner")).toEqual([mirror]);
  expect(tx.academicIdentityLink.findMany).not.toHaveBeenCalled();
  expect(await visibleOrcidFeaturedWorks(tx, [mirror], profiles)).toEqual([]);
});
it("preserves ordinary self-declared works without querying ORCID", async () => {
  const tx = db([], []), manual = { ...mirror, source: "MANUAL" };
  expect(await visibleOrcidFeaturedWorks(tx, [manual], profiles)).toEqual([manual]);
  expect(tx.academicIdentityLink.findMany).not.toHaveBeenCalled();
});
it("does not expose ORCID mirrors when profile ownership cannot be resolved", async () => {
  const tx = db([], []);
  expect(await visibleOrcidFeaturedWorks(tx, [mirror], [])).toEqual([]);
  expect(await visibleOrcidFeaturedWorks(tx, [mirror], [], "owner")).toEqual([]);
  expect(tx.academicIdentityLink.findMany).not.toHaveBeenCalled();
});
it("exposes only mirrors grounded in the current verified association and original imported records", async () => {
  const link = { id: "link", userId: "owner", identifier: "0000-0002-1825-0097" };
  const record = { userId: "owner", identityLinkId: "link", orcid: link.identifier, doi: "10.1000/eval", title: "Original title", matchedPaperId: null };
  expect(await visibleOrcidFeaturedWorks(db([link], [record]), [mirror], profiles)).toEqual([mirror]);
  expect(await visibleOrcidFeaturedWorks(db([link], [{ ...record, identityLinkId: "old-link" }]), [mirror], profiles)).toEqual([]);
  expect(await visibleOrcidFeaturedWorks(db([link], [{ ...record, orcid: "another-orcid" }]), [mirror], profiles)).toEqual([]);
  expect(await visibleOrcidFeaturedWorks(db([link], [{ ...record, userId: "another-owner" }]), [mirror], profiles)).toEqual([]);
});
