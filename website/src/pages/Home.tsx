import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchJSON } from "../lib/content";
import type { Curriculum } from "../lib/content";
import { Card, Badge, SectionTitle, Button } from "../components/ui";
import { markVisited } from "../lib/store";

export default function Home() {
  const [cur, setCur] = useState<Curriculum | null>(null);
  useEffect(() => { fetchJSON<Curriculum>("content/curriculum.json").then(setCur).catch(console.error); markVisited("site:home"); }, []);
  return (
    <div>
      <div className="rounded-3xl bg-navy px-6 py-12 text-white sm:px-10">
        <Badge tone="cyan">DRAFT EDITION · FOSS</Badge>
        <h1 className="mt-4 max-w-4xl text-4xl font-extrabold leading-tight sm:text-5xl">AI Engineering from Zero to Production</h1>
        <p className="mt-4 max-w-3xl text-lg text-slate-300">Build AskMyDocs — a production-minded RAG documentation assistant. Twelve modules from first principles to a gated, observed, Dockerized release.</p>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">{cur?.series.sampleDataNotice}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/read"><Button>Start reading</Button></Link>
          <Link to="/game"><Button variant="outline" className="border-cyan text-cyan hover:bg-navy">Play the 3D pipeline lab</Button></Link>
          <Link to="/playground"><Button variant="ghost" className="text-slate-200">Open the Playground</Button></Link>
          <Link to="/downloads"><Button variant="ghost" className="text-slate-200">Downloads</Button></Link>
        </div>
      </div>
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {(cur?.series.tracks ?? []).map((t) => (
          <Card key={t.id}>
            <h2 className="text-lg font-bold text-navy">{t.name}</h2>
            <p className="mt-1 text-sm text-slate-600">{t.blurb}</p>
            <p className="mt-3 text-xs font-semibold text-teal">Modules {t.modules.map((id) => id.replace("m", "")).join(" · ")}</p>
          </Card>
        ))}
        <Card>
          <h2 className="text-lg font-bold text-navy">AskMyDocs Playground</h2>
          <p className="mt-1 text-sm text-slate-600">The course's running application, embedded: retrieval, citations, honest abstention, the injection funnel and the 30-question regression gate — all running in your browser.</p>
          <Link to="/playground" className="mt-3 inline-block text-sm font-semibold text-teal underline">Run the pipeline →</Link>
        </Card>
        <Card>
          <h2 className="text-lg font-bold text-navy">Mastery tracker</h2>
          <p className="mt-1 text-sm text-slate-600">Visited pages, completed labs, self-checks and game score — stored only in your browser, exportable as JSON.</p>
          <Link to="/tracker" className="mt-3 inline-block text-sm font-semibold text-teal underline">Open tracker →</Link>
        </Card>
        <Card>
          <h2 className="text-lg font-bold text-navy">About the author</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">{cur?.series.authorBio}</p>
        </Card>
      </div>
    </div>
  );
}
