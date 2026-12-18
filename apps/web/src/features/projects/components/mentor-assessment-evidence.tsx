import type { LecturerMatchEvidence, MentorEvidenceItem, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { ExternalLink } from "lucide-react";
import { comparisonSafeHref } from "./mentor-comparison-model";
import { comparisonOriginLabel, comparisonTermKey } from "./mentor-comparison-relevance";
import { deduplicateStrings, formatConciseEvidenceSource, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, normalizeEvidenceDisplay } from "./mentor-recommendation-helpers";

type Publication = LecturerMatchEvidence["publications"][number];
export interface AssessmentEvidenceGroup {
  items: MentorEvidenceItem[];
  name: string;
  details: string[];
  publication?: Publication;
}

/** Consolidate equivalent display values only when their source and provenance agree. */
export function groupAssessmentEvidence(items: MentorEvidenceItem[], publications: Publication[], isVi: boolean): AssessmentEvidenceGroup[] {
  const groups = new Map<string, AssessmentEvidenceGroup>();
  for (const item of items) {
    const display = normalizeEvidenceDisplay(item, isVi);
    const key = JSON.stringify([item.source, item.scope, item.attribution, item.matches?.map(match => match.sourceField), comparisonSafeHref(item.href), comparisonTermKey(display.label)]);
    const group = groups.get(key) ?? {
      items: [], name: display.label, details: [],
      publication: item.source.startsWith("PUBLICATION_") ? publications.find(pub =>
        pub.title === item.label && pub.relatedNeedIds?.some(id => item.relatedNeedIds.includes(id))) : undefined,
    };
    group.items.push(item);
    group.details = deduplicateStrings([...group.details, display.detail]);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function AssessmentAiNote({ note, uncertainty, isVi, ...attributes }: {
  note: string; uncertainty?: string; isVi: boolean;
  "data-ai-need"?: string; "data-ai-evidence"?: string; "data-ai-cites"?: string;
}) {
  return <div className="mentor-assessment-inline-ai" aria-label={isVi ? "Diễn giải bằng AI" : "AI interpretation"} {...attributes}>
    <p>{note}</p>
    {uncertainty && <p className="mentor-assessment-ai-limit">{uncertainty}</p>}
  </div>;
}

/** Original names and provenance stay visible; source IDs are retained for inline AI traceability. */
export function AssessmentEvidenceItem({ group, isVi, expanded = false, ai, highlightTerms = [] }: {
  group: AssessmentEvidenceGroup; isVi: boolean; expanded?: boolean; ai?: ValidatedMentorAiExplanation | null; highlightTerms?: string[];
}) {
  const ev = group.items[0]!, pub = group.publication;
  const isPublication = ev.source.startsWith("PUBLICATION_");
  const href = comparisonSafeHref(ev.href ?? pub?.href);
  const scope = ev.scope ?? pub?.evidenceScope;
  const excerpt = ev.excerpt ?? pub?.evidenceExcerpt;
  const sourceScope = { PUBLICATION_TITLE: "TITLE", PUBLICATION_ABSTRACT: "ABSTRACT", PUBLICATION_FULLTEXT_EXCERPT: "FULLTEXT_EXCERPT" };
  const scopeInLabel = sourceScope[ev.source as keyof typeof sourceScope] === scope;
  const highlighted = new Set(highlightTerms.map(comparisonTermKey));
  const name = !isPublication && highlighted.size ? group.name.split(/([,;·|\n])/).map((part, index) => highlighted.has(comparisonTermKey(part))
    ? <mark key={index} className="mentor-assessment-relevant-name" data-essential-relevance>{part}</mark> : part) : group.name;
  const meta = isPublication ? [
    pub ? formatPublicationProvider(pub.source, isVi) : undefined,
    ev.year ?? pub?.year, ev.venue ?? pub?.venue,
    scope && !scopeInLabel ? formatPublicationScope(scope, isVi) : undefined, formatPublicationAttribution(ev.attribution ?? pub?.attribution, isVi),
  ].filter(Boolean) : [];
  const sourceFieldLabels: Record<string, string> = {
    researchKeywords: isVi ? "Từ khóa trên hồ sơ" : "Profile keywords",
    preferredTopics: isVi ? "Chủ đề mong muốn hướng dẫn" : "Preferred mentoring topics",
    "classification.nodes": isVi ? "Phân loại lĩnh vực trên hồ sơ" : "Profile research classification",
    "classification.keywords": isVi ? "Từ khóa phân loại trên hồ sơ" : "Profile classification keywords",
  };
  return <li className="mentor-assessment-evidence-item" data-evidence-id={ev.id}
    data-evidence-ids={JSON.stringify(group.items.map(item => item.id))} data-source={ev.source}
    data-scope={scope} data-attribution={ev.attribution ?? pub?.attribution}>
    <p className="mentor-assessment-source-kind">{formatConciseEvidenceSource(ev.source, isVi)}</p>
    <p className="mentor-assessment-evidence-name">{href
      ? <a href={href} target="_blank" rel="noopener noreferrer">{name}<ExternalLink size={13} aria-hidden="true" /></a>
      : name}</p>
    {meta.length > 0 && <p className="mentor-assessment-evidence-meta">{meta.join(" · ")}</p>}
    {!isPublication && group.details.length > 0 && <p className="mentor-assessment-evidence-detail">{group.details.join(" · ")}</p>}
    {(ev.matches?.length || excerpt || (ev.authors ?? pub?.authors)?.length) && <details className="mentor-assessment-source-details" open={expanded || undefined}>
      <summary>{isVi ? "Xem căn cứ gốc" : "Inspect original evidence"}</summary>
      {ev.matches?.map((match, index) => <p key={index} className="mentor-assessment-evidence-meta" data-original-field={match.sourceField}>
        {sourceFieldLabels[match.sourceField] ?? comparisonOriginLabel(match.sourceField, isVi)}: <strong>{match.sourceValue}</strong>
        {` · ${isVi ? "Đối chiếu" : "Requirement"}: ${match.requirement}`}
        {match.specificity === "BROAD_DOMAIN" && ` · ${isVi ? "Giao thoa lĩnh vực rộng" : "Broad domain overlap"}`}
      </p>)}
      {(ev.authors ?? pub?.authors)?.length ? <p className="mentor-assessment-evidence-meta">{(ev.authors ?? pub?.authors)!.join(", ")}</p> : null}
      {excerpt && ["ABSTRACT", "FULLTEXT_EXCERPT"].includes(scope ?? "") && <blockquote className="mentor-assessment-excerpt">{excerpt}</blockquote>}
    </details>}
    {expanded && ai?.evidenceNotes?.filter(note => group.items.some(item => item.id === note.evidenceId)).map(note => <p key={note.evidenceId} className="mentor-assessment-evidence-detail" data-ai-evidence={note.evidenceId}>{note.note}</p>)}
  </li>;
}
