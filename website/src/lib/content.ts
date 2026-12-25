export type Module = {
  id: string; num: number; title: string; subtitle: string; track: string; prereqs: string[];
  outcomes: string[]; keyTerms: string[]; fourQ: { what: string; why: string; when: string; how: string };
  rigor: { applied: string; analytical: string; deepdive: string };
  lab: { id: string; name: string; trap: string; scenario: string; fix: string; selfCheck: { q: string; a: string } };
  estMinutes: number;
};
export type Curriculum = {
  series: { title: string; subtitle: string; edition: string; author: string; authorBio: string; sampleDataNotice: string;
    rigorModes: { id: string; name: string; desc: string }[];
    tracks: { id: string; name: string; modules: string[]; blurb: string }[] };
  modules: Module[];
};
const base = import.meta.env.BASE_URL;
export const url = (p: string) => `${base}${p.replace(/^\//, "")}`;
export async function fetchJSON<T>(p: string): Promise<T> { const r = await fetch(url(p)); if (!r.ok) throw new Error(`Failed to fetch ${p}: ${r.status}`); return r.json(); }
export async function fetchText(p: string): Promise<string> { const r = await fetch(url(p)); if (!r.ok) throw new Error(`Failed to fetch ${p}: ${r.status}`); return r.text(); }
export const TUTORIAL_FILES = [
  { file: "part-00-introduction.md", part: 0, title: "Part 0 — Introduction & Workspace Setup" },
  { file: "part-01-what-is-ai-engineering.md", part: 1, title: "Part 1 — What Is AI Engineering, Really?" },
  { file: "part-02-meet-the-llm.md", part: 2, title: "Part 2 — Meet the LLM" },
  { file: "part-03-prompt-engineering.md", part: 3, title: "Part 3 — Prompt Engineering That Actually Works" },
  { file: "part-04-context-engineering.md", part: 4, title: "Part 4 — Context Engineering" },
  { file: "part-05-ingestion.md", part: 5, title: "Part 5 — Ingestion: From Documents to Index Cards" },
  { file: "part-06-embeddings-vector-search.md", part: 6, title: "Part 6 — Embeddings and Vector Search" },
  { file: "part-07-rag-assembled.md", part: 7, title: "Part 7 — RAG: AskMyDocs, Assembled" },
  { file: "part-08-structured-outputs-tool-calling.md", part: 8, title: "Part 8 — Structured Outputs and Tool Calling" },
  { file: "part-09-agents.md", part: 9, title: "Part 9 — Agents: Tools in a Loop" },
  { file: "part-10-evaluation.md", part: 10, title: "Part 10 — Evaluation: From Vibes to Metrics" },
  { file: "part-11-guardrails-ai-security.md", part: 11, title: "Part 11 — Guardrails and AI Security" },
  { file: "part-12-shipping.md", part: 12, title: "Part 12 — Shipping: Observability, Cost, Docker, and CI" },
];
