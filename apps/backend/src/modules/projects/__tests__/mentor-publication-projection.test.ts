import { describe, expect, it } from "vitest";
import type { PublicationAttemptItem } from "@trend/shared-types";
import { projectMentorPublicationStatuses } from "../mentor-access.service.js";

function makeAttempt(overrides: Partial<PublicationAttemptItem>): PublicationAttemptItem {
  return {
    id: "att-1",
    projectId: "proj-1",
    manuscriptId: "ms-1",
    snapshotId: "snap-1",
    venueName: "IEEE Access",
    venueType: "JOURNAL",
    status: "SUBMITTED",
    submittedAt: "2026-12-01",
    externalSubmissionId: "SUB-SECRET-99",
    externalUrl: "https://mc.manuscriptcentral.com/private-portal",
    publisherFeedback: "Private reviewer comment that must never leak",
    revisionDeadline: "2027-01-15",
    doi: "10.1109/ACCESS.2026.12345",
    publicationUrl: "https://ieeexplore.ieee.org/document/12345",
    publishedAt: "2026-12-20",
    publishedTitle: "A Paper",
    publishedAuthors: ["Author A"],
    evidenceVersionIds: ["ev-1"],
    verificationLevel: "SELF_DECLARED",
    version: 1,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-20T00:00:00Z",
    events: [],
    ...overrides,
  };
}

describe("projectMentorPublicationStatuses", () => {
  it("projects venue, manuscript title, delegate, milestone dates, and published DOI while stripping private portal and feedback fields", () => {
    const projected = projectMentorPublicationStatuses(
      [
        makeAttempt({ id: "draft", status: "NOT_SUBMITTED", venueName: "Hidden Draft" }),
        makeAttempt({ id: "withdrawn", status: "WITHDRAWN", venueName: "Withdrawn Venue" }),
        makeAttempt({
          id: "rev",
          status: "REVISION_REQUESTED",
          venueName: "ICML 2026",
          venueType: "CONFERENCE",
          manuscriptId: "ms-1",
          correspondingAuthorId: "u-1",
          revisionDeadline: "2027-01-15",
        }),
        makeAttempt({
          id: "acc",
          status: "ACCEPTED",
          venueName: "SIGIR 2026",
          venueType: "CONFERENCE",
          manuscriptId: "ms-1",
          acceptedAt: "2026-12-18",
        }),
        makeAttempt({
          id: "pub",
          status: "PUBLISHED",
          venueName: "IEEE Access",
          venueType: "JOURNAL",
          publishedTitle: "Published Paper Title",
          correspondingAuthorId: "u-1",
        }),
      ],
      {
        manuscriptTitleById: new Map([["ms-1", "Draft Manuscript Name"]]),
        personNameById: new Map([["u-1", "Nguyễn Đình Thanh"]]),
      },
    );

    expect(projected).toHaveLength(3);
    expect(projected[0]).toEqual({
      id: "rev",
      venueName: "ICML 2026",
      venueType: "CONFERENCE",
      status: "REVISION_REQUESTED",
      manuscriptTitle: "Draft Manuscript Name",
      correspondingAuthorName: "Nguyễn Đình Thanh",
      submittedAt: "2026-12-01",
      revisionDeadline: "2027-01-15",
    });
    expect(projected[0]).not.toHaveProperty("doi");
    expect(projected[0]).not.toHaveProperty("externalSubmissionId");
    expect(projected[0]).not.toHaveProperty("externalUrl");
    expect(projected[0]).not.toHaveProperty("publisherFeedback");

    expect(projected[1]).toEqual({
      id: "acc",
      venueName: "SIGIR 2026",
      venueType: "CONFERENCE",
      status: "ACCEPTED",
      manuscriptTitle: "Draft Manuscript Name",
      submittedAt: "2026-12-01",
      acceptedAt: "2026-12-18",
    });

    expect(projected[2]).toEqual({
      id: "pub",
      venueName: "IEEE Access",
      venueType: "JOURNAL",
      status: "PUBLISHED",
      manuscriptTitle: "Published Paper Title",
      correspondingAuthorName: "Nguyễn Đình Thanh",
      submittedAt: "2026-12-01",
      publishedAt: "2026-12-20",
      doi: "10.1109/ACCESS.2026.12345",
      publicationUrl: "https://ieeexplore.ieee.org/document/12345",
    });
    expect(projected[2]).not.toHaveProperty("externalSubmissionId");
    expect(projected[2]).not.toHaveProperty("publisherFeedback");
  });
});
