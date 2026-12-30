import { Fragment, type ReactNode } from "react";
import type { ProjectChatCitation } from "@trend/shared-types";
import "../project-chat.css";

export function indexChatCitations(citations: readonly ProjectChatCitation[] = []) {
  const byNumber = new Map<number, ProjectChatCitation>();
  for (const citation of citations) {
    if (typeof citation.citationNumber === "number") {
      byNumber.set(citation.citationNumber, citation);
    }
  }
  return byNumber;
}

/** Replaces inline `[1]` or `[1, 3]` tokens in prose text with interactive buttons mapped to real citations. */
export function renderInlineCitations(
  children: ReactNode,
  citationByNumber: Map<number, ProjectChatCitation>,
  onSelectCitation: (citation: ProjectChatCitation) => void,
): ReactNode {
  if (citationByNumber.size === 0) return children;

  const transformNode = (node: ReactNode, keyPrefix: string): ReactNode => {
    if (typeof node === "string") {
      if (!/\[\d+/.test(node)) return node;
      const parts: ReactNode[] = [];
      let lastIndex = 0;
      const regex = /\[(\d+(?:\s*,\s*\d+)*)\]/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(node)) !== null) {
        if (match.index > lastIndex) {
          parts.push(node.slice(lastIndex, match.index));
        }
        const nums = match[1]!.split(",").map((n) => Number(n.trim())).filter(Number.isInteger);
        const mapped = nums.filter((n) => citationByNumber.has(n));
        if (mapped.length === 0) {
          parts.push(match[0]);
        } else {
          parts.push(
            <Fragment key={`${keyPrefix}-${match.index}`}>
              {nums.map((num, idx) => {
                const target = citationByNumber.get(num);
                if (!target) return <span key={idx}>[{num}]</span>;
                return (
                  <button
                    key={`${num}-${idx}`}
                    type="button"
                    className="project-ai-cite-btn"
                    title={target.title}
                    aria-label={`[${num}] ${target.title}`}
                    aria-haspopup="dialog"
                    onClick={() => onSelectCitation(target)}
                  >
                    [{num}]
                  </button>
                );
              })}
            </Fragment>,
          );
        }
        lastIndex = match.index + match[0].length;
      }
      if (lastIndex < node.length) parts.push(node.slice(lastIndex));
      return parts.length === 1 ? parts[0] : parts;
    }
    if (Array.isArray(node)) {
      return node.map((child, idx) => <Fragment key={`${keyPrefix}-${idx}`}>{transformNode(child, `${keyPrefix}-${idx}`)}</Fragment>);
    }
    return node;
  };

  return transformNode(children, "cite");
}
