import type { AcademicFeaturedWork, ProfilePortfolio, ProfilePortfolioProject, ResearchPortfolioPublication, ResearchPublicationType, ResearchOutputItem } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import {
  batchPortfolioOutputResources, batchPublicProjectResearch, batchWorkspacePortfolioFacts, canonicalDoi, canonicalPublications, confirmedProjectContributions,
  groupBy, isPublicResearchProject, isScholarlyPublication, projectParticipation, safePublicationUrl, type PublicPublicationProof,
} from "../projects/public-research-project.js";

import { CLOSED_MENTORED_PROJECT_STATUSES, effectiveMaxActiveProjects, readMaxActiveProjects } from "../projects/academic-relationship-access.js";
import { mentorshipHistoryStatuses } from "../projects/mentorship-history.js";

const pageSize = 15;

export function classifyOrcidWork(workType: string | null, isPreprint: boolean): ResearchPublicationType {
  if (isPreprint) return "PREPRINT";
  const types: Record<string, ResearchPublicationType> = {
    "journal-article": "JOURNAL_ARTICLE", "conference-paper": "CONFERENCE_PAPER", "proceedings-article": "CONFERENCE_PAPER",
    "workshop-paper": "WORKSHOP_PAPER", "book-chapter": "BOOK_CHAPTER", preprint: "PREPRINT", "posted-content": "PREPRINT",
    "data-set": "DATASET", dataset: "DATASET", software: "RESEARCH_SOFTWARE", "research-software": "RESEARCH_SOFTWARE",
    report: "TECHNICAL_REPORT", "technical-report": "TECHNICAL_REPORT", manuscript: "UNPUBLISHED_MANUSCRIPT",
    "unpublished-manuscript": "UNPUBLISHED_MANUSCRIPT",
  };
  return types[workType?.toLowerCase().replaceAll("_", "-") ?? ""] ?? "OTHER";
}

function orcidVisibility(owner: boolean, signedIn: boolean) {
  return owner ? {} : { visibility: signedIn ? { in: ["PUBLIC", "REGISTERED_USERS"] } : "PUBLIC" };
}

