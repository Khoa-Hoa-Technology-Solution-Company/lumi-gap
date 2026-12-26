import type { ManuscriptAttributionCheckView } from "@trend/shared-types";

export function attributionReadinessItems(check: ManuscriptAttributionCheckView, t: (key: string) => string): string[] {
  const emailOf = (id: string) =>
    check.proposedAuthors.find(author => author.userId === id)?.email ||
    check.proposedAuthors.find(author => author.userId === id)?.accountEmail ||
    check.acknowledgements.find(person => person.userId === id)?.email ||
    check.detectedContributors.find(person => person.userId === id)?.email ||
    check.eligibleProjectParticipants?.find(person => person.userId === id)?.email ||
    check.decisions.find(decision => decision.userId === id)?.email;
  const rawName = (id: string) =>
    check.proposedAuthors.find(author => author.userId === id)?.displayName ||
    check.proposedAuthors.find(author => author.userId === id)?.name ||
    check.acknowledgements.find(person => person.userId === id)?.name ||
    check.detectedContributors.find(person => person.userId === id)?.name ||
    check.eligibleProjectParticipants?.find(person => person.userId === id)?.name ||
    t("Contributor");
  const seenNameCounts = new Map<string, Set<string>>();
  for (const uid of [
    ...check.proposedAuthors.map(a => a.userId),
    ...check.detectedContributors.map(c => c.userId),
    ...(check.eligibleProjectParticipants ?? []).map(c => c.userId),
    ...check.acknowledgements.flatMap(a => (a.userId ? [a.userId] : [])),
  ]) {
    const key = rawName(uid).trim().toLocaleLowerCase("vi-VN");
    if (!seenNameCounts.has(key)) seenNameCounts.set(key, new Set());
    seenNameCounts.get(key)!.add(uid);
  }
  const name = (id: string) => {
    const base = rawName(id);
    const key = base.trim().toLocaleLowerCase("vi-VN");
    const email = emailOf(id);
    return (seenNameCounts.get(key)?.size ?? 0) > 1 && email ? `${base} (${email})` : base;
  };
  const items: string[] = [];
  if (check.unreviewedContributorIds?.length) items.push(`${t("The project editor must review these contributors")}: ${check.unreviewedContributorIds.map(name).join(", ")}`);
  if (check.pendingAuthorIds?.length) items.push(`${t("Each author must approve their own version and attribution")}: ${check.pendingAuthorIds.map(name).join(", ")}`);
  if (check.pendingAcknowledgementIds?.length) items.push(`${t("Permission is pending from acknowledged contributors")}: ${check.pendingAcknowledgementIds.map(name).join(", ")}`);
  for (const concern of check.unresolvedDisputes ?? []) {
    const institutional = ["ATTRIBUTION_DISPUTE", "CONTRIBUTION_DISPUTE"].includes(concern.source);
    const screen = institutional ? "Seek institutional review through Research Integrity; no one can approve for the affected person."
      : concern.source === "ALLOCATION_REVISION" ? "Open Contribution Allocation to review the disputed revision."
      : concern.source.startsWith("WORK_") || concern.source === "CHANGED_CONTRIBUTION_EVIDENCE" ? "Open Research Contributions to correct the record or review the updated evidence."
      : "Review the author list and your individual decision in this attribution declaration.";
    const formattedSummary = t(concern.summary)
      .replace(/\s+marked clarify:\s*/i, ` — ${t("Request Clarification")}: `)
      .replace(/\s+marked dispute:\s*/i, ` — ${t("Raise Attribution Dispute")}: `);
    items.push(`${t(institutional ? "Institutional review is required for this dispute" : "The affected contributor or evidence reviewer must resolve this concern")}${concern.userId ? `: ${name(concern.userId)}` : ""}. ${t(screen)} ${t("Recorded concern")}: ${formattedSummary}`);
  }
  const hasMissingExternalAckPermission = check.acknowledgements.some(a => !a.userId && !a.permissionNote?.trim());
  for (const reason of check.blockingReasons) {
    if (
      reason === "Acknowledged contributors must confirm permission, or documented permission is required for people without an account." &&
      check.pendingAcknowledgementIds?.length &&
      !hasMissingExternalAckPermission
    ) {
      continue;
    }
    if (!/^\d+ (detected scope contributor|proposed author|unresolved contribution)/.test(reason) || !items.length) {
      items.push(t(reason));
    }
  }
  return [...new Set(items)];
}
