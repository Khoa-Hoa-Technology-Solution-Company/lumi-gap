import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TECHNICAL_SKILLS, MENTOR_SUPPORT_AREAS, type ResearchSupportType, type ResearchClassificationInput, type ResearchClassification } from "@trend/shared-types";
import { classificationInput, selectedResearchCatalogOptions, type ResearchCatalogOption as Option } from "../utils/research-classification";
import { api as apiClient } from "@/services/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";

export function ResearchClassificationFields({ value, onChange, mode = "full" }: { value?: ResearchClassificationInput; onChange: (value: ResearchClassificationInput) => void; mode?: "full" | "project" | "mentor-topics" }) {
  const { t } = useI18n(), selected = classificationInput(value);
  const topicsOnly = mode === "mentor-topics";
  return <section data-no-i18n className="min-w-0 space-y-4" aria-label={t("Shared research classification")}>
    {!topicsOnly && <p className="text-xs leading-5 text-muted-foreground">{t(mode === "project" ? "Link academic subjects and standardized keywords to help find literature and mentors. Parent fields are included automatically." : "Use the same research catalogue as projects and lecturers. Expertise is self-declared; selections do not verify qualifications.")}</p>}
    <CataloguePicker
      label={topicsOnly ? "Research areas and topics" : mode === "project" ? "Expertise catalogue" : "Research expertise"}
      ids={selected.nodeIds}
      levels={["field", "subfield", "topic"]}
      defaultOpen={mode === "project"}
      onChange={nodeIds => onChange({ ...selected, nodeIds })}
      max={20}
      compact={topicsOnly}
    />
    {mode === "full" ? (
      <CataloguePicker label="Technical skills and methods" ids={selected.skillIds} levels={["skill"]} onChange={skillIds => onChange({ ...selected, skillIds })} max={30} />
    ) : null}
    {!topicsOnly && <CataloguePicker label="Standardized keywords" ids={selected.keywordIds} levels={["keyword"]} onChange={keywordIds => onChange({ ...selected, keywordIds })} max={30} />}
  </section>;
}
function CataloguePicker({ label, ids, levels, onChange, max, defaultOpen = false, compact = false }: { label: string; ids: string[]; levels: string[]; onChange: (ids: string[]) => void; max: number; defaultOpen?: boolean; compact?: boolean }) {
  const { t, language } = useI18n(), id = useId();
  const [showOptions, setShowOptions] = useState(defaultOpen);
  const [level, setLevel] = useState(levels[0]!), [search, setSearch] = useState(""), [query, setQuery] = useState("");
  useEffect(() => { const timer = window.setTimeout(() => setQuery(search.trim()), 250); return () => window.clearTimeout(timer); }, [search]);
  const options = useQuery({ queryKey: ["research-catalog", level, query], queryFn: async () => (await apiClient.get<{ data: Option[] }>("/research-catalog", { params: { level, q: query } })).data.data, enabled: showOptions, staleTime: 300_000 });
  const resolved = useQuery(selectedResearchCatalogOptions(levels[0]!, ids));
  const choices = new Map([...(resolved.data ?? []), ...(options.data ?? [])].map(option => [option.id, option]));
  const name = (option?: Option) => option ? language === "vi" && option.labelVi ? option.labelVi : option.name : t("Saved catalogue selection");
  const available = (options.data ?? []).filter(option => !ids.includes(option.id));
  const searching = search.trim() !== query;
  return <div className="min-w-0 space-y-2">
    {compact ? <Button type="button" size="sm" variant="outline" aria-expanded={showOptions} aria-controls={id + "-picker"} onClick={() => setShowOptions(!showOptions)}>{t(label)}</Button>
      : <div className="flex items-center justify-between gap-3"><label className="text-sm font-medium" htmlFor={id}>{t(label)}</label><span className="text-xs tabular-nums text-muted-foreground">{ids.length}/{max}</span></div>}
    {ids.length > 0 && <div className="flex flex-wrap gap-2" aria-label={t("Selected classifications")}>{ids.map(selected => <Button key={selected} type="button" variant="secondary" size="sm" className="h-auto min-h-8 max-w-full whitespace-normal px-3 py-1.5 text-left leading-5" aria-label={`${t("Remove")} ${name(choices.get(selected))}`} onClick={() => onChange(ids.filter(item => item !== selected))}>{name(choices.get(selected))} <span aria-hidden="true">×</span></Button>)}</div>}
    {resolved.isError && <div role="alert" className="text-xs text-muted-foreground">{t("Saved selections could not be loaded. Their references are kept.")} <Button type="button" variant="link" size="sm" onClick={() => void resolved.refetch()}>{t("Retry")}</Button></div>}
    {(!compact || showOptions) && <div id={id + "-picker"} className="flex min-w-0 flex-col gap-2 sm:flex-row">
      {levels.length > 1 && <select className="h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground sm:max-w-48" aria-label={t("Classification level")} value={level} onChange={event => { setLevel(event.target.value); setSearch(""); setQuery(""); setShowOptions(true); }}>{levels.map(item => <option key={item} value={item}>{t(item === "field" ? "Research field" : item === "subfield" ? "Research subfield" : "Research topic")}</option>)}</select>}
      <Input id={id} type="search" aria-label={compact ? t(label) : undefined} className="min-w-0 flex-1" value={search} onFocus={() => setShowOptions(true)} maxLength={120} placeholder={t(level === "keyword" ? "Search standardized keywords…" : level === "skill" ? "Search skills and methods…" : level === "field" ? "Search fields…" : level === "subfield" ? "Search subfields…" : "Search topics…")} aria-controls={showOptions ? `${id}-options` : undefined} onChange={event => { setSearch(event.target.value); setShowOptions(true); }} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); if (event.key === "Escape" && showOptions) { event.preventDefault(); event.stopPropagation(); setShowOptions(false); } }} />
      {!compact && <Button type="button" size="sm" variant="outline" className="h-10 shrink-0" aria-expanded={showOptions} aria-controls={`${id}-options`} onClick={() => setShowOptions(!showOptions)}>{t(showOptions ? "Hide catalogue" : "Browse catalogue")}</Button>}
    </div>}
    {showOptions && <div id={`${id}-options`} className="max-h-56 overflow-y-auto rounded-lg border bg-background" role="group" aria-label={t(label)} aria-live="polite" aria-busy={options.isFetching || searching}>
      {options.isPending || searching ? <p role="status" className="p-3 text-sm text-muted-foreground">{t("Loading catalogue…")}</p>
        : options.isError ? <div role="alert" className="space-y-2 p-3 text-sm"><p>{t("Catalogue unavailable. Your saved and custom terms are kept.")}</p><Button type="button" variant="outline" size="sm" onClick={() => void options.refetch()}>{t("Retry")}</Button></div>
        : available.length ? available.map(option => <button key={option.id} type="button" disabled={ids.length >= max} className="block w-full border-b px-3 py-2.5 text-left text-sm last:border-0 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50" onClick={() => { onChange([...ids, option.id]); setSearch(""); setQuery(""); }}><span className="block break-words font-medium text-foreground">{name(option)}</span>{option.context ? <span className="mt-0.5 block break-words text-xs leading-5 text-muted-foreground">{language === "vi" ? option.contextVi || t(option.context) : t(option.context)}</span> : null}</button>)
        : <p role="status" className="p-3 text-sm leading-6 text-muted-foreground">{t(options.data?.length ? "All results shown are already selected. Search for another entry." : query ? "No matching entries. Try another search or classification level." : level === "skill" ? "No matching skills or methods." : "No active catalogue entries yet. An administrator can sync the OpenAlex catalogue.")}</p>}
    </div>}
    {showOptions && !options.isPending && !options.isError && !options.data?.length && !searching && <Button type="button" variant="ghost" size="sm" disabled={options.isFetching} onClick={() => void options.refetch()}>{t("Refresh catalogue")}</Button>}
    {ids.length >= max && <p role="status" className="text-xs text-muted-foreground">{t("Remove a selection before adding another.")}</p>}
  </div>;
}
export function ResearchClassificationSummary({ value }: { value?: ResearchClassification }) {
  const { t, language } = useI18n();
  if (!value?.nodes.length && !value?.skillIds.length && !value?.keywords.length) return null;
  return <dl data-no-i18n className="space-y-2 text-sm">{(["field", "subfield", "topic"] as const).map(level => { const names = value?.nodes.filter(node => node.level === level).map(node => language === "vi" && node.labelVi ? node.labelVi : node.name); return names?.length ? <div key={level}><dt className="text-xs text-muted-foreground">{t(level === "field" ? "Research field" : level === "subfield" ? "Research subfield" : "Research topic")}</dt><dd className="break-words">{names.join(" · ")}</dd></div> : null; })}{Boolean(value?.skillIds.length) && <div><dt className="text-xs text-muted-foreground">{t("Technical skills and methods")}</dt><dd>{value?.skillIds.map(id => TECHNICAL_SKILLS.find(skill => skill.id === id)?.label ?? id).join(" · ")}</dd></div>}{Boolean(value?.keywords.length) && <div><dt className="text-xs text-muted-foreground">{t("Standardized keywords")}</dt><dd>{value?.keywords.map(keyword => keyword.name).join(" · ")}</dd></div>}</dl>;
}
export function MentoringSupportFields({ values, onChange }: { values: ResearchSupportType[]; onChange: (values: ResearchSupportType[]) => void }) {
  const { t } = useI18n();
  return <fieldset data-no-i18n className="space-y-2"><legend className="mb-2 text-sm font-medium">{t("Mentoring support areas")}</legend><div className="grid gap-2 sm:grid-cols-2">{MENTOR_SUPPORT_AREAS.map(area => <label key={area.id} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={values.includes(area.id)} onChange={event => onChange(event.target.checked ? [...values, area.id] : values.filter(value => value !== area.id))} /><span>{t(area.label)}</span></label>)}</div></fieldset>;
}
export function SupervisionTopicFields({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  return <CataloguePicker label="Topics I can supervise" levels={["topic"]} ids={ids} onChange={onChange} max={10} />;
}