function portfolioOrcidLinks(db: Prisma.TransactionClient, userId: string, owner: boolean, signedIn: boolean) {
  return db.academicIdentityLink.findMany({
    where: { userId, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED", profileUrl: { startsWith: "https://orcid.org/" }, ...orcidVisibility(owner, signedIn) },
    select: { id: true, identifier: true },
  });
}

async function orcidPublications(
  db: Prisma.TransactionClient, userId: string, links: Awaited<ReturnType<typeof portfolioOrcidLinks>>, owner: boolean, signedIn: boolean,
) {
  if (!links.length) return [];
  const visible = orcidVisibility(owner, signedIn);
  const linked = new Map(links.map(row => [row.id, row.identifier]));
  const records = await db.orcidImportedRecord.findMany({
    where: { userId, environment: "PRODUCTION", recordType: "WORK", identityLinkId: { in: [...linked.keys()] },
      withdrawnAt: null, removedByUserAt: null, ...visible },
    select: {
      id: true, orcid: true, identityLinkId: true, title: true, workType: true, isPreprint: true, publicationYear: true,
      journalTitle: true, doi: true, url: true, matchedPaperId: true, matchedOpenAlexId: true, reconciliationStatus: true,
    },
  });
  return records.flatMap(row => {
    if (!row.title || linked.get(row.identityLinkId ?? "") !== row.orcid) return [];
    const doi = canonicalDoi(row.doi);
    const publication: ResearchPortfolioPublication & { keys: string[]; orcid: string } = {
      id: "orcid:" + row.id, orcid: row.orcid, title: row.title, type: classifyOrcidWork(row.workType, row.isPreprint),
      year: row.publicationYear ?? undefined, venue: row.journalTitle ?? undefined, doi,
      href: safePublicationUrl(row.url) ?? (doi ? "https://doi.org/" + encodeURI(doi) : undefined),
      sources: [
        "ORCID",
        ...(row.reconciliationStatus === "MATCHED_LUMIGAP_PAPER" ? ["LUMIGAP_CORPUS"] : []),
        ...(row.matchedOpenAlexId && row.reconciliationStatus !== "CONFLICTING_METADATA" ? ["OPENALEX"] : []),
      ],
      authorship: "ORCID_ASSERTION", metadataVerification: "SELF_DECLARED",
      keys: row.reconciliationStatus === "CONFLICTING_METADATA" ? [] : [
        ...(row.matchedPaperId ? ["paper:" + row.matchedPaperId] : []),
        ...(row.matchedOpenAlexId ? ["openalex:" + row.matchedOpenAlexId.replace(/^https?:\/\/openalex\.org\//i, "").toUpperCase()] : []),
      ],
    };
    return [publication];
  });
}

async function confirmedPublicationAttribution(
  db: Prisma.TransactionClient, userId: string, orcidIds: Set<string>, proofs: Map<string, PublicPublicationProof>,
) {
  const candidates = [...proofs].filter(([, proof]) => proof.snapshotId && proof.authorOrcids.some(id => orcidIds.has(id)));
  if (!candidates.length) return new Set<string>();
  const projectIds = [...new Set(candidates.map(([, proof]) => proof.projectId))];
  const checks = await db.manuscriptAttributionCheck.findMany({
    where: { projectId: { in: projectIds } },
    select: { id: true, projectId: true, workspaceId: true, snapshotId: true, proposedAuthors: true, status: true },
    orderBy: [{ version: "desc" }, { id: "asc" }],
  });
  const checkById = new Map(checks.map(check => [check.id, check]));
  const checksBySnapshot = groupBy(checks, check => check.snapshotId);
  const decisions = await db.manuscriptAttributionDecision.findMany({
    where: { userId, checkId: { in: checks.map(check => check.id) } },
    select: { checkId: true, participantKind: true, decision: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const byCheck = groupBy(decisions, decision => decision.checkId);
  const byManuscript = groupBy(decisions, decision => checkById.get(decision.checkId)?.workspaceId);
  return new Set(candidates.flatMap(([id, proof]) => {
    const check = checksBySnapshot.get(proof.snapshotId!)?.find(item => item.projectId === proof.projectId && item.status !== "SUPERSEDED");
    const latest = check && byCheck.get(check.id)?.[0];
    if (!check || latest?.participantKind !== "AUTHOR" || latest.decision !== "CONFIRM" ||
      byManuscript.get(check.workspaceId)?.[0]?.decision !== "CONFIRM") return [];
    const named = Array.isArray(check.proposedAuthors) && check.proposedAuthors.some(author =>
      author && typeof author === "object" && !Array.isArray(author) && author.userId === userId
    );
    return named ? [id] : [];
  }));
}

type PortfolioAudience = { owner: boolean; viewerId?: string; verifiedLecturer: boolean; page?: number; featured?: AcademicFeaturedWork[] };

export function buildSafePortfolio(userId: string, audience: PortfolioAudience) {
  return getPrisma().$transaction(db => readPortfolio(db, userId, audience),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function readPortfolio(
  db: Prisma.TransactionClient,
  userId: string,
  { owner, viewerId, verifiedLecturer, page = 1, featured = [] }: PortfolioAudience,
): Promise<ProfilePortfolio> {
  const [memberships, periods, mentorRelations, confirmed, identityLinks, profile, account] = await Promise.all([
    db.projectMember.findMany({ where: { userId, status: { in: ["ACTIVE", "REMOVED", "LEFT"] } }, select: { projectId: true, role: true, joinedAt: true, status: true } }),
    db.projectMembershipPeriod.findMany({ where: { userId }, select: { projectId: true, joinedAt: true, leftAt: true }, orderBy: [{ joinedAt: "desc" }, { id: "desc" }] }),
    db.mentorRelationship.findMany({ where: { mentorUserId: userId, OR: [{ status: "ACTIVE" }, { endedAt: { not: null } }] },
      select: { id: true, projectId: true, mentorRole: true, status: true, startedAt: true, endedAt: true }, orderBy: [{ startedAt: "desc" }, { id: "desc" }] }),
    confirmedProjectContributions(db, userId),
    portfolioOrcidLinks(db, userId, owner, Boolean(viewerId)),
    db.academicProfile.findUnique({ where: { userId }, select: { academicRole: true, supportAvailability: true, profileVisibility: true, publicHandle: true } }),
    db.user.findUnique({ where: { id: userId }, select: { id: true, legacyMongoId: true, isActive: true, accountStatus: true } }),
  ]);
  const profileHref = profile?.publicHandle ? "/u/" + encodeURIComponent(profile.publicHandle) : account ? "/academics/" + publicDatabaseId(account) : "";
  const projectIds = [...new Set([...memberships, ...periods, ...mentorRelations, ...confirmed].map(row => row.projectId))];
  const rows = await db.project.findMany({
    where: {
      deletedAt: null, OR: [{ ownerId: userId }, { id: { in: projectIds } }],
      ...(!owner ? { visibility: { in: ["PUBLIC", "PUBLIC_SUMMARY"] } } : {}),
    },
    select: {
      id: true, ownerId: true, legacyMongoId: true, title: true, publicSummary: true, researchAreas: true, researchField: true,
      status: true, visibility: true, createdAt: true, deletedAt: true, description: owner,
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const participation = await projectParticipation(db, rows.map(row => row.id), userId);
  const consent = (id: string) => participation.get(id + ":" + userId) === true;
  const included = rows.filter(row => owner || (isPublicResearchProject(row) && consent(row.id) &&
    (profile?.profileVisibility === "PUBLIC" || (profile?.profileVisibility === "MEMBERS_ONLY" && Boolean(viewerId)))));
  const projectById = new Map(included.map(row => [row.id, row]));
  const publicationProofs = new Map<string, PublicPublicationProof>();
  const activeMemberships = new Set(memberships.filter(row => row.status === "ACTIVE").map(row => row.projectId));
  const workspaceProjects = owner && account?.isActive && account.accountStatus === "ACTIVE"
    ? included.filter(row => row.ownerId === userId || activeMemberships.has(row.id)) : [];
  const [rich, orcid, workspaceFacts, mentorshipStatuses] = await Promise.all([
    batchPublicProjectResearch(db, included, publicationProofs),
    orcidPublications(db, userId, identityLinks, owner, Boolean(viewerId)),
    batchWorkspacePortfolioFacts(db, workspaceProjects, userId),
    mentorshipHistoryStatuses(db, mentorRelations.filter(row => projectById.has(row.projectId))),
  ]);
  const personalConfirmed = confirmed.filter(row => {
    const project = projectById.get(row.projectId);
    return project && (owner || project.visibility === "PUBLIC");
  });
  const contributionsByProject = groupBy(personalConfirmed, row => row.projectId);
  const allResources = owner ? await batchPortfolioOutputResources(db, included.map(row => row.id), personalConfirmed.flatMap(row => row.outputVersionIds)) : new Map<string, ResearchOutputItem[]>();
  const memberByProject = new Map(memberships.map(row => [row.projectId, row]));
  const periodsByProject = groupBy(periods, row => row.projectId);
  const mentorsByProject = groupBy(mentorRelations, row => row.projectId);
  const mentoringProjects: NonNullable<ProfilePortfolio["mentoringActivity"]>["currentProjects"] = [];
  const outputs: NonNullable<ProfilePortfolio["outputs"]> = [];
  const projects: ProfilePortfolioProject[] = [];

  for (const row of included) {
    const member = memberByProject.get(row.id);
    const period = periodsByProject.get(row.id)?.[0];
    const mentors = mentorsByProject.get(row.id) ?? [];
    const mentor = mentors.find(item => item.status === "ACTIVE") ?? mentors[0];
    const isOwner = row.ownerId === userId;
    const isMember = member?.status === "ACTIVE";
    const historicalMember = Boolean(member || period);
    const role = isOwner ? "OWNER" : isMember ? member.role === "COLLABORATOR" ? "COLLABORATOR" : "MEMBER"
      : mentor?.status === "ACTIVE" ? "MENTOR" : historicalMember ? "FORMER_MEMBER" : mentor ? "FORMER_MENTOR" : undefined;
    const publicProject = isPublicResearchProject(row);
    const id = publicDatabaseId(row);
    const publicView = rich.get(row.id);
    const workspace = workspaceFacts.get(row.id);
    const mentorshipStatus = mentor ? mentorshipStatuses.get(mentor.id) : undefined;
    const records = contributionsByProject.get(row.id) ?? [];
    const versionIds = new Set(records.flatMap(record => record.outputVersionIds));
    const publicOutputById = new Map((publicView?.outputs ?? []).map(output => [output.id, output]));
    const publicOutputs = publicView?.outputs.filter(output => output.provenance !== "EXTERNAL_SOURCE");
    const publicPublications = publicView?.publications.filter(item => isScholarlyPublication(item.type));
    const eligiblePublic = (publicView?.outputs ?? []).filter(output => versionIds.has(output.versionId) &&
      output.contributors?.some(person => person.href === profileHref));
    const publicProjectHref = publicProject ? "/projects/" + id + "?preview=public" : undefined;
    const href = workspace ? "/projects/" + id : publicProjectHref;
    const association = { projectId: id, projectTitle: row.title, projectHref: href };
    const personal = owner
      ? (allResources.get(row.id) ?? []).flatMap(output => {
          if (output.provenance === "EXTERNAL_SOURCE") return [];
          const version = [...output.versions].reverse().find(version => version.versionId && versionIds.has(version.versionId));
          if (!version?.versionId) return [];
          const publicOutput = publicOutputById.get(output.id);
          if (publicOutput && publicOutput.versionId === version.versionId && consent(row.id) && profile?.profileVisibility === "PUBLIC") return [{ ...publicOutput, ...association }];
          return [{
            id: output.id, versionId: version.versionId, title: output.title, kind: output.kind, versionLabel: version.versionLabel,
            exposure: "PRIVATE" as const, ...association,
          }];
        })
      : eligiblePublic.map(output => ({ ...output, ...association }));
    outputs.push(...personal);
    if (!role) continue;
    if (mentor && mentorshipStatus) mentoringProjects.push({
      projectId: id, title: row.title, researchField: row.researchAreas[0] ?? row.researchField ?? undefined,
      mentorRole: mentor.mentorRole, stage: row.status, mentorshipStatus,
      updatedAt: (mentor.endedAt ?? mentor.startedAt).toISOString(),
    });
    projects.push({
      projectId: id, title: row.title, description: (workspace ? row.description : undefined) || row.publicSummary || undefined, role, href,
      ...(publicProjectHref ? { publicProjectHref } : {}), mentorshipStatus,
      ...(workspace ? {
        workspaceResults: { outputs: workspace.outputs, publications: workspace.publications },
        canManageProjectVisibility: isOwner && (row.status !== "ARCHIVED" || publicProject),
      } : {}),
      researchField: row.researchAreas[0] ?? row.researchField ?? undefined, topics: publicView?.keywords,
      status: row.status, visibility: publicProject ? row.visibility as "PUBLIC" | "PUBLIC_SUMMARY" : "PRIVATE",
      createdAt: row.createdAt.toISOString(), completedAt: workspace?.completedAt ?? publicView?.completedAt,
      joinedAt: (isOwner ? row.createdAt : isMember || role === "FORMER_MEMBER" ? period?.joinedAt ?? member?.joinedAt : mentor?.startedAt)?.toISOString(),
      leftAt: (role === "FORMER_MEMBER" ? period?.leftAt : role === "FORMER_MENTOR" ? mentor?.endedAt : undefined)?.toISOString(),
      teamCounts: workspace?.team ?? publicView?.teamCounts, creditRoles: [...new Set(records.flatMap(record => record.people.flatMap(person => person.roles)))],
      members: workspace?.members ?? publicView?.team.filter(person => person.role !== "MENTOR" && person.role !== "FORMER_MENTOR").map(({ name, href, role }) => ({ name, href, role })),
      mentors: workspace?.mentors ?? publicView?.team.filter(person => person.role === "MENTOR").map(({ name, href }) => ({ name, href })),
      projectResultsPreview: workspace?.preview ?? (publicView && {
        outputs: publicOutputs?.slice(0, 2).map(output => output.title) ?? [],
        publications: publicPublications?.slice(0, 2).map(item => item.title) ?? [],
      }),
      projectOutputCount: publicOutputs?.length, projectPublicationCount: publicPublications?.length,
      personalOutputCount: personal.length, personalContributionCount: records.length,
      ...(owner ? { canShareParticipation: account?.isActive === true && account.accountStatus === "ACTIVE", sharingParticipation: consent(row.id) } : {}),
    });
  }

  const contributions = personalConfirmed.map(row => {
    const project = projectById.get(row.projectId)!;
    return {
      id: row.id, projectId: publicDatabaseId(project), projectTitle: project.title,
      title: owner ? row.title || row.description.slice(0, 100) : "",
      description: owner ? row.description : "", roles: row.people.flatMap(person => person.roles),
      category: row.category, workDate: row.workDate.toISOString(), confirmedAt: row.confirmedAt.toISOString(),
      visibility: owner && !consent(project.id) || project.visibility !== "PUBLIC" ? "PRIVATE" as const : "PUBLIC" as const,
    };
  });

  // An approved project publication can enrich an existing author assertion via a stable DOI.
  // Membership, project roles and matching author names never establish the author assertion.
  const authorByDoi = new Map(orcid.flatMap(item => item.doi ? [[item.doi, item] as const] : []));
  const identifiers = new Set(identityLinks.flatMap(link => link.identifier ?? []));
  const attribution = await confirmedPublicationAttribution(db, userId, identifiers,
    new Map([...publicationProofs].filter(([, proof]) => consent(proof.projectId) || owner)));
  const projectPublications = [...rich.values()].flatMap(project => project.publications.flatMap(item => {
    const author = item.doi ? authorByDoi.get(item.doi) : undefined;
    const proof = publicationProofs.get(item.id);
    const identityMatched = attribution.has(item.id) || (author && proof?.authorOrcids.includes(author.orcid));
    return author || identityMatched ? [{
      ...item, authorship: identityMatched ? "IDENTIFIER_MATCH" as const : author?.authorship, keys: author?.keys,
    }] : [];
  }));
  const normalized = canonicalPublications([...orcid.map(({ orcid: _orcid, ...item }) => item), ...projectPublications]);
  const featureOrigins = groupBy(featured.filter(work => work.source !== "ORCID" && canonicalDoi(work.doi)), work => canonicalDoi(work.doi));
  const annotatedWorks = normalized.map(item => {
    const pins = item.doi ? featureOrigins.get(item.doi) ?? [] : [];
    if (!pins.length) return item;
    return { ...item, sources: [...new Set([...item.sources, ...pins.map(work => work.source === "MANUAL" ? "MANUAL_REFERENCE" : "FEATURED_WORK")])] };
  });
  const publications = annotatedWorks.filter(item => isScholarlyPublication(item.type));
  const references = annotatedWorks.filter(item => !isScholarlyPublication(item.type));

  const offset = (page - 1) * pageSize;
  const slice = <T>(items: T[]) => items.slice(offset, offset + pageSize);
  const support = (profile?.supportAvailability ?? {}) as { enabled?: boolean; maxActiveProjects?: number; externalGroupCount?: number };
  const privateProjectIds = new Set(projects.filter(row => row.visibility === "PRIVATE").map(row => row.projectId));
  const activeProjectCount = mentoringProjects.filter(
    row => row.mentorshipStatus === "ACTIVE" && !(CLOSED_MENTORED_PROJECT_STATUSES as readonly string[]).includes(row.stage),
  ).length;
  const completedMentorshipCount = mentoringProjects.filter(
    row => row.mentorshipStatus === "COMPLETED" || (row.mentorshipStatus === "ACTIVE" && row.stage === "COMPLETED"),
  ).length;
  const maxActiveProjects = owner ? readMaxActiveProjects(support) : null;
  const effectiveCap = owner ? effectiveMaxActiveProjects(support) : null;
  return {
    counts: { publications: publications.length, projects: projects.length, outputs: outputs.length, contributions: contributions.length },
    page, pageSize, publications: slice(publications), publicationReferences: slice(references), publicationReferenceCount: references.length,
    projects: slice(projects), outputs: slice(outputs), contributions: slice(contributions),
    ...(profile?.academicRole === "LECTURER" || mentoringProjects.length ? {
      mentoringActivity: {
        acceptingNew: verifiedLecturer && support.enabled === true && (effectiveCap === null || activeProjectCount < effectiveCap),
        capacityReached: effectiveCap !== null && activeProjectCount >= effectiveCap,
        activeProjectCount, completedMentorshipCount,
        endedMentorshipCount: Math.max(0, mentoringProjects.length - activeProjectCount - completedMentorshipCount),
        maxActiveProjects, remainingSlots: effectiveCap === null ? null : Math.max(0, effectiveCap - activeProjectCount),
        externalGroupCount: owner ? support.externalGroupCount ?? null : null,
        privateActiveCount: owner ? mentoringProjects.filter(row => row.mentorshipStatus === "ACTIVE" &&
          privateProjectIds.has(row.projectId)).length : 0,
        currentProjects: mentoringProjects.slice(0, 12),
      },
    } : {}),
  };
}
