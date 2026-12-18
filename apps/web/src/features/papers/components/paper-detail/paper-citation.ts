import type { Paper } from "@trend/shared-types";
import { stripDoiPrefix } from "./paper-detail-utils";

export type CitationFormat = "apa" | "ieee" | "bibtex";

type CitationSource = Pick<Paper, "title" | "authors" | "journalName" | "publicationYear" | "externalIds">;

function authorNames(paper: CitationSource): string[] {
  return [...paper.authors]
    .sort((a, b) => a.position - b.position)
    .map((author) => author.displayName.trim())
    .filter(Boolean);
}

/** "Linh Q. Tran" -> { last: "Tran", initials: ["L.", "Q."] } */
function splitName(name: string): { last: string; initials: string[] } {
  const parts = name.split(/\s+/);
  const last = parts.pop() ?? name;
  const initials = parts.map((part) => `${part.charAt(0).toUpperCase()}.`);
  return { last, initials };
}

function apaAuthors(names: string[]): string {
  if (names.length === 0) return "";
  const formatted = names.map((name) => {
    const { last, initials } = splitName(name);
    return initials.length > 0 ? `${last}, ${initials.join(" ")}` : last;
  });
  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length <= 20) return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
}

function ieeeAuthors(names: string[]): string {
  if (names.length === 0) return "";
  const formatted = names.map((name) => {
    const { last, initials } = splitName(name);
    return [...initials, last].join(" ");
  });
  if (formatted.length > 6) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0]!;
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
}

function bibtexKey(paper: CitationSource): string {
  const first = authorNames(paper)[0];
  const last = first ? splitName(first).last : "paper";
  const word = paper.title.split(/\s+/).find((w) => w.length > 3) ?? "work";
  const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${slug(last)}${paper.publicationYear || ""}${slug(word)}`;
}

const sentence = (value: string) => (/[.?!]$/.test(value) ? value : `${value}.`);

export function buildCitation(paper: CitationSource, format: CitationFormat, unknownAuthor = "Unknown author"): string {
  const names = authorNames(paper);
  const doi = paper.externalIds?.doi ? stripDoiPrefix(paper.externalIds.doi) : undefined;
  const year = paper.publicationYear || undefined;
  const venue = paper.journalName?.trim();

  if (format === "apa") {
    const authors = apaAuthors(names) || unknownAuthor;
    const parts = [`${sentence(authors)} (${year ?? "n.d."}). ${sentence(paper.title)}`];
    if (venue) parts.push(`${venue}.`);
    if (doi) parts.push(`https://doi.org/${doi}`);
    return parts.join(" ");
  }

  if (format === "ieee") {
    const authors = ieeeAuthors(names) || unknownAuthor;
    const parts = [`${authors}, "${paper.title.replace(/\.$/, "")},"`];
    if (venue) parts.push(`${venue},`);
    parts.push(year ? `${year}.` : "n.d.");
    if (doi) parts.push(`doi: ${doi}.`);
    return parts.join(" ");
  }

  const fields: Array<[string, string]> = [["title", paper.title]];
  if (names.length > 0) fields.push(["author", names.map((name) => {
    const { last, initials } = splitName(name);
    return initials.length > 0 ? `${last}, ${initials.join(" ")}` : last;
  }).join(" and ")]);
  if (venue) fields.push(["journal", venue]);
  if (year) fields.push(["year", String(year)]);
  if (doi) fields.push(["doi", doi]);
  const body = fields.map(([key, value]) => `  ${key} = {${value}}`).join(",\n");
  return `@article{${bibtexKey(paper)},\n${body}\n}`;
}
