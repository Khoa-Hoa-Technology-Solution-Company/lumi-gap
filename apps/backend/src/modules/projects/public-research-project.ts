import { z } from "zod";
import { creditRoles, type ProfilePortfolioProject, type PublicProjectSettings, type PublicResearchProject, type ResearchOutputItem, type ResearchPublicationType, type ResearchPortfolioPublication, type PublicationAttemptItem } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import type { Project } from "../../generated/prisma/client.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { jsonSnapshot, type WorkspaceContext } from "./workspace-access.js";
import { normalizeResearchDoi, reconstructOutputs, validateSafeExternalUrl } from "./research-output.service.js";
import { reconstructPublicationAttempts } from "./research-publication-outcome.service.js";

type Db = WorkspaceContext["tx"];
export const publicProjectSettingsEvent = "PROJECT_PUBLIC_PRESENTATION_UPDATED";
export const publicParticipationEvent = "PROJECT_PUBLIC_PARTICIPATION_UPDATED";
const publicationDate = z.string().date().optional();
const lines = (length: number) => z.array(z.string().trim().min(1).max(length)).max(10);
export const publicProjectSettingsSchema = z.object({
  keywords: lines(80),
  objectives: lines(300),
  questions: lines(300),
  outcomes: z.string().trim().max(2000),
  showTeamCounts: z.boolean(),
  outputs: z.array(z.object({
    id: z.string().uuid(), versionId: z.string().uuid(),
    exposure: z.enum(["METADATA", "LINK"]), description: z.string().trim().max(1000), publishFrom: publicationDate,
  }).strict()).max(50),
  publications: z.array(z.object({ id: z.string().uuid(), version: z.number().int().positive(), publishFrom: publicationDate }).strict()).max(50),
}).strict().refine(value =>
  new Set(value.outputs.map(row => row.id)).size === value.outputs.length &&
  new Set(value.publications.map(row => row.id)).size === value.publications.length, "Select each resource once");

const emptySettings: PublicProjectSettings = {
  keywords: [], objectives: [], questions: [], outcomes: "", showTeamCounts: false, outputs: [], publications: [],
};
type ProjectIdentity = Pick<Project, "id" | "ownerId" | "visibility" | "publicSummary" | "deletedAt" | "status">;
export const isPublicResearchProject = (project: Pick<ProjectIdentity, "visibility" | "publicSummary" | "deletedAt">) => !project.deletedAt &&
  ["PUBLIC", "PUBLIC_SUMMARY"].includes(project.visibility) && Boolean(project.publicSummary?.trim());

export function groupBy<T, K>(items: T[], key: (item: T) => K) {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export function safePublicationUrl(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(validateSafeExternalUrl(value).url);
    // Keep only stable public links. Signed URLs and token-bearing query strings are private.
    if (!url.search && !url.hash && !/^\/(?:api\/|private\/|uploads\/)/i.test(url.pathname) &&
      !/(?:^|\.)r2\.cloudflarestorage\.com$/.test(url.hostname)) return url.href;
  } catch { return undefined; }
}

export function canonicalDoi(value?: string | null): string | undefined {
  if (!value) return;
  try { return normalizeResearchDoi(value); } catch { return undefined; }
}

function versionPublicLink(version: ResearchOutputItem["currentVersion"]) {
  if (version.storageKind === "PROJECT_FILE" || version.storageKind === "INTERNAL_REF") return undefined;
  const doi = canonicalDoi(version.doi);
  return safePublicationUrl(version.externalUrl) ?? (doi ? "https://doi.org/" + encodeURI(doi) : undefined);
}

export function isScholarlyPublication(type: ResearchPublicationType) {
  return ["JOURNAL_ARTICLE", "CONFERENCE_PAPER", "WORKSHOP_PAPER", "BOOK_CHAPTER"].includes(type);
}

export const outcomePublicationTypes: Record<string, ResearchPublicationType> = {
  JOURNAL: "JOURNAL_ARTICLE", CONFERENCE: "CONFERENCE_PAPER", WORKSHOP: "WORKSHOP_PAPER", PREPRINT: "PREPRINT",
};

