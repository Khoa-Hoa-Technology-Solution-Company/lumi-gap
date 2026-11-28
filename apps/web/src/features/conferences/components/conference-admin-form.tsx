import { useEffect, useState, type ReactNode } from "react";
import type {
  Conference,
  ConferenceCcfRank,
  ConferenceCoreRank,
  ConferenceFormat,
  ConferenceIndexing,
  ConferencePaperType,
  ConferenceStatus,
  ConferenceUpsertRequest,
} from "@trend/shared-types";
import { CONFERENCE_CCF_RANKS, CONFERENCE_CORE_RANKS, CONFERENCE_FORMATS, CONFERENCE_INDEXING, CONFERENCE_PAPER_TYPES, CONFERENCE_STATUSES } from "@trend/shared-types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { apiErr, SELECT_CLASS, slugify } from "@/features/catalog/components/catalog-ui";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { FORMAT_LABELS, INDEXING_LABELS, PAPER_TYPE_LABELS } from "../conference-format";
import { useCreateConference, useUpdateConference } from "../hooks/use-conferences-admin";

/** CFP deadlines are almost always "23:59 Anywhere on Earth" (UTC-12); the form edits them in that zone. */
const AOE_OFFSET_MS = 12 * 60 * 60 * 1000;
const isoToAoeInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - AOE_OFFSET_MS).toISOString().slice(0, 16) : "");
const aoeInputToIso = (value: string) => (value ? new Date(`${value}:00-12:00`).toISOString() : null);

interface FormState {
  acronym: string;
  edition: string;
  name: string;
  slug: string;
  websiteUrl: string;
  cfpUrl: string;
  city: string;
  country: string;
  format: ConferenceFormat;
  status: ConferenceStatus;
  coreRank: ConferenceCoreRank | "";
  rankSource: string;
  ccfRank: ConferenceCcfRank | "";
  scopusIndexed: boolean;
  indexing: ConferenceIndexing[];
  publisher: string;
  researchAreas: string;
  topics: string;
  paperTypes: ConferencePaperType[];
  pageLimit: string;
  abstractDeadline: string;
  submissionDeadline: string;
  notificationDate: string;
  cameraReadyDate: string;
  eventStartDate: string;
  eventEndDate: string;
  datesConfirmed: boolean;
  sourceNote: string;
}

function toForm(c: Conference | null): FormState {
  return {
    acronym: c?.acronym ?? "",
    edition: c?.edition ? String(c.edition) : "",
    name: c?.name ?? "",
    slug: c?.slug ?? "",
    websiteUrl: c?.websiteUrl ?? "",
    cfpUrl: c?.cfpUrl ?? "",
    city: c?.city ?? "",
    country: c?.country ?? "",
    format: c?.format ?? "IN_PERSON",
    status: c?.status ?? "PUBLISHED",
    coreRank: c?.coreRank ?? "",
    rankSource: c?.rankSource ?? (c ? "" : "CORE2023"),
    ccfRank: c?.ccfRank ?? "",
    scopusIndexed: c?.scopusIndexed ?? false,
    indexing: c?.indexing ?? [],
    publisher: c?.publisher ?? "",
    researchAreas: c?.researchAreas.join(", ") ?? "",
    topics: c?.topics.join("\n") ?? "",
    paperTypes: c?.paperTypes ?? ["FULL"],
    pageLimit: c?.pageLimit ?? "",
    abstractDeadline: isoToAoeInput(c?.abstractDeadline ?? null),
    submissionDeadline: isoToAoeInput(c?.submissionDeadline ?? null),
    notificationDate: c?.notificationDate ?? "",
    cameraReadyDate: c?.cameraReadyDate ?? "",
    eventStartDate: c?.eventStartDate ?? "",
    eventEndDate: c?.eventEndDate ?? "",
    datesConfirmed: c?.datesConfirmed ?? false,
    sourceNote: c?.sourceNote ?? "",
  };
}

const orNull = (value: string) => (value.trim() ? value.trim() : null);
const list = (value: string, separator: RegExp) => [...new Set(value.split(separator).map((item) => item.trim()).filter(Boolean))];

