import React, { useEffect, useState } from "react";
import { Card, Badge, SectionTitle, Button } from "../components/ui";
import { Markdown } from "../lib/markdown";
import { listItems, putItem, deleteItem, exportManifest, importManifest, clearLibrary, fileToText, fileToDataUrl, KINDS } from "../lib/library";
import type { LibItem, LibKind } from "../lib/library";
import { markVisited } from "../lib/store";

export default function Library() {
  const [items, setItems] = useState<LibItem[]>([]);
  const [kind, setKind] = useState<LibKind>("doc");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [link, setLink] = useState("");
  const [reading, setReading] = useState<LibItem | null>(null);
  const [msg, setMsg] = useState("Library is stored locally in your browser (IndexedDB). Nothing is uploaded anywhere.");
  const refresh = () => listItems().then(setItems).catch(() => setMsg("IndexedDB unavailable — the library needs a modern browser context."));
  useEffect(() => { markVisited("library"); refresh(); }, []);
  async function onFiles(files: FileList | null) {
    if (!files || !files.length) return;
    let n = 0;
    for (const f of Array.from(files)) {
      const isText = /text|markdown|json/.test(f.type) || /\.(md|txt|json)$/i.test(f.name);
      const item: LibItem = {
        id: crypto.randomUUID(), kind, title: title || f.name, description: desc,
        addedAt: new Date().toISOString(), mime: f.type || "application/octet-stream",
        text: isText ? await fileToText(f) : undefined,
        dataUrl: !isText && f.size < 8_000_000 ? await fileToDataUrl(f) : undefined,
      };
      if (!item.text && !item.dataUrl) { setMsg(`${f.name} is larger than 8 MB and not text — skipped to keep the local store light.`); continue; }
      await putItem(item); n++;
    }
    setTitle(""); setDesc("");
    setMsg(`${n} item(s) added. ${msg}`); refresh();
  }
  async function doImport(f: File | undefined) {
    if (!f) return;
    try { const n = await importManifest(await f.text()); setMsg(`Imported ${n} item(s) from manifest.`); refresh(); }
    catch (e) { setMsg(`Import failed: ${(e as Error).message}`); }
  }
  const download = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <div>
      <SectionTitle kicker="Dynamic content" title="Library — upload, browse, export">
        Books, docs, comics, videos, slides, guides and stories: any of it can live here. Items persist in IndexedDB on this device; export a JSON manifest to move the whole library to another machine (the same manifest imports back).
      </SectionTitle>
      <Card className="mb-6">
        <p className="mb-3 text-sm text-slate-600" role="status">{msg}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-semibold text-slate-700">Kind
            <select value={kind} onChange={(e) => setKind(e.target.value as LibKind)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm">
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">Title (optional)
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" placeholder="defaults to filename" />
          </label>
          <label className="text-sm font-semibold text-slate-700">Description (optional)
            <input value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" />
          </label>
          <label className="text-sm font-semibold text-slate-700">Or a link (video/story URL)
            <input value={link} onChange={(e) => setLink(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" placeholder="https://…" />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white hover:bg-[#155a67]">
            Choose file(s) to add
            <input type="file" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
          </label>
          {link && <Button onClick={() => { putItem({ id: crypto.randomUUID(), kind, title: title || link, description: desc, addedAt: new Date().toISOString(), mime: "text/uri-list", url: link }).then(() => { setLink(""); setTitle(""); setDesc(""); refresh(); }); }}>Add link</Button>}
          <Button variant="outline" onClick={() => exportManifest().then((t) => download("aizp-library-manifest.json", t))}>Export manifest</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-teal px-4 py-2 text-sm font-semibold text-teal hover:bg-surface">
            Import manifest<input type="file" accept="application/json" className="hidden" onChange={(e) => doImport(e.target.files?.[0])} />
          </label>
          <Button variant="ghost" className="text-red-700" onClick={() => { if (confirm("Delete every library item on this device?")) clearLibrary().then(() => { setMsg("Library cleared."); refresh(); }); }}>Clear all</Button>
        </div>
      </Card>
      {items.length === 0 ? <Card><p className="text-sm text-slate-500">No items yet. Add a markdown note, a PDF chapter, a comic page or a link to a video — the manifest export moves them anywhere.</p></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it) => (
            <Card key={it.id}>
              <div className="flex items-center justify-between">
                <Badge tone="ink">{it.kind}</Badge>
                <span className="text-[11px] text-slate-400">{new Date(it.addedAt).toLocaleString()}</span>
              </div>
              <h3 className="mt-2 font-bold text-navy">{it.title}</h3>
              {it.description && <p className="mt-1 text-sm text-slate-600">{it.description}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {it.text && <Button variant="outline" className="text-xs" onClick={() => setReading(it)}>Read</Button>}
                {it.dataUrl && <a href={it.dataUrl} download={it.title} className="inline-flex items-center rounded-lg border border-teal px-3 py-2 text-xs font-semibold text-teal hover:bg-surface">Save file</a>}
                {it.url && <a href={it.url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-teal px-3 py-2 text-xs font-semibold text-teal hover:bg-surface">Open link</a>}
                <Button variant="ghost" className="text-xs text-red-700" onClick={() => deleteItem(it.id).then(refresh)}>Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {reading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={reading.title} onClick={() => setReading(null)}>
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-navy">{reading.title}</h2>
              <Button variant="ghost" onClick={() => setReading(null)}>Close</Button>
            </div>
            <Markdown source={reading.text ?? ""} />
          </div>
        </div>
      )}
    </div>
  );
}
