/** Only a positive match can block sending. Image-only PDFs still require manual review. */
export async function readCompiledCover(data: Uint8Array): Promise<string> {
  try {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({
      data: new Uint8Array(data), disableFontFace: true, useSystemFonts: false,
      useWasm: false, useWorkerFetch: false, verbosity: 0,
    });
    try {
      const document = await task.promise;
      const { items } = await (await document.getPage(1)).getTextContent();
      return items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("");
    } finally {
      await task.destroy();
    }
  } catch {
    return "";
  }
}
