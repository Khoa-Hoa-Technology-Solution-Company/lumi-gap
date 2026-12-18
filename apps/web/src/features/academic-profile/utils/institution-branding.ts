/**
 * Presentation-only institution branding.
 *
 * Institutions are resolved from canonical identifiers only (the `institutions.id` UUID that the
 * server issues, or a ROR id). Display names are never matched: "FPT University" typed into a
 * free-text field must not pick up the logo. Branding never implies verification; the blue
 * verification badge is still derived from backend-verified affiliation status alone.
 *
 * To brand another university add an entry to `INSTITUTION_BRANDS` with its canonical ids and an
 * official logo under `apps/web/public/institutions/`.
 */
export interface InstitutionBrand {
  key: string;
  /** Official display name. */
  name: string;
  /** Local, official logo mark (public/). Use the compact mark, not the full lockup, so it stays legible at chip size. */
  logoSrc: string;
  /** Canonical `institutions.slug` values (unique, stable across environments). */
  institutionSlugs: readonly string[];
  /** Canonical `institutions.id` values issued by the backend. */
  institutionIds: readonly string[];
  /** Bare ROR ids (no https://ror.org/ prefix). */
  rorIds: readonly string[];
  /** Tailwind surface, border and hover styles for the institution chip. */
  chipClassName: string;
  /** Tailwind text colours with AA contrast on light and dark surfaces. */
  nameClassName: string;
}

export interface InstitutionRef {
  institutionSlug?: string | null;
  institutionId?: string | null;
  rorId?: string | null;
  /** Backend flag for the FPT Education host affiliation. It is not a university identity. */
  hostInstitution?: boolean | null;
}

export const FPT_UNIVERSITY_INSTITUTION_ID = "00000000-0000-4000-8000-000000000001";
export const FPT_UNIVERSITY_ROR_ID = "03esj4g97";

export const INSTITUTION_BRANDS: readonly InstitutionBrand[] = [
  {
    key: "fpt-university",
    name: "FPT University",
    logoSrc: "/institutions/fpt-university-mark.png",
    institutionSlugs: ["fpt-university"],
    institutionIds: [FPT_UNIVERSITY_INSTITUTION_ID],
    rorIds: [FPT_UNIVERSITY_ROR_ID],
    chipClassName: "border-[#F27124]/25 bg-[#F27124]/[0.07] hover:border-[#F27124]/55 hover:bg-[#F27124]/[0.12] hover:shadow-[0_3px_12px_-3px_rgb(242_113_36/0.4)] dark:border-[#FF9A5C]/30 dark:bg-[#FF9A5C]/10 dark:hover:border-[#FF9A5C]/60",
    // FPT orange, darkened for text: #B34700 is 5.5:1 on white, #FF9A5C is 8.9:1 on near-black.
    nameClassName: "text-[#B34700] dark:text-[#FF9A5C]",
  },
];

function normalizeRorId(value?: string | null) {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed) return undefined;
  return trimmed.replace(/^https?:\/\/ror\.org\//, "").replace(/\/$/, "");
}

function normalizeInstitutionId(value?: string | null) {
  return value?.trim().toLowerCase() || undefined;
}

/** Returns the registered brand for a canonical identifier, or null. Never matches by name. */
export function resolveInstitutionBrand(ref: InstitutionRef): InstitutionBrand | null {
  const id = normalizeInstitutionId(ref.institutionId);
  const slug = normalizeInstitutionId(ref.institutionSlug);
  const ror = normalizeRorId(ref.rorId);
  return INSTITUTION_BRANDS.find(brand => (slug && brand.institutionSlugs.includes(slug)) || (id && brand.institutionIds.includes(id)) || (ror && brand.rorIds.includes(ror))) ?? null;
}

/**
 * The FPT Education host affiliation and FPT University are different things: `hostInstitution`
 * marks the former and says nothing about which member institution a row is.
 */
export function resolveFptAffiliationKind(ref: InstitutionRef): "FPT_UNIVERSITY" | "FPT_EDUCATION" | null {
  if (resolveInstitutionBrand(ref)?.key === "fpt-university") return "FPT_UNIVERSITY";
  return ref.hostInstitution === true ? "FPT_EDUCATION" : null;
}
