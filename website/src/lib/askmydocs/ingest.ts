// AskMyDocs upload ingestion — turns uploaded files into indexable documents,
// entirely in the browser with zero new dependencies:
//   md / txt / csv / json / py / js / ts (+jsx/tsx)  -> text passthrough
//   html / htm                                        -> tag-stripped text
//   pdf                                               -> stream inflate + text-op extraction (DecompressionStream)
//   docx / pptx / xlsx                                -> OOXML zip entries (central-directory unzip, deflate-raw inflate)
//   mp4 / webm / mp3 / wav / m4a / ogg (media)        -> honest stub: stored + reported, never text-indexed
// Session-only: uploads live in the in-memory index until the page is reloaded or cleared.

export interface Extracted {
  name: string;
  mime: string;
  size: number;
  kind: "text" | "media";
  title: string;
  text: string;
  note?: string;
}
export interface UploadedDoc {
  docId: string;
  title: string;
  text: string;
  name: string;
  kind: "text" | "media";
  chunks: number;
  note?: string;
}

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

export const ACCEPTED_EXT = [
  ".md", ".markdown", ".txt", ".csv", ".json", ".py", ".js", ".ts", ".jsx", ".tsx",
  ".html", ".htm", ".pdf", ".docx", ".pptx", ".xlsx",
  ".mp4", ".webm", ".mov", ".mp3", ".wav", ".m4a", ".ogg", ".oga", ".flac",
];
export const ACCEPT_ATTR = ACCEPTED_EXT.join(",") + ",text/*,video/*,audio/*";
const MEDIA_EXT = new Set([".mp4", ".webm", ".mov", ".mp3", ".wav", ".m4a", ".ogg", ".oga", ".flac"]);

function ext(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

export function slugDocId(name: string, existing: Set<string>): string {
  const stem = name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "upload";
  let id = `up-${stem}`;
  let n = 2;
  while (existing.has(id)) id = `up-${stem}-${n++}`;
  existing.add(id);
  return id;
}

// ---------------- zip (central directory + DecompressionStream) ----------------
async function inflateRawBytes(data: Uint8Array, format: "deflate-raw" | "deflate"): Promise<Uint8Array> {
  const ds = new DecompressionStream(format);
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip archive (missing end-of-central-directory)");
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count && off + 46 <= buf.byteLength; n++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const compSize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commLen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nameLen));
    if (compSize > 0 && lho + 30 <= buf.byteLength) {
      const lhNameLen = dv.getUint16(lho + 26, true);
      const lhExtraLen = dv.getUint16(lho + 28, true);
      const dataStart = lho + 30 + lhNameLen + lhExtraLen;
      const data = u8.subarray(dataStart, Math.min(dataStart + compSize, buf.byteLength));
      try {
        out.set(name, method === 0 ? data : await inflateRawBytes(data, "deflate-raw"));
      } catch { /* skip unreadable entry */ }
    }
    off += 46 + nameLen + extraLen + commLen;
  }
  return out;
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return XML_ENTITIES[body] ?? m;
  });
}
function stripTags(xml: string): string {
  return xml
    .replace(/<w:tab\s*\/>/g, "\t").replace(/<w:br\s*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n\n").replace(/<\/a:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function docxText(buf: ArrayBuffer): Promise<{ title: string; text: string }> {
  const zip = await unzip(buf);
  const doc = zip.get("word/document.xml");
  if (!doc) throw new Error("docx is missing word/document.xml");
  const text = decodeEntities(stripTags(new TextDecoder().decode(doc)));
  const props = zip.get("docProps/core.xml");
  let title = "";
  if (props) title = decodeEntities(stripTags(new TextDecoder().decode(props)).split("\n")[0] ?? "").replace(/^.*?<dc:title>/, "").split("<")[0];
  return { title: title.trim() || text.split("\n")[0]?.slice(0, 120) || "Uploaded document", text };
}

async function pptxText(buf: ArrayBuffer, name: string): Promise<{ title: string; text: string }> {
  const zip = await unzip(buf);
  const slides = [...zip.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => (parseInt(a.match(/(\d+)/)![1], 10)) - (parseInt(b.match(/(\d+)/)![1], 10)));
  if (!slides.length) throw new Error("pptx contains no slides");
  const parts = slides.map((k, i) => {
    const xml = new TextDecoder().decode(zip.get(k)!);
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeEntities(m[1]));
    return `Slide ${i + 1}: ${runs.join(" ").replace(/\s+/g, " ").trim()}`;
  });
  return { title: name.replace(/\.[^.]+$/, ""), text: parts.join("\n\n") };
}

async function xlsxText(buf: ArrayBuffer): Promise<{ title: string; text: string }> {
  const zip = await unzip(buf);
  const shared = zip.get("xl/sharedStrings.xml");
  if (!shared) throw new Error("xlsx has no shared strings (empty workbook?)");
  const values = [...new TextDecoder().decode(shared).matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeEntities(m[1]));
  return { title: "Uploaded spreadsheet", text: values.join("\n") };
}