function toRequest(f: FormState): ConferenceUpsertRequest {
  return {
    slug: f.slug.trim(),
    acronym: f.acronym.trim(),
    name: f.name.trim(),
    edition: f.edition ? Number(f.edition) : null,
    websiteUrl: orNull(f.websiteUrl),
    cfpUrl: orNull(f.cfpUrl),
    city: orNull(f.city),
    country: orNull(f.country),
    format: f.format,
    status: f.status,
    coreRank: f.coreRank || null,
    rankSource: f.coreRank ? orNull(f.rankSource) : null,
    ccfRank: f.ccfRank || null,
    scopusIndexed: f.scopusIndexed,
    indexing: f.scopusIndexed && !f.indexing.includes("SCOPUS") ? ["SCOPUS", ...f.indexing] : f.indexing,
    publisher: orNull(f.publisher),
    researchAreas: list(f.researchAreas, /,/),
    topics: list(f.topics, /\n/),
    paperTypes: f.paperTypes,
    pageLimit: orNull(f.pageLimit),
    abstractDeadline: aoeInputToIso(f.abstractDeadline),
    submissionDeadline: aoeInputToIso(f.submissionDeadline)!,
    notificationDate: orNull(f.notificationDate),
    cameraReadyDate: orNull(f.cameraReadyDate),
    eventStartDate: orNull(f.eventStartDate),
    eventEndDate: orNull(f.eventEndDate),
    datesConfirmed: f.datesConfirmed,
    sourceNote: orNull(f.sourceNote),
  };
}