type PublicationCandidate = ResearchPortfolioPublication & { keys?: string[] };
const aliases = (item: PublicationCandidate) => [
  item.id, ...(item.doi ? ["doi:" + item.doi] : []), ...(item.keys ?? []),
];
export function canonicalPublications(items: PublicationCandidate[]): ResearchPortfolioPublication[] {
  const representatives = new Map<string, PublicationCandidate & { reportedTypes: ResearchPublicationType[] }>();
  const identifiers = new Map<string, string>();
  for (const item of items) {
    let matchingIds = new Set(aliases(item).map(key => identifiers.get(key)).filter(id => id !== undefined));
    let matches = [...matchingIds].flatMap(id => representatives.get(id) ?? []);
    if (new Set([item.doi, ...matches.map(row => row.doi)].filter(Boolean)).size > 1) {
      matches = item.doi ? matches.filter(row => row.doi === item.doi) : [];
      matchingIds = new Set(matches.map(row => row.id));
    }
    const group = [item, ...matches];
    const knownTypes = new Set([item.type, ...matches.flatMap(row => row.reportedTypes)].filter(type => type !== "OTHER"));
    const preferred = group.sort((a, b) => Number(b.metadataVerification === "EXTERNAL_METADATA") -
      Number(a.metadataVerification === "EXTERNAL_METADATA") || a.id.localeCompare(b.id))[0]!;
    const keys = [...new Set(group.flatMap(aliases))];
    const { keys: _keys, ...record } = preferred;
    const combined: PublicationCandidate & { reportedTypes: ResearchPublicationType[] } = {
      ...record, keys, reportedTypes: [...knownTypes],
      type: knownTypes.size === 1 ? [...knownTypes][0]! : "OTHER" as const,
      doi: record.doi ?? group.find(row => row.doi)?.doi,
      authorship: group.some(row => row.authorship === "IDENTIFIER_MATCH") ? "IDENTIFIER_MATCH"
        : group.find(row => row.authorship)?.authorship,
      sources: [...new Set(group.flatMap(row => row.sources))],
    };
    for (const id of matchingIds) representatives.delete(id);
    representatives.set(record.id, combined);
    for (const key of keys) {
      const previous = identifiers.get(key);
      if (!previous || matchingIds.has(previous)) identifiers.set(key, record.id);
    }
  }
  return [...representatives.values()].map(({ keys: _keys, reportedTypes: _reportedTypes, ...item }) => item)
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.id.localeCompare(b.id));
}

type PublisherIdentity = { externalDocumentType?: string; externalAuthorOrcids?: string[] };
export type PublicPublicationProof = { projectId: string; snapshotId?: string | null; authorOrcids: readonly string[] };
const publisherTypes: Record<string, ResearchPublicationType> = {
  "journal-article": "JOURNAL_ARTICLE", "proceedings-article": "CONFERENCE_PAPER", "book-chapter": "BOOK_CHAPTER",
  "posted-content": "PREPRINT", dataset: "DATASET", "data-set": "DATASET", software: "RESEARCH_SOFTWARE", report: "TECHNICAL_REPORT",
};

function publicationView(attempt: PublicationAttemptItem, publisher?: PublisherIdentity): ResearchPortfolioPublication | undefined {
  if (attempt.status !== "PUBLISHED" || !attempt.publishedTitle || !attempt.publishedAt) return;
  const doi = canonicalDoi(attempt.doi);
  const href = safePublicationUrl(attempt.publicationUrl) ?? (doi ? "https://doi.org/" + encodeURI(doi) : undefined);
  if (!href) return;
  const external = attempt.verificationState === "EXTERNAL_METADATA";
  return {
    id: "outcome:" + attempt.id, title: attempt.publishedTitle,
    type: publisher?.externalDocumentType && !(publisher.externalDocumentType === "proceedings-article" && attempt.venueType === "WORKSHOP")
      ? publisherTypes[publisher.externalDocumentType] ?? "OTHER"
      : outcomePublicationTypes[attempt.venueType ?? ""] ?? "OTHER",
    year: new Date(attempt.publishedAt).getUTCFullYear() || undefined,
    authors: attempt.publishedAuthors, venue: attempt.venueName, doi, href,
    sources: external && attempt.metadataSource ? ["LUMIGAP", attempt.metadataSource] : ["LUMIGAP"],
    metadataVerification: external ? "EXTERNAL_METADATA" : "SELF_DECLARED",
  };
}

