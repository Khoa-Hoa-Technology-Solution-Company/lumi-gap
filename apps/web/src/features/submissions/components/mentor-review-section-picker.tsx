import { useId, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { MentorReviewSection } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";

export const mentorReviewSectionKey = (section: MentorReviewSection) => `${section.filePath}:${section.fromLine}`;

export function MentorReviewSectionPicker({ sections, selected, onToggle }: {
  sections: MentorReviewSection[];
  selected: string[];
  onToggle: (key: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const selection = new Set(selected);
  const chosen = sections.filter(section => selection.has(mentorReviewSectionKey(section)));
  const groups = new Map<string, MentorReviewSection[]>();
  const term = search.trim().toLocaleLowerCase();
  for (const section of sections) {
    if (term && !section.title.toLocaleLowerCase().includes(term) && !section.filePath.toLocaleLowerCase().includes(term)) continue;
    const group = groups.get(section.filePath) ?? [];
    group.push(section);
    groups.set(section.filePath, group);
  }

  return <div className="mentor-focus-picker">
    <div className="mentor-focus-picker-header">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>
        {t("Choose sections")} <ChevronDown size={15} aria-hidden="true" />
      </Button>
      <span className="mentor-send-hint">{t("{{count}} of 20 sections selected", { count: chosen.length })}</span>
    </div>
    {open && <div id={id} className="mentor-focus-options">
      <div className="mentor-focus-search"><Search size={15} aria-hidden="true" /><Input type="search" value={search} maxLength={160}
        onChange={event => setSearch(event.target.value)} aria-label={t("Search manuscript sections")} placeholder={t("Search manuscript sections")} /></div>
      <div className="mentor-send-section-list" role="group" aria-label={t("Choose sections")}>
        {[...groups].map(([path, group]) => <details key={`${path}:${Boolean(term)}`} open={Boolean(term) || groups.size === 1}>
          <summary><span>{path}</span><small>{group.filter(section => selection.has(mentorReviewSectionKey(section))).length}/{group.length}</small></summary>
          {group.map(section => {
            const key = mentorReviewSectionKey(section);
            const checked = selection.has(key);
            return <label key={key}>
              <input type="checkbox" checked={checked} disabled={!checked && chosen.length >= 20} onChange={() => onToggle(key)} />
              <span>{section.title}<small>{t("Lines {{from}}–{{to}}", { from: section.fromLine, to: section.toLine })}</small></span>
            </label>;
          })}
        </details>)}
        {!groups.size && <p className="mentor-send-hint">{t("No sections match your search.")}</p>}
      </div>
    </div>}
    {chosen.length > 0 && <ul className="mentor-focus-chips">
      {chosen.map(section => {
        const key = mentorReviewSectionKey(section);
        return <li key={key}>
          <span title={`${section.title} · ${section.filePath}`}>{section.title}</span>
          <button type="button" aria-label={t("Remove {{section}}", { section: section.title })} onClick={() => onToggle(key)}><X size={14} aria-hidden="true" /></button>
        </li>;
      })}
    </ul>}
  </div>;
}
