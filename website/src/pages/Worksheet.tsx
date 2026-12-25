import React, { useEffect, useState } from "react";
import { fetchJSON } from "../lib/content";
import type { Curriculum } from "../lib/content";
import { Card, Button, SectionTitle } from "../components/ui";
import { markVisited } from "../lib/store";

// Print-styled architecture worksheets: open, answer on paper, print.
export default function Worksheet() {
  const [cur, setCur] = useState<Curriculum | null>(null);
  useEffect(() => { fetchJSON<Curriculum>("content/book-modules.json").then(setCur).catch(() => {}); markVisited("worksheet"); }, []);
  const sheets = [
    { title: "Worksheet 1 — Request Path Design", prompts: [
      "Which layers does a question pass through from user to answer, in order?",
      "What enters the prompt window, and who decided each item?",
      "Where can the system abstain, and what does the user see then?",
      "Which timing would you log first, and why that one?",
      "What single check would have caught your last surprise?"] },
    { title: "Worksheet 2 — Ingestion Contract", prompts: [
      "What is your chunk unit, and what never gets split?",
      "What is your chunk ID, and what makes it stable?",
      "What overlap do you use, and what failure does it prevent?",
      "When would you NOT chunk a document at all?"] },
    { title: "Worksheet 3 — Gate Design", prompts: [
      "Name your four rulers and the threshold for each.",
      "What data does the golden set contain, and who reviews changes to it?",
      "What happens when the gate goes red: who is notified, what is blocked?",
      "What is your no-poisoning rule for growing the set?"] },
  ];
  return (
    <div>
      <SectionTitle kicker="Print-styled worksheets" title="Architecture worksheets">
        Answer on paper or print this page — the answer lines print as ruled blanks. The companion workbook (Downloads) carries the full lab set with rubrics and answer keys.
      </SectionTitle>
      <Button className="mb-6 no-print" onClick={() => window.print()}>Print worksheets</Button>
      <div className="print-sheet space-y-8">
        {sheets.map((sh) => (
          <Card key={sh.title}>
            <h2 className="text-xl font-bold text-navy">{sh.title}</h2>
            {cur && <p className="mt-1 text-xs text-slate-500">AI Engineering from Zero to Production — Draft Edition · sample-data notice applies</p>}
            {sh.prompts.map((p) => (
              <div key={p} className="mt-5">
                <p className="font-semibold">{p}</p>
                <div className="mt-6 border-b border-dashed border-slate-300" aria-hidden="true" />
                <div className="mt-10 border-b border-dashed border-slate-300" aria-hidden="true" />
              </div>
            ))}
          </Card>
        ))}
      </div>
    </div>
  );
}
