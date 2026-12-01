import { Worker } from "node:worker_threads";
import { AppError } from "../../common/exceptions/app-error.js";

// Developer-owned worker code only. PDFs and page choices are structured data, never code.
const excerptWorker = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream } = require('pdf-lib');
const { inflateSync } = require('node:zlib');
(async () => {
  const source = await PDFDocument.load(new Uint8Array(workerData.bytes), { ignoreEncryption:false, updateMetadata:false, throwOnInvalidObject:true });
  const pages = workerData.pages, count = source.getPageCount();
  if (!pages.length || pages.length > 100 || pages.some(page => !Number.isInteger(page) || page < 1 || page > count)) throw Error('Selected pages are outside the compiled PDF (1–' + count + ').');
  const operators = new Set(('q Q cm w J j M d ri i gs m l c v y h re S s f F f* B B* b b* n W W* BT ET Tc Tw Tz TL Tf Tr Ts Td TD Tm T* Tj TJ '+"'"+' " d0 d1 CS cs SC SCN sc scn G g RG rg K k sh Do MP DP BMC BDC EMC BX EX').split(' '));
  const denied = new Set(['Metadata','PieceInfo','Annots','AA','A','JS','JavaScript','OpenAction','AdditionalActions','Names','Outlines','EmbeddedFiles','EF','AF','Filespec','StructTreeRoot','StructParent','StructParents','ActualText','Alt','Thumb','B','PresSteps','OC']);
  // Retain only supported rendering fields. Unknown application dictionaries can carry hidden text.
  const renderingKeys = new Set(('Type Subtype BaseFont Name Encoding BaseEncoding Differences FirstChar LastChar Widths FontDescriptor ToUnicode DescendantFonts CIDSystemInfo Registry Ordering Supplement CIDToGIDMap DW W DW2 W2 FontName FontFamily FontStretch FontWeight Flags FontBBox ItalicAngle Ascent Descent Leading CapHeight XHeight StemV StemH AvgWidth MaxWidth MissingWidth FontFile FontFile2 FontFile3 Length Length1 Length2 Length3 Filter DecodeParms Predictor Colors BitsPerComponent Columns Width Height ColorSpace Decode ImageMask Mask SMask Matte Interpolate Intent SMaskInData BBox Matrix FormType Resources Group S CS I K Font XObject ExtGState Shading Pattern PatternType PaintType TilingType XStep YStep ShadingType Background Domain Function Extend Coords BitsPerCoordinate BitsPerFlag VerticesPerRow FunctionType Range Size BitsPerSample Order Encode Bounds C0 C1 N Functions Function OP op OPM CA ca AIS BM TK LW LC LJ ML D RI FL SM SA TR TR2 HT HTP BlackPointCompensation BG BG2 UCR UCR2 BC G TR').split(' '));
  const visited = new Set(), validatedResources = new Set();
  const lookup = value => source.context.lookup(value);
  const name = value => { const object=lookup(value); return object instanceof PDFName ? object.decodeText() : undefined; };
  let decodedBytes=0;
  const decode = stream => {
    const filter=stream.dict.lookup(PDFName.of('Filter'));
    const filters=filter instanceof PDFArray ? filter.asArray().map(name) : filter ? [name(filter)] : [];
    if(filters.length>1 || filters.some(filter=>!['FlateDecode','Fl'].includes(filter)))throw Error('Unsupported PDF compression for safe excerpts. Send the full PDF instead.');
    const parameters=stream.dict.lookup(PDFName.of('DecodeParms'));
    if(parameters && (!(parameters instanceof PDFDict) || Number(parameters.get(PDFName.of('Predictor'))?.toString() || 1)!==1))throw Error('Unsupported PDF content predictor');
    const bytes=filters.length ? inflateSync(stream.contents,{maxOutputLength:10*1024*1024}) : stream.contents;
    decodedBytes+=bytes.length; if(bytes.length>10*1024*1024 || decodedBytes>32*1024*1024)throw Error('PDF content exceeded the excerpt processing limit');
    return Buffer.from(bytes).toString('latin1');
  };
  // Tokenize PDF strings/comments as opaque operands. Never mistake their contents for resource uses.
  function content(text) {
    const used = new Map(), cuts = []; let i=0, start=0, operands=[];
    while (i < text.length) {
      if (/\s|\x00/.test(text[i])) { i++; continue; }
      if (text[i] === '%') { while (i<text.length && !/[\r\n]/.test(text[i])) i++; continue; }
      if (text[i] === '(') { let depth=1; i++; while(i<text.length && depth) { if(text[i]==='\\') i+=2; else { if(text[i]==='(')depth++; if(text[i]===')')depth--; i++; } } if(depth) throw Error('Unsupported PDF string'); operands.push(null); continue; }
      if (text[i] === '<' && text[i+1] !== '<') { i++; while(i<text.length && text[i]!=='>')i++; if(i===text.length)throw Error('Unsupported PDF hex string'); i++; operands.push(null); continue; }
      if ('[]<>'.includes(text[i])) { i++; continue; }
      if (text[i] === '/') { const from=++i; while(i<text.length && !/[\s\x00\[\]<>()\/%]/.test(text[i]))i++; operands.push(text.slice(from,i).replace(/#([a-f0-9]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))); continue; }
      const from=i; while(i<text.length && !/[\s\x00\[\]<>()\/%]/.test(text[i]))i++;
      if(i===from)throw Error('Unsupported PDF token'); const word=text.slice(from,i);
      if (/^[+\-]?(?:\d*\.)?\d+$/.test(word) || ['true','false','null'].includes(word)) { operands.push(null); continue; }
      if (!operators.has(word)) throw Error('This PDF uses an unsupported content operator. Send the full PDF instead.');
      if (['MP','DP','BMC','BDC','EMC'].includes(word)) cuts.push([start,i]);
      const category = {Tf:'Font',Do:'XObject',gs:'ExtGState',CS:'ColorSpace',cs:'ColorSpace',sh:'Shading',SCN:'Pattern',scn:'Pattern'}[word];
      if(category) { const bucket=used.get(category)||new Set(); for(const operand of operands)if(typeof operand==='string')bucket.add(operand); used.set(category,bucket); }
      start=i; operands=[];
    }
    for (const [a,b] of cuts.reverse()) text=text.slice(0,a)+'\n'+text.slice(b);
    return { text, used };
  }
  function pruneResources(resources, used) {
    const result=source.context.obj({}); validatedResources.add(result);
    if(!(resources instanceof PDFDict))return result;
    for(const [category,names] of used) {
      const original=resources.lookup(PDFName.of(category)); if(!(original instanceof PDFDict))continue;
      const selected=source.context.obj({});
      for(const [key,value] of original.entries())if(names.has(key.decodeText())) { scrub(value); selected.set(key,value); }
      result.set(PDFName.of(category),selected);
    }
    return result;
  }
  function scrub(raw) {
    const object=lookup(raw); if(!object || visited.has(object))return; visited.add(object);
    if(object instanceof PDFRawStream) {
      const subtype=name(object.dict.get(PDFName.of('Subtype'))), type=name(object.dict.get(PDFName.of('Type')));
      if(subtype==='Form' || type==='Pattern') {
        const parsed=content(decode(object)), resources=object.dict.lookup(PDFName.of('Resources'));
        object.contents=Buffer.from(parsed.text,'latin1'); object.dict.delete(PDFName.of('Filter')); object.dict.delete(PDFName.of('DecodeParms'));
        object.dict.set(PDFName.of('Length'),source.context.obj(object.contents.length));
        object.dict.set(PDFName.of('Resources'),pruneResources(resources,parsed.used));
      }
      if(subtype==='Image') {
        const filter=object.dict.lookup(PDFName.of('Filter'));
        const filters=filter instanceof PDFArray ? filter.asArray().map(name) : filter ? [name(filter)] : [];
        if(filters.some(value=>!['FlateDecode','Fl'].includes(value)))throw Error('Encoded images with embedded metadata are not supported for safe excerpts.');
      }
      scrub(object.dict); return;
    }
    if(object instanceof PDFArray) { for(const value of object.asArray())scrub(value); return; }
    if(!(object instanceof PDFDict))return;
    if(name(object.get(PDFName.of('Subtype')))==='Type3')throw Error('Type3 fonts are not supported for safe excerpts. Send the full PDF instead.');
    if(['Page','Pages','Catalog','Filespec'].includes(name(object.get(PDFName.of('Type')))))throw Error('Unsupported page-linked PDF resource');
    for(const [key,value] of object.entries()) { if(denied.has(key.decodeText()) || !renderingKeys.has(key.decodeText()) || key.decodeText()==='Resources' && !validatedResources.has(lookup(value)))object.delete(key); else if(key.decodeText()!=='Resources')scrub(value); }
  }
  for (const number of pages) {
    const page=source.getPage(number-1), raw=page.node.Contents();
    const streams=raw instanceof PDFArray ? raw.asArray().map(lookup) : raw ? [lookup(raw)] : [];
    const text=streams.map(stream=>{ if(!(stream instanceof PDFRawStream))throw Error('Unsupported PDF content stream'); return decode(stream); }).join('\n');
    const parsed=content(text), resources=page.node.Resources();
    page.node.set(PDFName.of('Resources'),pruneResources(resources,parsed.used));
    page.node.set(PDFName.of('Contents'),source.context.register(source.context.flateStream(Buffer.from(parsed.text,'latin1'))));
    const allowed=new Set(['Type','Parent','Resources','MediaBox','CropBox','BleedBox','TrimBox','ArtBox','Contents','Rotate','UserUnit']);
    for(const [key] of page.node.entries())if(!allowed.has(key.decodeText()))page.node.delete(key);
  }
  const output=await PDFDocument.create();
  for(const page of await output.copyPages(source,pages.map(page=>page-1)))output.addPage(page);
  output.setProducer('LumiGap excerpt v1'); output.setCreator('LumiGap'); output.setCreationDate(new Date(0)); output.setModificationDate(new Date(0));
  const bytes=await output.save({useObjectStreams:false});
  if(bytes.length>20*1024*1024)throw Error('Extracted PDF exceeds its size limit');
  parentPort.postMessage({ok:true,bytes,count});
})().catch(error=>parentPort.postMessage({ok:false,message:String(error.message).slice(0,180)}));
`;

let active = 0;
export async function extractMentorPdfPages(bytes: Uint8Array, pages: number[]): Promise<{ bytes: Buffer; originalPageCount: number }> {
  if (active >= 2) throw AppError.tooMany("PDF extraction is busy. Try again shortly.");
  if (bytes.length > 20 * 1024 * 1024) throw AppError.badRequest("Compiled PDF exceeds the excerpt processing limit.");
  active++;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(excerptWorker, { eval: true, execArgv: [], env: {}, workerData: { bytes, pages }, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } });
      let done = false;
      const finish = (error?: Error, value?: { bytes: Buffer; originalPageCount: number }) => { if (done) return; done = true; clearTimeout(timer); void worker.terminate(); if (error) reject(error); else resolve(value!); };
      const timer = setTimeout(() => finish(AppError.serviceUnavailable("PDF extraction timed out. Your manuscript is retained.")), 15000);
      worker.once("error", () => finish(AppError.serviceUnavailable("PDF extraction is temporarily unavailable.")));
      worker.once("exit", () => { if (!done) finish(AppError.serviceUnavailable("PDF extraction could not finish.")); });
      worker.on("message", message => message?.ok ? finish(undefined, { bytes: Buffer.from(message.bytes), originalPageCount: message.count }) : finish(AppError.badRequest(message?.message || "Could not extract the selected PDF pages.")));
    });
  } finally { active--; }
}
