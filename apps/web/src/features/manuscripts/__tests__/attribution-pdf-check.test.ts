import { expect, it } from "vitest";
import { inspectPdfIdentity } from "../attribution-pdf-check";
import { latexContactIssues, pdfContactIssues, validPublicationEmail, readLatexAuthorEntries } from "@trend/shared-types";

const declared = [{ displayName: "Minh An", email: "an.it@example.edu", corresponding: true, affiliation: "FPT University" },
  { displayName: "Lan Tran", email: "lan@example.edu" }];

it("compares the printed corresponding email to its owner and preserves dots and aliases", () => {
  for (const actual of ["an@example.edu", "lan@example.edu", "an.it+other@example.edu"]) {
    expect(pdfContactIssues("Abstract\n∗ Corresponding author:   " + actual, declared)).toEqual([
      { field: "email", actual, expected: "an.it@example.edu", blocking: true },
    ]);
  }
  expect(pdfContactIssues("Tác giả liên hệ:\nAN.IT@example.edu", declared)).toEqual([]);
  expect(pdfContactIssues("Minh An\nLan Tran\nAbstract\nhelp@example.org", declared)).toEqual([]);
  expect(pdfContactIssues("Minh An\nLan Tran\nKhách hàng: help@example.org", declared)).toEqual([]);
  expect(pdfContactIssues("Minh An\nLan Tran\nan@example.edu\nAbstract", declared)).toHaveLength(1);
});

it("compares only explicit author fields and warns about affiliation differences", () => {
  const entries = readLatexAuthorEntries(String.raw`\documentclass{article}
    \author{Minh An\thanks{Corresponding author: \texttt{an@example.edu}} \and Lan Tran}`);
  expect(latexContactIssues(declared, entries)).toEqual([
    { field: "email", actual: "an@example.edu", expected: "an.it@example.edu", blocking: true },
  ]);
  expect(latexContactIssues(declared, [{ name: "Minh An", affiliation: "FPT" }, { name: "Lan Tran" }]))
    .toMatchObject([{ field: "affiliation", blocking: false }]);
  expect(latexContactIssues(declared, [{ name: "Minh An" }, { name: "Lan Tran" }])).toEqual([]);
  expect(pdfContactIssues("Minh An\nORCID: 0000-0002-1825-0097", declared)).toMatchObject([{ field: "orcid", blocking: true }]);
  expect(validPublicationEmail("an.it+paper@dept.example.edu")).toBe(true);
  for (const bad of ["-", "me@site", "me@bad..com", "a..b@site.org", "me@-bad.com"]) expect(validPublicationEmail(bad)).toBe(false);
});

it("distinguishes a customer or acknowledgment from a byline and flags metadata and contact clues", () => {
  const firstPage = "Khách hàng: Nguyễn Đình Thanh\n";
  const pdf = { firstPage, text: firstPage + "Acknowledgments\nWe thank Linh Tran. FPT University. contact@fpt.edu.vn",
    metadata: "", author: "Hidden Author", incomplete: false };
  expect(inspectPdfIdentity(pdf, ["Nguyen Dinh Thanh"], ["Linh Tran"], ["FPT University"])).toMatchObject({
    bylineUncertain: true, name: true, contact: true, institution: true, acknowledgements: true, metadata: true,
  });
});

it("checks order and avoids counting a single printed name twice", () => {
  const pdf = { firstPage: "Đình Thanh, Linh Tran\nAbstract", text: "Study", metadata: "", author: "", incomplete: false };
  expect(inspectPdfIdentity(pdf, ["Dinh Thanh", "Linh Tran"], [], []).bylineUncertain).toBe(false);
  expect(inspectPdfIdentity(pdf, ["Linh Tran", "Dinh Thanh"], [], []).bylineUncertain).toBe(true);
  expect(inspectPdfIdentity(pdf, ["Linh Tran", "Linh Tran"], [], []).bylineUncertain).toBe(true);
});

it("detects swapped emails across separate author macros and does not guess grouped emails", () => {
  const source = String.raw`\author[1]{Minh An\thanks{Funding}\thanks{\texttt{lan@example.edu}}}
    \author[2]{Lan Tran\thanks{\texttt{an.it@example.edu}}}`;
  expect(latexContactIssues(declared, readLatexAuthorEntries(source))).toEqual([
    { field: "email", actual: "lan@example.edu", expected: "an.it@example.edu", blocking: true },
    { field: "email", actual: "an.it@example.edu", expected: "lan@example.edu", blocking: true },
  ]);
  const grouped = String.raw`\author{Minh An\thanks{one@example.edu; two@example.edu} \and Lan Tran}`;
  expect(latexContactIssues(declared, readLatexAuthorEntries(grouped))).toEqual([]);
});