function Field({ label, hint, required, className, children }: { label: string; hint?: string; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block space-y-1 text-sm", className)}>
      <span className="font-semibold">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function CheckboxGroup<T extends string>({ values, selected, labelFor, onChange }: { values: readonly T[]; selected: T[]; labelFor: (value: T) => string; onChange: (next: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {values.map((value) => (
        <label key={value} className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[hsl(var(--primary))]"
            checked={selected.includes(value)}
            onChange={(event) => onChange(event.target.checked ? [...selected, value] : selected.filter((item) => item !== value))}
          />
          {labelFor(value)}
        </label>
      ))}
    </div>
  );
}

const textareaClass = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const STATUS_LABELS: Record<ConferenceStatus, string> = { DRAFT: "Draft (hidden)", PUBLISHED: "Published", ARCHIVED: "Archived" };

export function ConferenceAdminForm({ open, conference, onOpenChange }: { open: boolean; conference: Conference | null; onOpenChange: (open: boolean) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState<FormState>(() => toForm(conference));
  const [slugTouched, setSlugTouched] = useState(Boolean(conference));
  const create = useCreateConference();
  const update = useUpdateConference();
  const saving = create.isPending || update.isPending;

  useEffect(() => {
    if (open) {
      setForm(toForm(conference));
      setSlugTouched(Boolean(conference));
    }
  }, [open, conference]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (!slugTouched && (key === "acronym" || key === "edition")) next.slug = slugify(`${next.acronym} ${next.edition}`);
      return next;
    });

  const missing = !form.acronym.trim() || !form.name.trim() || !form.slug.trim() || !form.submissionDeadline || form.paperTypes.length === 0;

  async function save(markVerified: boolean) {
    if (missing) {
      toast.error(t("Fill in the acronym, name, slug, paper deadline and at least one paper type."));
      return;
    }
    const body = toRequest(form);
    try {
      if (conference) await update.mutateAsync({ id: conference.id, body: { ...body, ...(markVerified ? { markVerified: true, datesConfirmed: true } : {}) } });
      else await create.mutateAsync(markVerified ? { ...body, datesConfirmed: true } : body);
      toast.success(conference ? t("Conference updated.") : t("Conference created."));
      onOpenChange(false);
    } catch (error) {
      toast.error(t(apiErr(error)));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{conference ? t("Edit conference") : t("New conference")}</DialogTitle>
          <DialogDescription>
            {t("Deadlines are entered in Anywhere on Earth time (UTC−12), the usual call-for-papers convention.")}
            {conference && conference.source !== "MANUAL" ? ` ${t("Saving makes this conference admin-owned: automatic discovery will no longer update it.")}` : null}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-4">
            <Field label={t("Acronym")} required><Input value={form.acronym} onChange={(e) => set("acronym", e.target.value)} /></Field>
            <Field label={t("Edition (year)")}><Input type="number" min={1950} max={2100} value={form.edition} onChange={(e) => set("edition", e.target.value)} /></Field>
            <Field label={t("Slug")} required hint={t("Unique, e.g. icml-2027")} className="sm:col-span-2">
              <Input value={form.slug} onChange={(e) => { setSlugTouched(true); set("slug", e.target.value); }} />
            </Field>
            <Field label={t("Conference name")} required className="sm:col-span-4"><Input value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label={t("Website")} className="sm:col-span-2"><Input value={form.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} /></Field>
            <Field label={t("Call for papers link")} className="sm:col-span-2"><Input value={form.cfpUrl} onChange={(e) => set("cfpUrl", e.target.value)} /></Field>
            <Field label={t("City")}><Input value={form.city} onChange={(e) => set("city", e.target.value)} /></Field>
            <Field label={t("Country")}><Input value={form.country} onChange={(e) => set("country", e.target.value)} /></Field>
            <Field label={t("Conference format")}>
              <select className={cn(SELECT_CLASS, "w-full")} value={form.format} onChange={(e) => set("format", e.target.value as ConferenceFormat)}>
                {CONFERENCE_FORMATS.map((format) => <option key={format} value={format}>{t(FORMAT_LABELS[format])}</option>)}
              </select>
            </Field>
            <Field label={t("Status")}>
              <select className={cn(SELECT_CLASS, "w-full")} value={form.status} onChange={(e) => set("status", e.target.value as ConferenceStatus)}>
                {CONFERENCE_STATUSES.map((status) => <option key={status} value={status}>{t(STATUS_LABELS[status])}</option>)}
              </select>
            </Field>
          </section>

          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{t("Ranking and indexing")}</h3>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label={t("CORE rank")}>
                <select className={cn(SELECT_CLASS, "w-full")} value={form.coreRank} onChange={(e) => set("coreRank", e.target.value as ConferenceCoreRank | "")}>
                  <option value="">{t("Unranked")}</option>
                  {CONFERENCE_CORE_RANKS.map((rank) => <option key={rank} value={rank}>{rank}</option>)}
                </select>
              </Field>
              <Field label={t("Ranking source")} hint={t("e.g. CORE2023")}><Input value={form.rankSource} onChange={(e) => set("rankSource", e.target.value)} disabled={!form.coreRank} /></Field>
              <Field label={t("CCF rank")}>
                <select className={cn(SELECT_CLASS, "w-full")} value={form.ccfRank} onChange={(e) => set("ccfRank", e.target.value as ConferenceCcfRank | "")}>
                  <option value="">{t("Unranked")}</option>
                  {CONFERENCE_CCF_RANKS.map((rank) => <option key={rank} value={rank}>{rank}</option>)}
                </select>
              </Field>
              <Field label={t("Publisher")}><Input value={form.publisher} onChange={(e) => set("publisher", e.target.value)} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={form.scopusIndexed} onChange={(e) => set("scopusIndexed", e.target.checked)} />
              {t("Proceedings indexed in Scopus")}
            </label>
            <CheckboxGroup values={CONFERENCE_INDEXING} selected={form.indexing} labelFor={(value) => t(INDEXING_LABELS[value])} onChange={(next) => set("indexing", next)} />
          </section>

          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{t("What the conference accepts")}</h3>
            <Field label={t("Research areas")} hint={t("Separate with commas")}><Input value={form.researchAreas} onChange={(e) => set("researchAreas", e.target.value)} /></Field>
            <Field label={t("Accepted topics")} hint={t("One topic per line")}>
              <textarea className={textareaClass} rows={5} value={form.topics} onChange={(e) => set("topics", e.target.value)} />
            </Field>
            <div className="space-y-1">
              <p className="text-sm font-semibold">{t("Paper types")}<span className="text-destructive"> *</span></p>
              <CheckboxGroup values={CONFERENCE_PAPER_TYPES} selected={form.paperTypes} labelFor={(value) => t(PAPER_TYPE_LABELS[value])} onChange={(next) => set("paperTypes", next)} />
            </div>
            <Field label={t("Page limit")}><Input value={form.pageLimit} onChange={(e) => set("pageLimit", e.target.value)} /></Field>
          </section>

          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{t("Important dates")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Abstract deadline (AoE)")}><Input type="datetime-local" value={form.abstractDeadline} onChange={(e) => set("abstractDeadline", e.target.value)} /></Field>
              <Field label={t("Paper deadline (AoE)")} required><Input type="datetime-local" value={form.submissionDeadline} onChange={(e) => set("submissionDeadline", e.target.value)} /></Field>
              <Field label={t("Notification")}><Input type="date" value={form.notificationDate} onChange={(e) => set("notificationDate", e.target.value)} /></Field>
              <Field label={t("Camera-ready")}><Input type="date" value={form.cameraReadyDate} onChange={(e) => set("cameraReadyDate", e.target.value)} /></Field>
              <Field label={t("Conference starts")}><Input type="date" value={form.eventStartDate} onChange={(e) => set("eventStartDate", e.target.value)} /></Field>
              <Field label={t("Conference ends")}><Input type="date" value={form.eventEndDate} onChange={(e) => set("eventEndDate", e.target.value)} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={form.datesConfirmed} onChange={(e) => set("datesConfirmed", e.target.checked)} />
              {t("Dates confirmed on the official call for papers")}
            </label>
            <Field label={t("Source note")}>
              <textarea className={textareaClass} rows={2} value={form.sourceNote} onChange={(e) => set("sourceNote", e.target.value)} />
            </Field>
          </section>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>{t("Cancel")}</Button>
          <Button variant="outline" onClick={() => save(true)} disabled={saving}>{t("Save and mark verified")}</Button>
          <Button onClick={() => save(false)} loading={saving} loadingText={t("Saving...")}>{t("Save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
