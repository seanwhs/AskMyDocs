import React, { useEffect, useState } from "react";
import { fetchJSON } from "../lib/content";
import type { Curriculum } from "../lib/content";
import { Card, Badge, SectionTitle, Button, Progress } from "../components/ui";
import { load, stats, reset, exportJSON, importJSON } from "../lib/store";

type Bank = { problemBank: { module: string; q: string; type: string; options?: string[]; answer?: number; answerText?: string; explain: string }[] };
export default function Tracker() {
  const [m, setM] = useState(load());
  const [cur, setCur] = useState<Curriculum | null>(null);
  const [bank, setBank] = useState<Bank | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    fetchJSON<Curriculum>("content/book-modules.json").then(setCur).catch(() => {});
    fetchJSON<Bank>("content/curriculum.json").then(setBank).catch(() => {});
    setM(load());
  }, []);
  const s = stats(m, cur?.modules.length ?? 12, bank?.problemBank.length ?? 48);
  const selfQids = Object.keys(m.selfCheck);
  const download = (name: string, text: string, mime: string) => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  function bankCSV() {
    const rows = [["module", "question", "type", "options", "answer", "explain"]];
    for (const q of bank?.problemBank ?? []) {
      rows.push([q.module, q.q, q.type, (q.options ?? []).join(" | "), q.type === "mcq" ? String((q.answer ?? 0) + 1) : String(q.answerText ?? ""), q.explain]);
    }
    return rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\n");
  }
  return (
    <div>
      <SectionTitle kicker="Mastery tracker" title="Your progress, your device">
        Everything here is localStorage only: pages you visited, labs completed, self-checks answered correctly, and your 3D lab score — each with timestamps. Export the JSON to back it up or move it; import restores it exactly. No account, no server, no analytics.
      </SectionTitle>
      <div className="grid gap-5 md:grid-cols-3">
        <Card>
          <h3 className="text-sm font-bold text-navy">Pages visited</h3>
          <div className="mt-2"><Progress value={s.visited} max={26} /></div>
          <p className="mt-2 text-xs text-slate-500">Last activity: {s.lastActivity ? new Date(s.lastActivity).toLocaleString() : "—"}</p>
        </Card>
        <Card>
          <h3 className="text-sm font-bold text-navy">Labs completed</h3>
          <div className="mt-2"><Progress value={s.labsDone} max={s.labsTotal} /></div>
          <p className="mt-2 text-xs text-slate-500">3D pipeline high score: {s.gameHigh}</p>
        </Card>
        <Card>
          <h3 className="text-sm font-bold text-navy">Self-checks correct</h3>
          <div className="mt-2"><Progress value={s.selfCorrect} max={s.selfTotal} /></div>
          <p className="mt-2 text-xs text-slate-500">Reveal an answer in the reader to record it.</p>
        </Card>
      </div>
      <Card className="mt-6">
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => download("aizp-mastery.json", exportJSON(), "application/json")}>Export progress (JSON)</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-teal px-4 py-2 text-sm font-semibold text-teal hover:bg-surface">
            Import progress<input type="file" accept="application/json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setM(await importJSON(await f.text())); setMsg("Progress restored."); } catch (err) { setMsg("Import failed: " + (err as Error).message); } }} />
          </label>
          <Button variant="outline" onClick={() => download("problem-bank.json", JSON.stringify(bank ?? {}, null, 2), "application/json")}>Problem bank (JSON)</Button>
          <Button variant="outline" onClick={() => download("problem-bank.csv", bankCSV(), "text/csv")}>Problem bank (CSV)</Button>
          <Button variant="outline" onClick={() => window.print()}>Print this page</Button>
          <Button variant="ghost" className="text-red-700" onClick={() => { if (confirm("Reset all tracked progress on this device?")) { reset(); setM(load()); setMsg("Tracker reset."); } }}>Reset tracker</Button>
        </div>
        {msg && <p className="mt-3 text-sm text-teal" role="status">{msg}</p>}
      </Card>
      <Card className="mt-6">
        <h3 className="text-sm font-bold text-navy">Per-module state</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b-2 border-teal text-left"><th className="px-2 py-2">Module</th><th className="px-2 py-2">Read</th><th className="px-2 py-2">Lab</th><th className="px-2 py-2">Self-check</th></tr></thead>
            <tbody>
              {(cur?.modules ?? []).map((mm) => (
                <tr key={mm.id} className="border-b border-slate-100">
                  <td className="px-2 py-2 font-semibold">M{mm.num} {mm.title}</td>
                  <td className="px-2 py-2">{m.visited["read:book"] ? <Badge>yes</Badge> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-2 py-2">{m.labs[mm.lab.id]?.completed ? <Badge tone="teal">done</Badge> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-2 py-2">{m.selfCheck[mm.lab.id] ? (m.selfCheck[mm.lab.id].correct ? <Badge>correct</Badge> : <Badge tone="amber">revisit</Badge>) : <span className="text-slate-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
