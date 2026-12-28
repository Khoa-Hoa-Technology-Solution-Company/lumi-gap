import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream } from "pdf-lib";
import { randomUUID } from "node:crypto";
import { extractMentorPdfPages } from "../mentor-pdf-excerpt.js";
import { artifactDigest, mentorReviewScopeView, reviewDocumentView } from "../mentor-review-artifact.js";
import { mentorManuscriptSendSchema } from "../dto/mentor-manuscript.schema.js";
import { manuscriptReviewSections, parseMentorReviewPages, type ManuscriptManifest } from "@trend/shared-types";

it("does not link reviewers to a PDF-only submission's private source", () => {
  const revision = { contentType: "PDF", contentSnapshot: null, manuscriptSnapshotId: "private" };
  expect(reviewDocumentView(revision, false)).toEqual({ contentType: "PDF", contentSnapshot: null, manuscriptSnapshotId: undefined });
  expect(reviewDocumentView({ ...revision, contentSnapshot: "public source" }, false).manuscriptSnapshotId).toBe("private");
});

async function fixture() {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of ["UNSELECTED_FIRST_PAGE", "SHARED_SECOND_PAGE", "UNSELECTED_THIRD_PAGE"]) pdf.addPage().drawText(text, { font });
  pdf.setAuthor("PRIVATE_AUTHOR_METADATA"); pdf.setTitle("PRIVATE_DOCUMENT_TITLE");
  await pdf.attach(Buffer.from("PRIVATE_ATTACHMENT"), "private.txt");
  const unused = pdf.context.register(pdf.context.flateStream(Buffer.from("UNUSED_RESOURCE_SECRET"), { Type: "XObject", Subtype: "Form", BBox: [0,0,10,10] }));
  pdf.getPage(1).node.Resources()!.set(PDFName.of("XObject"), pdf.context.obj({ UnusedPrivate: unused }));
  pdf.getPage(1).node.set(PDFName.of("Annots"), pdf.context.obj([{ Type: "Annot", Subtype: "Link", A: { S: "GoTo", D: [pdf.getPage(2).ref, "Fit"] } }]));
  await pdf.flush();
  const descriptor = pdf.context.lookup(font.ref) as import("pdf-lib").PDFDict;
  descriptor.set(PDFName.of("PrivateApplicationData"), pdf.context.obj("CUSTOM_RESOURCE_SECRET"));
  descriptor.set(PDFName.of("Resources"), pdf.context.obj({ Font: { Name: "UNVALIDATED_RESOURCE_SECRET" } }));
  return pdf.save({ useObjectStreams: false });
}
function decodedObjects(pdf: PDFDocument) {
  return pdf.context.enumerateIndirectObjects().map(([,object]) => object instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(object).decode()).toString("latin1") : object.toString()).join("\n");
}
describe("exact and isolated mentor review artifacts", () => {
  it("extracts only selected pages and strips unselected resources, links, metadata and attachments", async () => {
    const bytes = await fixture(), result = await extractMentorPdfPages(bytes, [2]);
    expect(result.originalPageCount).toBe(3);
    const output = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(output.getPageCount()).toBe(1); expect(output.getAuthor()).toBeUndefined(); expect(output.getTitle()).toBeUndefined();
    expect(output.catalog.has(PDFName.of("Names"))).toBe(false);
    expect(output.getPage(0).node.has(PDFName.of("Annots"))).toBe(false);
    const plain = decodedObjects(output);
    expect(plain).toContain(Buffer.from("SHARED_SECOND_PAGE").toString("hex").toUpperCase());
    for (const secret of ["UNSELECTED_FIRST_PAGE", "UNSELECTED_THIRD_PAGE", "PRIVATE_ATTACHMENT", "PRIVATE_AUTHOR_METADATA", "PRIVATE_DOCUMENT_TITLE", "UNUSED_RESOURCE_SECRET", "CUSTOM_RESOURCE_SECRET", "UNVALIDATED_RESOURCE_SECRET"]) {
      expect(plain).not.toContain(secret); expect(plain).not.toContain(Buffer.from(secret).toString("hex").toUpperCase());
    }
  });
  it("has stable preview/send bytes and distinguishes different excerpts from the same compilation", async () => {
    const bytes = await fixture(), first = await extractMentorPdfPages(bytes, [1]), retry = await extractMentorPdfPages(bytes, [1]), other = await extractMentorPdfPages(bytes, [2]);
    expect(artifactDigest(first.bytes)).toBe(artifactDigest(retry.bytes));
    expect(artifactDigest(first.bytes)).not.toBe(artifactDigest(other.bytes));
  });
  it.each([[0], [4], []])("rejects an invalid page selection %j", async pages => {
    await expect(extractMentorPdfPages(await fixture(), pages)).rejects.toMatchObject({ statusCode: 400 });
  });
  it("rejects unsupported compression and Type3 fonts instead of copying unsafe resources", async () => {
    const compressed = await PDFDocument.load(await fixture());
    compressed.getPage(1).node.set(PDFName.of("Contents"), compressed.context.register(compressed.context.stream(Buffer.from("unsafe"), { Filter: "LZWDecode" })));
    await expect(extractMentorPdfPages(await compressed.save(), [2])).rejects.toMatchObject({ statusCode: 400 });
    const typed = await PDFDocument.load(await fixture());
    const fonts = typed.getPage(1).node.Resources()!.lookup(PDFName.of("Font")) as import("pdf-lib").PDFDict;
    const font = typed.context.lookup(fonts.entries()[0]![1]) as import("pdf-lib").PDFDict;
    font.set(PDFName.of("Subtype"), PDFName.of("Type3"));
    await expect(extractMentorPdfPages(await typed.save(), [2])).rejects.toMatchObject({ statusCode: 400 });
  });
  it("normalizes page ranges without duplicates or unbounded expansion", () => {
    expect(parseMentorReviewPages("3-5, 1, 3")).toEqual([1,3,4,5]);
    for (const value of ["", "0", "5-2", "1-1000", "x", "1001"]) expect(() => parseMentorReviewPages(value)).toThrow();
  });
  it("requires an exact excerpt preview and keeps external PDFs from asserting source references", () => {
    const input = { projectId: randomUUID(), mentorId: randomUUID(), clientKey: randomUUID(), source: "SNAPSHOT", manuscriptSnapshotId: randomUUID(), compilationId: randomUUID(), reviewScope: { mode: "EXCERPT", pages: [2] } };
    expect(mentorManuscriptSendSchema.safeParse(input).success).toBe(false);
    expect(mentorManuscriptSendSchema.safeParse({ ...input, previewChecksum: "a".repeat(64) }).success).toBe(true);
    expect(mentorManuscriptSendSchema.safeParse({ ...input, previewChecksum: "a".repeat(64), reviewScope: { mode: "EXCERPT", pages: [2,2] } }).success).toBe(false);
    expect(mentorManuscriptSendSchema.safeParse({ ...input, source: "PDF" }).success).toBe(false);
  });
  it("pins source ranges to the same shared outline parser and redacts origin identifiers", () => {
    const manifest = { files: [{ kind: "TEXT", path: "main.tex", text: "\\section{Method}\nTask\n\\subsection{Data}\nSource\n\\section{Result}\nFindings" }] } as unknown as ManuscriptManifest;
    expect(manuscriptReviewSections(manifest)).toEqual([{ filePath: "main.tex", title: "Method", fromLine: 1, toLine: 4 }, { filePath: "main.tex", title: "Data", fromLine: 3, toLine: 4 }, { filePath: "main.tex", title: "Result", fromLine: 5, toLine: 6 }]);
    const view = mentorReviewScopeView({ mode: "EXCERPT", pages: [2], snapshotId: "private-snapshot", compilationId: "private-compilation", compilerConfiguration: "private-configuration", sourceVersion: 3 });
    expect(view).toEqual({ mode: "EXCERPT", pages: [2], sourceVersion: 3 });
  });
});
