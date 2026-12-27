import { validPublicationEmail, type AttributionLatexAuthorEntry } from "@trend/shared-types";

export type EmailVisibility = "corresponding" | "all" | "none";
export type LayoutAuthor = AttributionLatexAuthorEntry & { userId?: string };
export type MemberContact = LayoutAuthor & { userId: string };

export function visibleAuthorContacts(authors: LayoutAuthor[], visibility: EmailVisibility): AttributionLatexAuthorEntry[] {
  const singleContact = authors.filter(person => person.corresponding).length === 1;
  return authors.map(({ name, email, affiliation, orcid, corresponding }) => ({
    name: name.trim(), affiliation: affiliation?.trim(), orcid: orcid?.trim(), corresponding,
    email: visibility === "all" || (visibility === "corresponding" && singleContact && corresponding) ? email?.trim() : undefined,
  }));
}

export function normalizeAuthorOrcid(input: string) {
  const value = input.trim().replace(/^https?:\/\/(?:sandbox\.)?orcid\.org\//i, "").toUpperCase();
  return value.replace(/^(\d{4})(\d{4})(\d{4})(\d{3}[\dX])$/, "$1-$2-$3-$4");
}

export function validAuthorOrcid(input: string) {
  const orcid = normalizeAuthorOrcid(input);
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) return false;
  const digits = orcid.replaceAll("-", "");
  let total = 0;
  for (const digit of digits.slice(0, 15)) total = (total + Number(digit)) * 2;
  const check = (12 - total % 11) % 11;
  return digits[15] === (check === 10 ? "X" : String(check));
}

export function authorFieldIssue(person: LayoutAuthor) {
  if (!person.name.trim()) return "name";
  if (person.email?.trim() && !validPublicationEmail(person.email)) return "email";
  if (person.orcid?.trim() && !validAuthorOrcid(person.orcid)) return "orcid";
  return null;
}

export function chooseMember(rows: LayoutAuthor[], index: number, member: MemberContact | undefined) {
  if (member && rows.some((row, i) => i !== index && row.userId === member.userId)) return rows;
  return rows.map((row, i) => i !== index ? row : {
    ...(member ?? { name: "" }), corresponding: row.corresponding,
  });
}
