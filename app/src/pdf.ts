// toPdf(scene, options): a chart's shapes (scene.ts) as a one-page PDF, the
// same drawing as the SVG, for printing.
//
// A standard PDF (1.6), made to the rules of PDF/X-4 apart from its output
// intent (an embedded CMYK profile, left out to keep the file small and the
// site simple):
//   - greys (red, green and blue equal) in DeviceGray, so a print shop's
//     conversion to ink prints them with black alone, crisp and neutral;
//   - club colours as sRGB, tagged with the ICC's sRGB profile;
//   - the page at the paper size, with the trim box on its edge (the
//     chart has no bleed: its edges are white), and the drawing, laid
//     out on A3, scaled to it;
//   - a file ID, and the title, dates and producer in both the document
//     information and XMP metadata;
//   - the chart tagged as one figure, described in words, in a document
//     whose language is set and whose title is shown.
// Text is already outlines, so there are no fonts.

import { type Layer, type Path, type Scene, isGrey, placement, rgb } from "./scene.ts";

export interface PdfOptions {
  /** The ICC sRGB profile (sRGB2014.icc), for the club colours. */
  srgb: Uint8Array;
  /** When the file is made (default: now). */
  date?: Date;
  /** 16 bytes identifying the file (default: random). */
  id?: Uint8Array;
  /** The document's language (default: British English). */
  lang?: string;
}

const PRODUCER = "Oxford Bumps Charts (oxfordbumpscharts.github.io)";
const PT_PER_MM = 72 / 25.4;

/** A number for PDF: up to `places` decimals, without trailing zeros. */
function num(n: number, places = 3): string {
  const s = Number(n.toFixed(places)).toString();
  return s === "-0" ? "0" : s;
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A text string, as UTF-16BE with its byte-order mark, in hex. */
function text(s: string): string {
  let out = "<FEFF";
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return out + ">";
}

function xml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A date for the document information: D:YYYYMMDDHHmmSSZ (in UTC). */
function pdfDate(d: Date): string {
  return "D:" + d.toISOString().slice(0, 19).replace(/[-T:]/g, "") + "Z";
}

/** A date for XMP: YYYY-MM-DDTHH:mm:SSZ (in UTC, the same moment). */
function xmpDate(d: Date): string {
  return d.toISOString().slice(0, 19) + "Z";
}

function uuid(id: Uint8Array): string {
  const h = hex(id);
  return `uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Setting a colour, for filling (`stroke` false) or stroking. */
function colour(hex: string, stroke: boolean): string {
  const [r, g, b] = rgb(hex).map((v) => num(v / 255, 4));
  if (isGrey(hex)) return `${r} ${stroke ? "G" : "g"}`;
  return stroke ? `/CS0 CS ${r} ${g} ${b} SC` : `/CS0 cs ${r} ${g} ${b} sc`;
}

/** A path's construction operators; quadratic curves become cubic ones. */
function construct(path: Path, out: string[]): void {
  let [cx, cy] = [0, 0];
  let [sx, sy] = [0, 0];
  for (const step of path) {
    switch (step[0]) {
      case "M":
        [cx, cy] = [step[1], step[2]];
        [sx, sy] = [cx, cy];
        out.push(`${num(cx)} ${num(cy)} m`);
        break;
      case "L":
        [cx, cy] = [step[1], step[2]];
        out.push(`${num(cx)} ${num(cy)} l`);
        break;
      case "Q": {
        const [, qx, qy, x, y] = step;
        const c1 = [cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy)];
        const c2 = [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y)];
        out.push(`${num(c1[0])} ${num(c1[1])} ${num(c2[0])} ${num(c2[1])} ${num(x)} ${num(y)} c`);
        [cx, cy] = [x, y];
        break;
      }
      case "C": {
        const [, x1, y1, x2, y2, x, y] = step;
        out.push(`${num(x1)} ${num(y1)} ${num(x2)} ${num(y2)} ${num(x)} ${num(y)} c`);
        [cx, cy] = [x, y];
        break;
      }
      case "Z":
        out.push("h");
        [cx, cy] = [sx, sy];
        break;
    }
  }
}

/**
 * The page's content: the scene, in the mm it was laid out in, y down,
 * scaled to the paper and centred on it (see placement()), within one
 * marked figure.
 */
function content(scene: Scene): string {
  const out: string[] = [];
  const { scale, dx, dy } = placement(scene);
  const k = PT_PER_MM * scale;
  const top = (scene.paper[1] - dy) * PT_PER_MM;
  out.push("q", `${num(k, 6)} 0 0 ${num(-k, 6)} ${num(dx * PT_PER_MM, 4)} ${num(top, 4)} cm`, "4 M", "/Figure <</MCID 0>> BDC");
  // Only what changes is set again.
  const state: Record<string, string> = {};
  const set = (key: string, op: string) => {
    if (state[key] !== op) out.push(op);
    state[key] = op;
  };
  for (const l of scene.layers as Layer[]) {
    const paths = l.paths.filter((p) => p.length);
    if (paths.length === 0) continue;
    if (l.fill) set("fill", colour(l.fill, false));
    if (l.stroke) {
      set("stroke", colour(l.stroke, true));
      set("width", `${num(l.width ?? 1, 4)} w`);
      set("cap", `${l.cap === "round" ? 1 : 0} J`);
      set("join", `${l.join === "round" ? 1 : 0} j`);
    }
    const paint = l.fill && l.stroke ? "B" : l.fill ? "f" : "S";
    for (const p of paths) {
      construct(p, out);
      out.push(paint);
    }
  }
  out.push("EMC", "Q");
  return out.join("\n") + "\n";
}

function metadata(scene: Scene, date: Date, id: Uint8Array): string {
  const when = xmpDate(date);
  return `<?xpacket begin="\u{FEFF}" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about=""
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:xmp="http://ns.adobe.com/xap/1.0/"
  xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
  xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/">
<dc:format>application/pdf</dc:format>
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xml(scene.title)}</rdf:li></rdf:Alt></dc:title>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(scene.description)}</rdf:li></rdf:Alt></dc:description>
<xmp:CreateDate>${when}</xmp:CreateDate>
<xmp:ModifyDate>${when}</xmp:ModifyDate>
<xmp:MetadataDate>${when}</xmp:MetadataDate>
<xmp:CreatorTool>${PRODUCER}</xmp:CreatorTool>
<pdf:Producer>${PRODUCER}</pdf:Producer>
<pdf:Trapped>False</pdf:Trapped>
<xmpMM:DocumentID>${uuid(id)}</xmpMM:DocumentID>
<xmpMM:InstanceID>${uuid(id)}</xmpMM:InstanceID>
<xmpMM:VersionID>1</xmpMM:VersionID>
<xmpMM:RenditionClass>default</xmpMM:RenditionClass>
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

