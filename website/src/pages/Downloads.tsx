import React, { useEffect, useState } from "react";
import { Card, SectionTitle, Badge } from "../components/ui";
import { url, fetchText } from "../lib/content";
import { markVisited } from "../lib/store";

const FILES = [
  { path: "downloads/main-book.pdf", label: "Main Book (PDF)", note: "The complete instructional text — 12 modules, 24 figures, glossary, configuration reference, troubleshooting. Draft Edition." },
  { path: "downloads/main-book.docx", label: "Main Book (DOCX)", note: "Same content, editable Word format." },
  { path: "downloads/companion-workbook.pdf", label: "Companion Workbook (PDF)", note: "12 labs, exercises, debugging challenges, rubrics, architecture worksheets, full answer keys." },
  { path: "downloads/companion-workbook.docx", label: "Companion Workbook (DOCX)", note: "Editable format for printing and marking up." },
  { path: "downloads/slide-deck.pptx", label: "Slide Deck (PPTX)", note: "34 widescreen slides with full speaker notes, lab transition cues and recaps." },
  { path: "downloads/slide-deck.pdf", label: "Slide Deck (PDF)", note: "Print/share version of the deck." },
  { path: "downloads/trainer-guide.pdf", label: "Trainer Guide (PDF)", note: "Run of show, facilitation cues, demo scripts, misconceptions matrix, troubleshooting, rubric notes." },
  { path: "downloads/trainer-guide.docx", label: "Trainer Guide (DOCX)", note: "Editable facilitator copy." },
  { path: "downloads/student-guide.pdf", label: "Student Guide (PDF)", note: "Prep checklist, module summaries, note prompts, checkpoints, glossary, action plan." },
  { path: "downloads/student-guide.docx", label: "Student Guide (DOCX)", note: "Editable learner copy." },
];
export default function Downloads() {
  const [ok, setOk] = useState<Record<string, boolean>>({});
  useEffect(() => {
    markVisited("downloads");
    for (const f of FILES) {
      fetch(url(f.path), { method: "HEAD" })
        .then((r) => setOk((prev) => ({ ...prev, [f.path]: r.ok })))
        .catch(() => setOk((prev) => ({ ...prev, [f.path]: false })));
    }
  }, []);
  return (
    <div>
      <SectionTitle kicker="Downloads" title="Every artifact, ready to save">
        All files are FOSS: MIT for code, CC BY-SA 4.0 for text and figures. The presence check under each item verifies the file is actually deployed next to this page.
      </SectionTitle>
      <div className="grid gap-5 md:grid-cols-2">
        {FILES.map((f) => (
          <Card key={f.path}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-navy">{f.label}</h3>
              {ok[f.path] === undefined ? <Badge tone="amber">checking…</Badge> : ok[f.path] ? <Badge tone="teal">available</Badge> : <Badge tone="amber">not found</Badge>}
            </div>
            <p className="mt-2 text-sm text-slate-600">{f.note}</p>
            <a href={url(f.path)} download className="mt-3 inline-flex items-center rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white hover:bg-[#155a67]">Download</a>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <h3 className="text-lg font-bold text-navy">Also in the repository</h3>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          The 13-part tutorial series (tutorials/part-00 … part-12, also readable under Tutorials), the canonical curriculum model (content/curriculum.json), the GitHub Pages workflow (.github/workflows/deploy-pages.yml), and scripts/verify-repo.py — the runnable checks documented in the root README.
        </p>
      </Card>
    </div>
  );
}
