import { Link } from "react-router-dom";
import { ExternalLink, Lock } from "lucide-react";
import type { PersonalContributionRecord } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import {
  evidenceDestinationActionLabel,
  evidenceRelationshipLabel,
  formatShortDate,
  isSafeHttpUrl,
} from "./personal-contribution-helpers";

export interface ContributionEvidenceListProps {
  record: PersonalContributionRecord;
  isVi: boolean;
}

export function ContributionEvidenceList({ record, isVi }: ContributionEvidenceListProps) {
  const sources = record.evidenceSources ?? [];
  const totalCount = record.evidenceCount ?? sources.length;
  const accessibleCount =
    record.accessibleEvidenceCount ?? sources.filter(ev => ev.accessible).length;
  const hasPartialRestriction = totalCount > 0 && accessibleCount < totalCount;
  const evidenceNote = record.workContext?.evidenceNote?.trim() || null;

  return (
    <div className="space-y-3" data-testid="contribution-evidence-list">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="pcp-drawer-label">
          {isVi ? "Minh chứng & Truy xuất nguồn" : "Evidence & Source Traceability"}
        </span>
        {totalCount > 0 ? (
          <span className="text-xs tabular-nums text-muted-foreground">
            {hasPartialRestriction
              ? isVi
                ? `${accessibleCount}/${totalCount} minh chứng trong phạm vi truy cập`
                : `${accessibleCount} of ${totalCount} accessible`
              : isVi
                ? `${totalCount} minh chứng`
                : `${totalCount} evidence item(s)`}
          </span>
        ) : null}
      </div>

      {record.evidenceAccessRestricted && accessibleCount === 0 ? (
        <div className="pcp-callout pcp-callout-muted" role="status">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isVi
              ? "Minh chứng gốc không còn thuộc phạm vi truy cập của bạn. Hồ sơ ghi nhận công việc vẫn được bảo toàn."
              : "Original source artifacts are outside your current workspace access. Your contribution record remains preserved."}
          </p>
        </div>
      ) : null}

      {sources.length > 0 ? (
        <ul className="pcp-evidence-list">
          {sources.map((ev, idx) => {
            const isExternal = ev.destinationKind === "EXTERNAL_URL" && isSafeHttpUrl(ev.href);
            const isInternalLink = Boolean(ev.accessible && ev.href && ev.href.startsWith("/"));
            const metaBits = [
              evidenceRelationshipLabel(ev.relationship, isVi),
              ev.roundLabel ?? "",
              ev.versionLabel ?? "",
              ev.recordedAt ? formatShortDate(ev.recordedAt, isVi) : "",
            ].filter(Boolean);

            return (
              <li key={`${ev.kind}:${ev.id}:${idx}`} className="pcp-evidence-row">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-medium text-foreground">{ev.label}</span>
                  </div>

                  {metaBits.length > 0 ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {metaBits.join(" · ")}
                    </p>
                  ) : null}

                  {ev.excerpt ? (
                    <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
                      “{ev.excerpt}”
                    </p>
                  ) : null}

                  {ev.destinationKind === "RELATED_CONVERSATION" && ev.accessible ? (
                    <p className="text-xs text-muted-foreground">
                      {isVi
                        ? "Liên kết mở cuộc trao đổi cố vấn liên quan trong dự án (chưa có trang bản ghi tách riêng)."
                        : "Opens the related mentor conversation in this project (no standalone feedback route)."}
                    </p>
                  ) : null}

                  {!ev.accessible ? (
                    <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {ev.unavailableReason ||
                          (isVi
                            ? "Chỉ lưu siêu dữ liệu minh chứng (nguồn gốc bị hạn chế truy cập)."
                            : "Metadata preserved (source artifact is restricted).")}
                      </span>
                    </p>
                  ) : null}
                </div>

                {isExternal && ev.href ? (
                  <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs shrink-0">
                    <a href={ev.href} target="_blank" rel="noopener noreferrer">
                      <span>{evidenceDestinationActionLabel(ev.destinationKind, isVi)}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                ) : isInternalLink && ev.href ? (
                  <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs shrink-0">
                    <Link to={ev.href}>
                      <span>{evidenceDestinationActionLabel(ev.destinationKind, isVi)}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {evidenceNote ? (
        <div className="pcp-subblock">
          <span className="pcp-subblock-label">
            {isVi ? "Ghi chú minh chứng bổ sung" : "Supporting evidence note"}
          </span>
          <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap">
            {evidenceNote}
          </p>
        </div>
      ) : null}

      {sources.length === 0 && !evidenceNote ? (
        <p className="text-sm text-muted-foreground">
          {isVi
            ? "Chưa có tài liệu minh chứng đính kèm cho bản ghi này."
            : "No linked evidence artifacts recorded for this entry."}
        </p>
      ) : null}
    </div>
  );
}
