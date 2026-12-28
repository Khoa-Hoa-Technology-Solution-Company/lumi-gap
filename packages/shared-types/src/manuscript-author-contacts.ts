import type { AttributionLatexAuthorEntry } from "./manuscript-latex.js";

export interface DeclaredAuthorContact {
  displayName?: string;
  email?: string;
  affiliation?: string;
  orcid?: string;
  corresponding?: boolean;
}

export interface AuthorContactIssue {
  field: "email" | "orcid" | "affiliation";
  actual: string;
  expected?: string;
  blocking: boolean;
}

const clean = (s?: string) => s?.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") ?? "";

export function validPublicationEmail(input: string) {
  const value = input.trim();
  return value.length <= 254 && /^(?!\.)(?!.*\.\.)[a-z0-9_'+.-]*[a-z0-9_+-]@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value);
}

// Compare only fields the template actually prints. Order disambiguates namesakes.
export function latexContactIssues(authors: DeclaredAuthorContact[], entries: AttributionLatexAuthorEntry[]) {
  const issues: AuthorContactIssue[] = [];
  if (authors.length !== entries.length) return issues;
  entries.forEach((entry, index) => {
    const author = authors[index]!;
    for (const field of ["email", "orcid", "affiliation"] as const) {
      const actual = entry[field]?.trim();
      const expected = author[field]?.trim();
      if (!actual || clean(actual) === clean(expected) || (!expected && field === "affiliation")) continue;
      // Combined addresses and shared institutes cannot be assigned to one person reliably.
      if (field === "email" && /[,;{}]|\s|@.*@/.test(actual)) continue;
      issues.push({ field, actual, expected, blocking: field !== "affiliation" });
    }
  });
  return issues;
}

// A labelled corresponding-author footnote may be below the abstract. Other
// contacts must be in the byline, never in customer details, citations or prose.
export function pdfContactIssues(firstPage: string, authors: DeclaredAuthorContact[]) {
  const issues: AuthorContactIssue[] = [];
  if (!authors.length) return issues;
  const page = firstPage.normalize("NFC").replace(/\u00ad/g, "");
  const contacts = authors.filter(a => a.corresponding);
  const email = /[a-z0-9_+.'-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const inspect = (field: "email" | "orcid", actual: string, group: DeclaredAuthorContact[]) => {
    if (group.some(a => clean(a[field]) === clean(actual)) || issues.some(i => clean(i.actual) === clean(actual))) return;
    issues.push({ field, actual, expected: group.length === 1 ? group[0]?.[field] : undefined, blocking: true });
  };
  const labelled = new RegExp(String.raw`(?:corresponding\s+author|tác\s+giả\s+liên\s+hệ)\s*[:*∗†–-]?\s*(?:e-?mail\s*:\s*)?(${email.source})`, "gi");
  for (const match of page.matchAll(labelled)) inspect("email", match[1]!, contacts.length ? contacts : authors);
  const header = page.split(/\b(?:abstract|introduction|acknowledge?ments?|references|customer|client)\b|tóm tắt|lời cảm ơn|khách hàng/i)[0]!.slice(0, 2000);
  if (authors.some(a => clean(a.displayName) && clean(header).includes(clean(a.displayName)))) {
    for (const line of header.split("\n")) {
      const value = line.trim().replace(/^[*∗†\s]*(?:e-?mail\s*:\s*)?/i, "");
      const address = email.exec(value)?.[0];
      if (address && address === value.replace(/[.,;]$/, "")) inspect("email", address, authors);
      for (const match of value.matchAll(/(?:\bORCID\s*:|orcid\.org\/)\s*(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/gi)) {
        inspect("orcid", match[1]!, authors);
      }
    }
  }
  return issues;
}
