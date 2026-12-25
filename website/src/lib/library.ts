// Dynamic Content Library: user-uploaded items persisted in IndexedDB, with JSON manifest export/import.
export type LibKind = "book" | "doc" | "comic" | "video" | "slides" | "guide" | "story";
export type LibItem = {
  id: string;
  kind: LibKind;
  title: string;
  description: string;
  addedAt: string;
  mime: string;
  text?: string;        // for text-ish content (md/txt/json)
  dataUrl?: string;     // for binary content (pdf/images/small videos)
  url?: string;         // external link
};
const DB = "aizp-library-v1", STORE = "items";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE, { keyPath: "id" }); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function tx(mode: IDBTransactionMode) {
  const db = await open();
  return db.transaction(STORE, mode).objectStore(STORE);
}
export async function listItems(): Promise<LibItem[]> {
  const st = await tx("readonly");
  return new Promise((res, rej) => {
    const rq = st.getAll();
    rq.onsuccess = () => res((rq.result as LibItem[]).sort((a, b) => b.addedAt.localeCompare(a.addedAt)));
    rq.onerror = () => rej(rq.error);
  });
}
export async function putItem(item: LibItem) { const st = await tx("readwrite"); return new Promise((res, rej) => { const r = st.put(item); r.onsuccess = () => res(true); r.onerror = () => rej(r.error); }); }
export async function deleteItem(id: string) { const st = await tx("readwrite"); return new Promise((res, rej) => { const r = st.delete(id); r.onsuccess = () => res(true); r.onerror = () => rej(r.error); }); }
export async function clearLibrary() { const st = await tx("readwrite"); return new Promise((res, rej) => { const r = st.clear(); r.onsuccess = () => res(true); r.onerror = () => rej(r.error); }); }
export async function exportManifest(): Promise<string> {
  const items = await listItems();
  return JSON.stringify({ aizpLibraryManifest: 1, exportedAt: new Date().toISOString(), items }, null, 2);
}
export async function importManifest(text: string): Promise<number> {
  const parsed = JSON.parse(text);
  if (!parsed || parsed.aizpLibraryManifest !== 1 || !Array.isArray(parsed.items)) throw new Error("Unrecognized library manifest JSON");
  for (const it of parsed.items as LibItem[]) await putItem({ ...it, id: it.id || crypto.randomUUID() });
  return parsed.items.length;
}
export function fileToText(f: File): Promise<string> { return f.text(); }
export function fileToDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
}
export const KINDS: LibKind[] = ["book", "doc", "comic", "video", "slides", "guide", "story"];
