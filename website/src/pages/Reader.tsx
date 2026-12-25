import React, { useEffect, useMemo, useState } from "react";
import { fetchJSON } from "../lib/content";
import type { Curriculum } from "../lib/content";
import { Markdown } from "../lib/markdown";
import { Card, Badge, SectionTitle, Button } from "../components/ui";
import { markVisited, setSelfCheck } from "../lib/store";

type View = "book" | "labs" | "guide";
export default function Reader() {
  const [cur, setCur] = useState<Curriculum | null>(null);
  const [view, setView] = useState<View>("book");
  const [q, setQ] = useState("");
  const [rigor, setRigor] = useState<"applied" | "analytical" | "deepdive">("analytical");
  const [active, setActive] = useState(0);
  const [reveal, setReveal] = useState<Record<string, boolean>>({});
  useEffect(() => {
    fetchJSON<Curriculum>("content/book-modules.json").then(setCur).catch(console.error);
    const saved = localStorage.getItem("aizp.rigor") as "applied" | "analytical" | "deepdive" | null;
    if (saved) setRigor(saved);
    markVisited("read:book");
  }, []);
  useEffect(() => { localStorage.setItem("aizp.rigor", rigor); }, [rigor]);

  const mods = cur?.modules ?? [];
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return mods;
    return mods.filter((m) => JSON.stringify(m).toLowerCase().includes(needle) || (m as unknown as { lab?: unknown }).lab && JSON.stringify((m as unknown as { lab: unknown }).lab).toLowerCase().includes(needle));
  }, [mods, q]);
  const m = filtered[Math.min(active, Math.max(filtered.length - 1, 0))];

  return (
    <div>
      <SectionTitle kicker="Read online" title="Main book, labs and student guide">
        The full Draft Edition ships as PDF/DOCX on the Downloads page; this reader carries the per-module curriculum: outcomes, four-question blocks, rigor paths and pitfall labs. Search filters everything; the rigor toggle re-renders depth without duplicating text.
      </SectionTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input aria-label="Search modules" value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} placeholder="Search modules, terms, traps…" className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal focus:outline-none" />
        <div className="flex gap-1" role="group" aria-label="Rigor mode">
          {(cur?.series.rigorModes ?? []).map((r) => (
            <button key={r.id} onClick={() => setRigor(r.id as typeof rigor)} aria-pressed={rigor === r.id}
              className={"rounded-lg px-3 py-1.5 text-xs font-bold " + (rigor === r.id ? "bg-teal text-white" : "bg-surface text-slate-600 hover:text-teal")}>{r.name}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-2 lg:max-h-[70vh] lg:overflow-y-auto">
          <button onClick={() => setView("book")} className={"w-full rounded-lg px-3 py-2 text-left text-sm font-semibold " + (view === "book" ? "bg-navy text-white" : "bg-white border border-slate-200")}>Book modules ({mods.length})</button>
          <button onClick={() => setView("labs")} className={"w-full rounded-lg px-3 py-2 text-left text-sm font-semibold " + (view === "labs" ? "bg-navy text-white" : "bg-white border border-slate-200")}>Pitfall trap labs (12)</button>
          <button onClick={() => setView("guide")} className={"w-full rounded-lg px-3 py-2 text-left text-sm font-semibold " + (view === "guide" ? "bg-navy text-white" : "bg-white border border-slate-200")}>Student guide summary</button>
          {view === "book" && filtered.map((mm, i) => (
            <button key={mm.id} onClick={() => setActive(i)}
              className={"block w-full rounded-lg border px-3 py-2 text-left text-sm " + (m?.id === mm.id ? "border-teal bg-surface font-semibold text-teal" : "border-slate-200 bg-white hover:border-teal")}>
              <span className="font-bold">M{mm.num}</span> {mm.title}
            </button>
          ))}
        </aside>
        <section>
          {!m && <Card>Loading…</Card>}
          {m && view === "book" && (
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="ink">Module {m.num}</Badge>
                <Badge>{m.estMinutes} min</Badge>
                {m.prereqs.length === 0 ? <Badge tone="teal">No prerequisites — start here</Badge>
                  : <span className="text-xs font-semibold text-amber-700">⚠ Requires: {m.prereqs.map((p) => "Module " + p.replace("m", "")).join(", ")}</span>}
              </div>
              <h2 className="mt-3 text-2xl font-bold text-navy">{m.title}</h2>
              <p className="text-slate-500">{m.subtitle}</p>
              <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-teal">The four questions</h3>
              <div className="md mt-1">
                <p><strong>What it is.</strong> {m.fourQ.what}</p>
                <p><strong>Why it matters.</strong> {m.fourQ.why}</p>
                <p><strong>When to use it (and when not).</strong> {m.fourQ.when}</p>
                {(rigor === "analytical" || rigor === "deepdive") && <p><strong>How it works, step by step.</strong> {m.fourQ.how}</p>}
                {rigor === "applied" && <p><strong>How it works.</strong> <em>Switch to Analytical mode for the step-by-step mechanism.</em></p>}
              </div>
              {(rigor === "analytical" || rigor === "deepdive") && (<>
                <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-teal">Outcomes</h3>
                <ul className="ml-6 list-disc space-y-1 text-[15px]">{m.outcomes.map((o) => <li key={o}>{o}</li>)}</ul>
                <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-teal">Key terms</h3>
                <p className="text-[15px]">{m.keyTerms.join(" · ")}</p>
              </>)}
              {rigor === "deepdive" && (<>
                <h3 className="mt-5 text-sm font-bold uppercase tracking-wide text-teal">Deep-dive paths</h3>
                <div className="md"><p><strong>Applied.</strong> {m.rigor.applied}</p><p><strong>Analytical.</strong> {m.rigor.analytical}</p><p><strong>Deep-Dive.</strong> {m.rigor.deepdive}</p></div>
              </>)}
              <h3 className="mt-6 text-sm font-bold uppercase tracking-wide text-teal">Pitfall trap lab: {m.lab.name}</h3>
              <div className="md">
                <p><strong>Trap:</strong> {m.lab.trap}</p>
                <p><strong>Scenario.</strong> {m.lab.scenario}</p>
                <p><strong>Corrective move.</strong> {m.lab.fix}</p>
                <p><strong>Self-check.</strong> {m.lab.selfCheck.q} <button className="ml-2 text-xs font-bold text-teal underline" onClick={() => { setReveal((r) => ({ ...r, [m.id]: true })); setSelfCheck(m.lab.id, true); }}>{reveal[m.id] ? "" : "Reveal answer"}</button></p>
                {reveal[m.id] && <p className="rounded-lg bg-surface p-3"><strong>Answer.</strong> {m.lab.selfCheck.a}</p>}
              </div>
            </Card>
          )}
          {m && view === "labs" && (
            <Card>
              <h2 className="text-xl font-bold text-navy">Lab {String(m.num).padStart(2, "0")} — {m.lab.name}</h2>
              <div className="md">
                <p><strong>Module {m.num} — {m.title}</strong></p>
                <p><strong>Named trap:</strong> “{m.lab.trap}”.</p>
                <p><strong>Reproducible scenario.</strong> {m.lab.scenario}</p>
                <p><strong>Corrective derivation.</strong> {m.lab.fix}</p>
                <p><strong>Self-check.</strong> {m.lab.selfCheck.q}</p>
              </div>
              <p className="mt-3 text-sm text-slate-500">Full runnable steps live in tutorials/part-{String(m.num).padStart(2, "0")}*.md and in the companion workbook.</p>
            </Card>
          )}
          {view === "guide" && m && (
            <Card>
              <h2 className="text-xl font-bold text-navy">Module {m.num} — {m.title}</h2>
              <div className="md">
                <p><strong>Summary.</strong> {m.fourQ.what}</p>
                <p><strong>Why it matters.</strong> {m.fourQ.why}</p>
                <p><strong>Key terms:</strong> {m.keyTerms.join(", ")}.</p>
                <p><strong>Note prompt:</strong> {m.lab.selfCheck.q}</p>
                <p><strong>Checkpoint:</strong> you can {m.outcomes[0].toLowerCase()} without the book. Self-assess 1-3.</p>
              </div>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