export async function toPdf(scene: Scene, options: PdfOptions): Promise<Uint8Array<ArrayBuffer>> {
  const date = options.date ?? new Date();
  const id = options.id ?? crypto.getRandomValues(new Uint8Array(16));
  const lang = options.lang ?? "en-GB";
  const enc = new TextEncoder();
  const [w, h] = [num(scene.paper[0] * PT_PER_MM, 4), num(scene.paper[1] * PT_PER_MM, 4)];
  const box = `[0 0 ${w} ${h}]`;

  // The objects, numbered from 1.
  const objects: (string | [string, Uint8Array])[] = [];
  const add = (o: string | [string, Uint8Array]) => objects.push(o);
  const stream = (dict: string, data: Uint8Array): [string, Uint8Array] => [`<<${dict} /Length ${data.length}>>`, data];

  const [CATALOG, PAGES, PAGE, CONTENT, SRGB, METADATA, STRUCT_ROOT, DOCUMENT, FIGURE, INFO] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const ref = (n: number) => `${n} 0 R`;
  add(`<</Type /Catalog /Pages ${ref(PAGES)} /Metadata ${ref(METADATA)} /MarkInfo <</Marked true>> ` +
    `/StructTreeRoot ${ref(STRUCT_ROOT)} /Lang (${lang}) /ViewerPreferences <</DisplayDocTitle true>>>>`);
  add(`<</Type /Pages /Kids [${ref(PAGE)}] /Count 1>>`);
  add(`<</Type /Page /Parent ${ref(PAGES)} /MediaBox ${box} /TrimBox ${box} ` +
    `/Resources <</ColorSpace <</CS0 [/ICCBased ${ref(SRGB)}]>>>> /Contents ${ref(CONTENT)} /StructParents 0 /Tabs /S>>`);
  add(stream(" /Filter /FlateDecode", await deflate(enc.encode(content(scene)))));
  add(stream(" /N 3 /Alternate /DeviceRGB /Filter /FlateDecode", await deflate(options.srgb)));
  add(stream(" /Type /Metadata /Subtype /XML", enc.encode(metadata(scene, date, id))));
  add(`<</Type /StructTreeRoot /K ${ref(DOCUMENT)} /ParentTree <</Nums [0 [${ref(FIGURE)}]]>> /ParentTreeNextKey 1>>`);
  add(`<</Type /StructElem /S /Document /P ${ref(STRUCT_ROOT)} /K [${ref(FIGURE)}]>>`);
  add(`<</Type /StructElem /S /Figure /P ${ref(DOCUMENT)} /Pg ${ref(PAGE)} /K 0 ` +
    `/Alt ${text(scene.description)} /A <</O /Layout /BBox ${box}>>>>`);
  add(`<</Title ${text(scene.title)} /Producer ${text(PRODUCER)} /Creator ${text(PRODUCER)} ` +
    `/CreationDate (${pdfDate(date)}) /ModDate (${pdfDate(date)}) /Trapped /False>>`);

  // The file: header, objects, cross-reference table and trailer.
  const parts: Uint8Array[] = [];
  let length = 0;
  const write = (p: string | Uint8Array) => {
    const bytes = typeof p === "string" ? enc.encode(p) : p;
    parts.push(bytes);
    length += bytes.length;
  };
  // The second line's bytes above 127 mark the file as binary.
  write("%PDF-1.6\n");
  write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(length);
    write(`${i + 1} 0 obj\n`);
    if (typeof o === "string") write(o);
    else {
      write(`${o[0]}\nstream\n`);
      write(o[1]);
      write("\nendstream");
    }
    write("\nendobj\n");
  });
  const xref = length;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const off of offsets) write(`${String(off).padStart(10, "0")} 00000 n \n`);
  write(`trailer\n<</Size ${objects.length + 1} /Root ${ref(CATALOG)} /Info ${ref(INFO)} /ID [<${hex(id)}> <${hex(id)}>]>>\n`);
  write(`startxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
