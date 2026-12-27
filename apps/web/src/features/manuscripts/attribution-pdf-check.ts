import type { DeclaredAuthorContact } from "@trend/shared-types";

export interface AuthorPdfIdentity {
  declared?: DeclaredAuthorContact[];
  anonymous: boolean;
  authors: string[];
  acknowledged: string[];
  affiliations: string[];
}

export interface PdfIdentityText {
  firstPage: string;
  text: string;
  metadata: string;
  author: string;
  incomplete: boolean;
}

const normalize = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/đ/g, "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Name matches are hints only. A customer field, citation or thank-you is not a byline.
export function inspectPdfIdentity(pdf: PdfIdentityText, authors: string[], acknowledged: string[], affiliations: string[]) {
  const cover = normalize(pdf.firstPage.split(/\b(?:abstract|introduction|acknowledge?ments?|references)\b|tóm tắt|lời cảm ơn/i)[0]!
    .replace(/(?:khách hàng|customer|client|we thank|cảm ơn)\s*:?[^\n]*/gi, ""));
  const full = " " + normalize(pdf.text + " " + pdf.metadata) + " ";
  const names = authors.map(normalize).filter(Boolean);
  let position = 0;
  const ordered = names.every(name => {
    const found = (" " + cover + " ").indexOf(" " + name + " ", position);
    if (found < 0) return false;
    position = found + name.length + 1;
    return true;
  });
  const contains = (values: string[]) => values.map(normalize).some(value => value && full.includes(" " + value + " "));
  return {
    bylineUncertain: !names.length || !ordered,
    incomplete: pdf.incomplete || !pdf.text.trim(),
    name: contains([...authors, ...acknowledged]),
    contact: /[\w.+-]+@\s*[\w.-]+\.\w+|\b\d{4}[- ]\d{4}[- ]\d{4}[- ][\dX]{4}\b/i.test(pdf.text + " " + pdf.metadata),
    institution: contains(affiliations),
    acknowledgements: /acknowledge?ments?|lời cảm ơn|we thank\b/i.test(pdf.text),
    metadata: !!pdf.author.trim() && !/^anonymous(?: authors?)?$/i.test(pdf.author.trim()),
  };
}

export async function readPdfIdentity(blob: Blob): Promise<PdfIdentityText> {
  const [{ getDocument, GlobalWorkerOptions }, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useWorkerFetch: false, useWasm: false, enableXfa: false });
  try {
    const doc = await task.promise;
    const { info, metadata } = await doc.getMetadata();
    const author = [(info as { Author?: string }).Author, metadata?.get("dc:creator")].filter(Boolean).join(" ");
    const pages: string[] = [];
    let incomplete = doc.numPages > 100;
    for (let i = 1; i <= Math.min(doc.numPages, 100); i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      const text = items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
      if (!text.trim()) incomplete = true;
      pages.push(text);
      page.cleanup();
    }
    return { firstPage: pages[0] ?? "", text: pages.join("\n"), metadata: JSON.stringify([info, metadata?.getRaw()]), author, incomplete };
  } finally {
    await task.destroy();
  }
}