// ---------------- pdf ----------------
function pdfUnescape(s: string): string {
  return s.replace(/\\(\d{1,3})|\\([nrtbf()\\])/g, (_m, oct: string | undefined, ch: string | undefined) => {
    if (oct !== undefined) return String.fromCharCode(parseInt(oct, 8));
    return { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" }[ch!] ?? ch!;
  });
}

async function pdfText(buf: ArrayBuffer): Promise<{ title: string; text: string; note?: string }> {
  const u8 = new Uint8Array(buf);
  const latin = new TextDecoder("latin1");
  const raw = latin.decode(buf);
  const out: string[] = [];
  let idx = 0;
  for (;;) {
    const s = raw.indexOf("stream", idx);
    if (s < 0) break;
    let start = s + 6;
    if (raw[start] === "\r") start += 1;
    if (raw[start] === "\n") start += 1;
    const e = raw.indexOf("endstream", start);
    if (e < 0) break;
    idx = e + 9;
    const chunk = u8.subarray(start, e);
    if (chunk.length < 8) continue;
    let content: string | null = null;
    try { content = latin.decode(await inflateRawBytes(chunk, "deflate")); } catch {
      try { content = latin.decode(await inflateRawBytes(chunk, "deflate-raw")); } catch { content = latin.decode(chunk); }
    }
    // Text operators: (…) Tj / (…) ' / (…) " and [ (…) … (…) ] TJ
    for (const m of content.matchAll(/\[((?:[^\][\\]|\\.)*)\]\s*TJ/g)) {
      for (const g of m[1].matchAll(/\(((?:\\.|[^\\()])*)\)/g)) out.push(pdfUnescape(g[1]));
      out.push(" ");
    }
    for (const m of content.matchAll(/\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")/g)) out.push(pdfUnescape(m[1]));
    out.push("\n");
  }
  const text = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const titleM = raw.match(/\/Title\s*\(((?:\\.|[^\\()])*)\)/);
  const title = titleM ? pdfUnescape(titleM[1]).trim() : "";
  return {
    title: title || "Uploaded PDF",
    text,
    note: text.length < 40 ? "little or no extractable text layer (scanned image PDF?) — indexed with metadata only" : undefined,
  };
}

// ---------------- html ----------------
function htmlText(html: string, name: string): { title: string; text: string } {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote|pre|table|ul|ol)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n");
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1M = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const text = decodeEntities(cleaned.replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n")).trim();
  const clean = (s?: string) => decodeEntities((s ?? "").replace(/<[^>]+>/g, "").trim()).slice(0, 120);
  return { title: clean(titleM?.[1]) || clean(h1M?.[1]) || name.replace(/\.[^.]+$/, ""), text };
}

// ---------------- entry point ----------------
export async function extractText(file: File): Promise<Extracted> {
  const name = file.name || "upload";
  const e = ext(name);
  const mime = file.type || "";
  const size = file.size;
  if (size > MAX_UPLOAD_BYTES) throw new Error(`file exceeds the ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB in-browser limit`);
  if (MEDIA_EXT.has(e) || mime.startsWith("video/") || mime.startsWith("audio/")) {
    return {
      name, mime, size, kind: "media",
      title: name.replace(/\.[^.]+$/, ""),
      text: `# ${name}\n\nMedia file (${mime || e || "unknown type"}, ${size} bytes). This file type has no extractable text layer in the browser engine, so it is stored and reported for reference but never text-indexed.`,
      note: "media — stored for reference, not text-indexed",
    };
  }
  let title = name.replace(/\.[^.]+$/, "");
  let text = "";
  let note: string | undefined;
  if (e === ".pdf") {
    const r = await pdfText(await file.arrayBuffer());
    title = r.title || title; text = r.text; note = r.note;
  } else if (e === ".docx") {
    const r = await docxText(await file.arrayBuffer());
    title = r.title || title; text = r.text;
  } else if (e === ".pptx") {
    const r = await pptxText(await file.arrayBuffer(), name);
    title = r.title; text = r.text;
  } else if (e === ".xlsx") {
    const r = await xlsxText(await file.arrayBuffer());
    title = r.title; text = r.text;
    note = "best-effort extraction (shared string values)";
  } else if (e === ".html" || e === ".htm") {
    const r = htmlText(await file.text(), name);
    title = r.title; text = r.text;
  } else {
    // md / txt / csv / json / code and anything text-like
    text = await file.text();
    if (e === ".json") { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* index raw */ } }
    const h1 = text.match(/^#\s+(.+)$/m);
    if (h1) title = h1[1].trim().slice(0, 120);
  }
  if (!text.trim()) throw new Error("no content could be extracted from this file");
  return { name, mime, size, kind: "text", title, text, note };
}

/** Turn an extraction into an engine Doc with a collision-safe docId. */
export function toDoc(ex: Extracted, existingIds: Set<string>): { docId: string; title: string; text: string } {
  return { docId: slugDocId(ex.name, existingIds), title: ex.title, text: ex.text };
}
