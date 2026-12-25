import React, { useEffect, useState } from "react";
import { fetchJSON, fetchText, TUTORIAL_FILES } from "../lib/content";
import type { Curriculum } from "../lib/content";
import { Markdown } from "../lib/markdown";
import { Card, SectionTitle } from "../components/ui";
import { markVisited } from "../lib/store";

export default function Tutorials() {
  const [file, setFile] = useState(TUTORIAL_FILES[0].file);
  const [src, setSrc] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { markVisited("tutorials:" + file); fetchText("content/tutorials/" + file).then(setSrc).catch(() => setSrc("# Could not load this part\n\nThe content file is missing from /content/tutorials. Check the deployment or read the markdown file in the repository under tutorials/.")); }, [file]);
  const cur = useCurriculum();
  const needle = q.trim().toLowerCase();
  const parts = TUTORIAL_FILES.filter((p) => !needle || p.title.toLowerCase().includes(needle) || (src && file === p.file));
  return (
    <div>
      <SectionTitle kicker="Tutorial series" title="Build AskMyDocs, part by part">
        Every implementation step uses the same rhythm: The Target → The Concept → The Implementation → The Verification. {cur && <span>{cur.series.sampleDataNotice}</span>}
      </SectionTitle>
      <input aria-label="Filter parts" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter parts…" className="mb-4 w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal focus:outline-none" />
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-2 lg:max-h-[70vh] lg:overflow-y-auto">
          {parts.map((p) => (
            <button key={p.file} onClick={() => setFile(p.file)}
              className={"block w-full rounded-lg border px-3 py-2 text-left text-sm " + (file === p.file ? "border-teal bg-surface font-semibold text-teal" : "border-slate-200 bg-white hover:border-teal")}>
              {p.title}
            </button>
          ))}
        </aside>
        <Card className="max-w-4xl overflow-x-auto">
          {src ? <Markdown source={src} /> : <p className="text-slate-500">Loading part…</p>}
        </Card>
      </div>
    </div>
  );
}
function useCurriculum() {
  const [cur, setCur] = useState<Curriculum | null>(null);
  useEffect(() => { fetchJSON<Curriculum>("content/book-modules.json").then(setCur).catch(() => {}); }, []);
  return cur;
}