async function resourceEvents(tx: Db, projectIds: string[], resourceIds?: string[]) {
  return tx.researchEvidenceEvent.findMany({
    where: { projectId: { in: projectIds }, resourceKind: { in: ["RESEARCH_OUTPUT", "PUBLICATION_ATTEMPT"] },
      ...(resourceIds ? { resourceId: { in: resourceIds } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

function resourcesForProject(projectId: string, events: Awaited<ReturnType<typeof resourceEvents>>) {
  return {
    outputs: new Map(reconstructOutputs(events.filter(event => event.resourceKind === "RESEARCH_OUTPUT"), new Map()).map(item => [item.id, item])),
    publications: new Map(reconstructPublicationAttempts(projectId, events.filter(event => event.resourceKind === "PUBLICATION_ATTEMPT")).map(item => [item.id, item])),
  };
}

/** Project-wide metrics for subjects who still have workspace membership. */
export async function batchWorkspacePortfolioFacts(
  tx: Db,
  projects: (ProjectIdentity & { ownerId: string })[],
  actorId: string,
) {
  const result = new Map<string, {
    team: NonNullable<PublicResearchProject["teamCounts"]>;
    publications: number;
    outputs: number;
    members: NonNullable<ProfilePortfolioProject["members"]>;
    mentors: NonNullable<ProfilePortfolioProject["mentors"]>;
    preview: NonNullable<ProfilePortfolioProject["projectResultsPreview"]>;
    completedAt?: string;
  }>();
  if (!projects.length) return result;
  const ids = projects.map(row => row.id);
  const completedIds = projects.filter(row => row.status === "COMPLETED").map(row => row.id);
  const [events, members, periods, mentors, completions] = await Promise.all([
    resourceEvents(tx, ids),
    tx.projectMember.findMany({ where: { projectId: { in: ids }, status: { in: ["ACTIVE", "LEFT", "REMOVED"] } },
      select: { projectId: true, userId: true, status: true, role: true } }),
    tx.projectMembershipPeriod.findMany({ where: { projectId: { in: ids }, leftAt: { not: null } }, select: { projectId: true, userId: true } }),
    tx.mentorRelationship.findMany({ where: { projectId: { in: ids }, OR: [{ status: "ACTIVE" }, { endedAt: { not: null } }] },
      select: { projectId: true, mentorUserId: true, status: true } }),
    tx.researchEvidenceEvent.findMany({
      where: { projectId: { in: completedIds }, eventType: "RESEARCH_COMPLETION_RECORDED" },
      select: { projectId: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const byProject = groupBy(events, row => row.projectId);
  const roster = groupBy(members, row => row.projectId);
  const previousMembers = groupBy(periods, row => row.projectId);
  const mentorRoster = groupBy(mentors, row => row.projectId);
  const activePersonIds = [...new Set([
    ...projects.map(row => row.ownerId),
    ...members.filter(row => row.status === "ACTIVE").map(row => row.userId),
    ...mentors.filter(row => row.status === "ACTIVE").map(row => row.mentorUserId),
  ])];
  const [activeUsers, activeProfiles] = activePersonIds.length
    ? await Promise.all([
        tx.user.findMany({
          where: { id: { in: activePersonIds }, isActive: true, accountStatus: "ACTIVE" },
          select: { id: true, legacyMongoId: true, fullName: true },
        }),
        tx.academicProfile.findMany({
          where: { userId: { in: activePersonIds } },
          select: { userId: true, publicHandle: true, profileVisibility: true },
        }),
      ])
    : [[], []];
  const userById = new Map(activeUsers.map(row => [row.id, row]));
  const profileByUserId = new Map(activeProfiles.map(row => [row.userId, row]));
  const personLink = (id: string) => {
    const account = userById.get(id);
    if (!account) return null;
    const profile = profileByUserId.get(id);
    const canOpenProfile = id === actorId || profile?.profileVisibility !== "PRIVATE";
    const href = canOpenProfile
      ? profile?.publicHandle
        ? "/u/" + encodeURIComponent(profile.publicHandle)
        : "/academics/" + publicDatabaseId(account)
      : undefined;
    return { name: account.fullName, ...(href ? { href } : {}) };
  };
  const finishedAt = new Map(completions.map(row => [row.projectId, row.createdAt]));
  for (const project of projects) {
    const projectEvents = byProject.get(project.id) ?? [];
    const { outputs, publications } = resourcesForProject(project.id, projectEvents);
    const publisherEvents = new Map(projectEvents.filter(event => event.eventType === "PUBLICATION_ATTEMPT_RECORDED" ||
      event.eventType === "PUBLICATION_ATTEMPT_UPDATED").map(event => [event.resourceId, event.metadata]));
    const normalized = canonicalPublications([...publications.values()].flatMap(attempt => {
      const record = publicationView(attempt, attempt.verificationState === "EXTERNAL_METADATA"
        ? publisherEvents.get(attempt.id) as PublisherIdentity | undefined : undefined);
      return record ? [record] : [];
    }));
    const memberRows = roster.get(project.id) ?? [];
    const collaborators = new Set(memberRows.filter(row => row.status === "ACTIVE" && row.role === "COLLABORATOR").map(row => row.userId));
    const people = new Set([project.ownerId, ...memberRows.filter(row => row.status === "ACTIVE").map(row => row.userId)]);
    const former = new Set([...(previousMembers.get(project.id) ?? []).map(row => row.userId),
      ...memberRows.filter(row => row.status !== "ACTIVE").map(row => row.userId)]);
    for (const id of people) former.delete(id);
    const mentorRows = (mentorRoster.get(project.id) ?? []).filter(row => !people.has(row.mentorUserId) && !former.has(row.mentorUserId));
    const mentorIds = new Set(mentorRows.filter(row => row.status === "ACTIVE").map(row => row.mentorUserId));
    const formerMentors = new Set(mentorRows.filter(row => row.status !== "ACTIVE" && !mentorIds.has(row.mentorUserId)).map(row => row.mentorUserId));
    const projectOutputs = [...outputs.values()].filter(row => !row.archived && row.provenance !== "EXTERNAL_SOURCE" &&
      (actorId === project.ownerId || row.accessLevel !== "RESTRICTED_METADATA_ONLY"));
    const projectPublications = normalized.filter(row => isScholarlyPublication(row.type));
    result.set(project.id, {
      team: { members: people.size, mentors: mentorIds.size, formerMembers: former.size, formerMentors: formerMentors.size },
      members: [...people].flatMap(id => {
        const person = personLink(id);
        if (!person) return [];
        const role = id === project.ownerId ? "OWNER" as const : collaborators.has(id) ? "COLLABORATOR" as const : "MEMBER" as const;
        return [{ ...person, role }];
      }),
      mentors: [...mentorIds].flatMap(id => {
        const person = personLink(id);
        return person ? [person] : [];
      }),
      outputs: projectOutputs.length,
      publications: projectPublications.length,
      preview: {
        outputs: projectOutputs.slice(0, 2).map(row => row.title),
        publications: projectPublications.slice(0, 2).map(row => row.title),
      },
      completedAt: finishedAt.get(project.id)?.toISOString(),
    });
  }
  return result;
}

export async function writePublicProjectSettings(tx: Db, projectId: string, actorId: string, settings: PublicProjectSettings) {
  const value = publicProjectSettingsSchema.parse(settings);
  const selectedIds = [...value.outputs.map(item => item.id), ...value.publications.map(item => item.id)];
  const [events, previous] = await Promise.all([
    resourceEvents(tx, [projectId], selectedIds),
    tx.researchEvidenceEvent.findFirst({ where: { projectId, eventType: publicProjectSettingsEvent },
      select: { createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
  ]);
  const resources = resourcesForProject(projectId, events);
  for (const selection of value.outputs) {
    const item = resources.outputs.get(selection.id);
    if (!item || item.archived || item.accessLevel === "PROJECT_PRIVATE" ||
      item.currentVersion.versionId !== selection.versionId ||
      (selection.exposure === "LINK" && (item.accessLevel !== "EXTERNAL_PUBLIC" ||
        !versionPublicLink(item.currentVersion)))) {
      throw AppError.badRequest("Choose an eligible current output version from this project");
    }
  }
  for (const selection of value.publications) {
    const attempt = resources.publications.get(selection.id);
    if (!attempt || attempt.version !== selection.version || !publicationView(attempt)) {
      throw AppError.badRequest("Choose a published record from this project");
    }
  }
  // Bind disclosure to the reviewed title as well as the exact output version.
  const outputMetadata = Object.fromEntries(value.outputs.map(selection => {
    const item = resources.outputs.get(selection.id)!;
    return [selection.id, { title: item.title, license: item.license }];
  }));
  await tx.researchEvidenceEvent.create({ data: {
    projectId, actorId, eventType: publicProjectSettingsEvent, resourceKind: "PUBLIC_PRESENTATION",
    resourceId: projectId, metadata: jsonSnapshot({ settings: value, outputMetadata }),
    createdAt: new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1)),
  } });
}

function readSettings(metadata: unknown) {
  const raw = metadata as {
    settings?: unknown;
    outputMetadata?: Record<string, { title: string; license?: string | null }>;
  } | null;
  const parsed = publicProjectSettingsSchema.safeParse(raw?.settings);
  return { settings: parsed.success ? parsed.data : emptySettings, outputMetadata: raw?.outputMetadata ?? {} };
}

export async function readPublicProjectSettings(tx: Db, projectId: string) {
  const row = await tx.researchEvidenceEvent.findFirst({
    where: { projectId, eventType: publicProjectSettingsEvent },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { metadata: true },
  });
  return readSettings(row?.metadata).settings;
}

export async function projectParticipation(tx: Db, projectIds: string[], userId?: string) {
  const rows = await tx.researchEvidenceEvent.findMany({
    where: { projectId: { in: projectIds }, eventType: publicParticipationEvent, ...(userId ? { actorId: userId } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { projectId: true, actorId: true, metadata: true },
  });
  const state = new Map<string, boolean>();
  for (const row of rows) state.set(row.projectId + ":" + row.actorId, (row.metadata as { allowed?: boolean } | null)?.allowed === true);
  return state;
}

export async function confirmedProjectContributions(tx: Db, userId?: string, projectIds?: string[]) {
  const participants = userId
    ? await tx.contributionParticipant.findMany({ where: { userId }, select: { proposalId: true } })
    : undefined;
  const rows = await tx.projectContributionProposal.findMany({
    where: {
      ...(projectIds ? { projectId: { in: projectIds } } : {}),
      OR: [
        { source: "LEGACY", status: "CONFIRMED", confirmedAt: { not: null }, confirmedById: { not: null }, ...(userId ? { contributorId: userId } : {}) },
        { source: { not: "LEGACY" }, status: "ACCEPTED", ...(participants ? { id: { in: participants.map(item => item.proposalId) } } : {}) },
      ],
    },
    select: {
      id: true, projectId: true, title: true, description: true, roles: true, category: true, workDate: true,
      confirmedAt: true, confirmedById: true, contributorId: true, proposedById: true, source: true, version: true, evidenceRefs: true,
    },
    orderBy: [{ workDate: "desc" }, { id: "asc" }],
  });
  const modernIds = rows.filter(row => row.source !== "LEGACY").map(row => row.id);
  const [allParticipants, reviews] = await Promise.all([
    tx.contributionParticipant.findMany({ where: { proposalId: { in: modernIds } }, select: { proposalId: true, userId: true, roles: true } }),
    tx.contributionReview.findMany({ where: { proposalId: { in: modernIds }, decision: "ACCEPT" },
      select: { proposalId: true, userId: true, version: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const participantsByProposal = groupBy(allParticipants, row => row.proposalId);
  const reviewsByProposal = groupBy(reviews, row => row.proposalId);
  return rows.flatMap(row => {
    const legacy = row.source === "LEGACY";
    const named = legacy ? [{ userId: row.contributorId, roles: row.roles }] : participantsByProposal.get(row.id) ?? [];
    const independent = (reviewsByProposal.get(row.id) ?? []).find(review => review.version === row.version &&
      review.userId !== row.proposedById && !named.some(person => person.userId === review.userId));
    const confirmedAt = legacy
      ? row.confirmedById !== row.proposedById ? row.confirmedAt : null
      : independent?.createdAt;
    if (!confirmedAt) return [];
    const refs = Array.isArray(row.evidenceRefs) ? row.evidenceRefs : [];
    const outputVersionIds = refs.flatMap(ref => ref && typeof ref === "object" && !Array.isArray(ref) &&
      ref.kind === "RESEARCH_OUTPUT_VERSION" && typeof ref.id === "string" ? [ref.id] : []);
    const people = named.filter(person => !userId || person.userId === userId).map(person => ({
      userId: person.userId, roles: creditRoles.filter(role => person.roles.includes(role)),
    }));
    return people.length ? [{ ...row, people, confirmedAt, outputVersionIds }] : [];
  });
}

export async function batchPublicProjectResearch(
  tx: Db,
  projects: ProjectIdentity[],
  publicationProofs?: Map<string, PublicPublicationProof>,
) {
  const richIds = projects.filter(project => project.visibility === "PUBLIC" && isPublicResearchProject(project)).map(project => project.id);
  const result = new Map<string, PublicResearchProject>();
  const now = new Date().toISOString().slice(0, 10);
  if (!richIds.length) return result;

  const configEvents = await tx.researchEvidenceEvent.findMany({
    where: { projectId: { in: richIds }, eventType: publicProjectSettingsEvent }, distinct: ["projectId"],
    select: { projectId: true, metadata: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const configByProject = new Map(configEvents.map(row => [row.projectId, readSettings(row.metadata)]));
  const resourceIds = [...new Set([...configByProject.values()].flatMap(({ settings }) => [
    ...settings.outputs.map(row => row.id), ...settings.publications.map(row => row.id),
  ]))];
  const completedIds = projects.filter(project => project.visibility === "PUBLIC" && isPublicResearchProject(project) && project.status === "COMPLETED").map(project => project.id);
  const [events, participation, members, periods, mentors, contributions, completionEvents] = await Promise.all([
    resourceEvents(tx, richIds, resourceIds),
    projectParticipation(tx, richIds),
    tx.projectMember.findMany({ where: { projectId: { in: richIds } }, select: { projectId: true, userId: true, status: true, role: true } }),
    tx.projectMembershipPeriod.findMany({ where: { projectId: { in: richIds }, leftAt: { not: null } }, select: { projectId: true, userId: true } }),
    tx.mentorRelationship.findMany({ where: { projectId: { in: richIds }, status: { in: ["ACTIVE", "ENDED", "COMPLETED", "REVOKED", "TERMINATED"] } },
      select: { projectId: true, mentorUserId: true, status: true } }),
    confirmedProjectContributions(tx, undefined, richIds),
    tx.researchEvidenceEvent.findMany({
      where: { projectId: { in: completedIds }, eventType: "RESEARCH_COMPLETION_RECORDED" },
      select: { projectId: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const users = [...new Set([...projects.map(p => p.ownerId), ...members.map(item => item.userId), ...periods.map(item => item.userId), ...mentors.map(item => item.mentorUserId)])]
    .filter(id => richIds.some(projectId => participation.get(projectId + ":" + id) !== false));
  const [profiles, accounts] = await Promise.all([
    tx.academicProfile.findMany({ where: { userId: { in: users }, profileVisibility: "PUBLIC" }, select: { userId: true, publicHandle: true, avatarStorageKey: true, avatarUpdatedAt: true, profileVisibility: true } }),
    tx.user.findMany({ where: { id: { in: users }, isActive: true, accountStatus: "ACTIVE" }, select: { id: true, legacyMongoId: true, fullName: true, institution: true, avatarUrl: true } }),
  ]);
  const profileByUser = new Map(profiles.map(row => [row.userId, row]));
  const accountsByUser = new Map(accounts.map(row => [row.id, row]));
  const completionByProject = new Map(completionEvents.map(row => [row.projectId, row.createdAt]));
  const eventGroups = groupBy(events, row => row.projectId);
  const memberGroups = groupBy(members, row => row.projectId);
  const periodGroups = groupBy(periods, row => row.projectId);
  const mentorGroups = groupBy(mentors, row => row.projectId);
  const contributionGroups = groupBy(contributions, row => row.projectId);

  for (const project of projects) {
    if (project.visibility !== "PUBLIC" || !isPublicResearchProject(project)) continue;
    const { settings, outputMetadata } = configByProject.get(project.id) ?? { settings: emptySettings, outputMetadata: {} };
    const memberRows = memberGroups.get(project.id) ?? [];
    const active = new Set([project.ownerId, ...memberRows.filter(row => row.status === "ACTIVE").map(row => row.userId)]);
    const historical = new Set([...(periodGroups.get(project.id) ?? []).map(row => row.userId),
      ...memberRows.filter(row => row.status === "REMOVED" || row.status === "LEFT").map(row => row.userId)]);
    const mentorRows = mentorGroups.get(project.id) ?? [];
    const activeMentors = new Set(mentorRows.filter(row => row.status === "ACTIVE").map(row => row.mentorUserId));
    const formerMentors = new Set(mentorRows.filter(row => row.status !== "ACTIVE" && !activeMentors.has(row.mentorUserId)).map(row => row.mentorUserId));
    for (const id of active) historical.delete(id);
    for (const id of [...active, ...historical]) {
      activeMentors.delete(id);
      formerMentors.delete(id);
    }
    const credit = new Map<string, Set<string>>();
    const records = contributionGroups.get(project.id) ?? [];
    for (const record of records) {
      for (const person of record.people) {
        const roles = credit.get(person.userId) ?? new Set<string>();
        for (const role of person.roles) roles.add(role);
        credit.set(person.userId, roles);
      }
    }
    type TeamMember = PublicResearchProject["team"][number];
    const teamById = new Map<string, TeamMember>();
    const collaborators = new Set(memberRows.filter(row => row.role === "COLLABORATOR").map(row => row.userId));
    function addPeople(ids: Set<string>, role: TeamMember["role"]) {
      for (const id of ids) {
        if (participation.get(project.id + ":" + id) === false) continue;
        const profile = profileByUser.get(id);
        const account = accountsByUser.get(id);
        if (!profile || !account) continue;
        const institution = account.institution?.trim() || undefined;
        teamById.set(id, {
          name: account.fullName, role: id === project.ownerId ? "OWNER" : role === "MEMBER" && collaborators.has(id) ? "COLLABORATOR" : role,
          href: profile.publicHandle ? "/u/" + encodeURIComponent(profile.publicHandle) : "/academics/" + publicDatabaseId(account),
          avatarUrl: resolveCanonicalAvatarUrl({ ...account, avatarUrl: null }, profile),
          ...(institution ? { institution } : {}),
          creditRoles: [...(credit.get(id) ?? [])],
        });
      }
    }
    addPeople(active, "MEMBER");
    addPeople(historical, "FORMER_MEMBER");
    addPeople(activeMentors, "MENTOR");
    addPeople(formerMentors, "FORMER_MENTOR");

    const projectEvents = eventGroups.get(project.id) ?? [];
    const { outputs, publications } = resourcesForProject(project.id, projectEvents);
    const latestPublicationEvent = new Map(projectEvents.filter(event =>
      event.eventType === "PUBLICATION_ATTEMPT_RECORDED" || event.eventType === "PUBLICATION_ATTEMPT_UPDATED"
    ).map(event => [event.resourceId, event]));
    const contributorsByVersion = new Map<string, Map<string, { name: string; href: string }>>();
    for (const record of records) {
      for (const versionId of record.outputVersionIds) {
        const contributors = contributorsByVersion.get(versionId) ?? new Map<string, { name: string; href: string }>();
        for (const person of record.people) {
          const member = teamById.get(person.userId);
          if (member) contributors.set(person.userId, { name: member.name, href: member.href });
        }
        contributorsByVersion.set(versionId, contributors);
      }
    }
    result.set(project.id, {
      completedAt: completionByProject.get(project.id)?.toISOString(),
      keywords: settings.keywords, objectives: settings.objectives, questions: settings.questions, outcomes: settings.outcomes,
      teamCounts: settings.showTeamCounts ? { members: active.size, formerMembers: historical.size, mentors: activeMentors.size, formerMentors: formerMentors.size } : undefined,
      team: [...teamById.values()],
      outputs: settings.outputs.flatMap(selection => {
        if (selection.publishFrom && selection.publishFrom > now) return [];
        const item = outputs.get(selection.id);
        const version = item?.currentVersion;
        if (!item || !version || item.archived || item.accessLevel === "PROJECT_PRIVATE" || version.versionId !== selection.versionId ||
          outputMetadata[item.id]?.title !== item.title) return [];
        const href = selection.exposure === "LINK" && item.accessLevel === "EXTERNAL_PUBLIC" ? versionPublicLink(version) : undefined;
        return [{
          id: item.id, versionId: version.versionId, kind: item.kind, title: item.title, provenance: item.provenance,
          description: selection.description || undefined, versionLabel: version.versionLabel, exposure: href ? "LINK" : "METADATA",
          ...(href ? { href, storageKind: version.storageKind, doi: canonicalDoi(version.doi), commitSha: version.githubRepo?.commitSha, license: outputMetadata[item.id]?.license === item.license ? item.license ?? undefined : undefined } : {}),
          contributors: item.provenance === "EXTERNAL_SOURCE" ? [] : [...(contributorsByVersion.get(version.versionId)?.values() ?? [])],
        }];
      }),
      publications: canonicalPublications(settings.publications.flatMap(selection => {
        if (selection.publishFrom && selection.publishFrom > now) return [];
        const item = publications.get(selection.id);
        const publisher = item?.verificationState === "EXTERNAL_METADATA"
          ? latestPublicationEvent.get(selection.id)?.metadata as PublisherIdentity | undefined
          : undefined;
        const view = item && item.version === selection.version ? publicationView(item, publisher) : undefined;
        if (view && item && Array.isArray(publisher?.externalAuthorOrcids)) {
          publicationProofs?.set(view.id, { projectId: project.id, snapshotId: item.snapshotId, authorOrcids: publisher.externalAuthorOrcids });
        }
        return view ? [view] : [];
      })),
    });
  }
  return result;
}

export async function batchPortfolioOutputResources(tx: Db, projectIds: string[], versionIds: string[]) {
  if (!projectIds.length || !versionIds.length) return new Map<string, ResearchOutputItem[]>();
  const references = await tx.researchEvidenceEvent.findMany({
    where: { projectId: { in: projectIds }, resourceKind: "RESEARCH_OUTPUT",
      OR: [{ currentVersionRef: { in: versionIds } }, { id: { in: versionIds.filter(id => z.string().uuid().safeParse(id).success) } }] },
    select: { resourceId: true },
  });
  const ids = [...new Set(references.flatMap(row => row.resourceId ?? []))];
  return new Map([...groupBy(await resourceEvents(tx, projectIds, ids), row => row.projectId)]
    .map(([projectId, events]) => [projectId, [...resourcesForProject(projectId, events).outputs.values()]]));
}
