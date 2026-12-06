import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, type DecorationSet } from "@codemirror/view";
import type { ManuscriptWritingAttribution, ManuscriptWritingOrigin } from "@trend/shared-types";
import { writingMemberColor } from "./writing-source-color";

type TextRange = ManuscriptWritingAttribution["ranges"][number];
type LabeledRange = TextRange & { label: string };
type Translate = (key: string) => string;
export const setWritingAttribution = StateEffect.define<LabeledRange[]>();

export function writingOriginLabel(origin: ManuscriptWritingOrigin, t: Translate) {
  switch (origin.kind) {
    case "MEMBER": return origin.name;
    case "GITHUB": return t("Verified GitHub source");
    case "UNKNOWN": return t("Unknown writing source");
  }
}

export function writingRangeLabel(range: TextRange, version: number, t: Translate, language: string) {
  return [
    writingOriginLabel(range.origin, t),
    ...(range.origin.kind === "GITHUB" ? [`${range.origin.repository} · ${range.origin.branch} · ${range.origin.commitSha.slice(0, 12)}`, range.origin.path] : []),
    `${t("Source revision")} ${version}`,
    ...(range.recordedAt ? [new Date(range.recordedAt).toLocaleString(language)] : []),
  ].join(" · ");
}

export function writingRangeAt<T extends TextRange>(ranges: readonly T[], position: number): T | undefined {
  let lower = 0, upper = ranges.length;
  while (lower < upper) {
    const mid = (lower + upper) >>> 1;
    if (ranges[mid]!.to <= position) lower = mid + 1;
    else upper = mid;
  }
  const range = ranges[lower];
  return range && range.from <= position ? range : undefined;
}

const attributionField = StateField.define<{ ranges: LabeledRange[]; marks: DecorationSet }>({
  create: () => ({ ranges: [], marks: Decoration.none }),
  update(previous, transaction) {
    if (transaction.docChanged) return { ranges: [], marks: Decoration.none };
    const effect = transaction.effects.find(item => item.is(setWritingAttribution));
    if (!effect) return previous;
    const ranges = effect.value.filter(range => range.from >= 0 && range.from < range.to && range.to <= transaction.state.doc.length);
    const marks = Decoration.set(ranges.map(range => {
      const origin = range.origin;
      return Decoration.mark({
        class: `writing-source-origin writing-source-origin-${origin.kind.toLowerCase()}`,
        ...(origin.kind === "MEMBER" ? { attributes: { style: `--writing-source-color:${writingMemberColor(origin.userId)}` } } : {}),
      }).range(range.from, range.to);
    }));
    return { ranges, marks };
  },
  provide: field => EditorView.decorations.from(field, value => value.marks),
});

export const writingAttributionExtension = [attributionField, hoverTooltip((view, position) => {
  const range = writingRangeAt(view.state.field(attributionField).ranges, position);
  if (!range) return null;
  return {
    pos: range.from, end: range.to, above: true,
    create: () => {
      const dom = document.createElement("div");
      dom.className = "writing-source-tooltip";
      dom.setAttribute("role", "tooltip");
      dom.textContent = range.label;
      return { dom };
    },
  };
})];
