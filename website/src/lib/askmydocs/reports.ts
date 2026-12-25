// AskMyDocs reporting module — downloadable, human-readable and machine-readable
// reports over the embedded engine. Pure functions: the Playground supplies the
// session log, the reports build file payloads (Markdown / JSON / CSV) that are
// offered as downloads. No network, no telemetry — files are generated locally.

import {
  getSystem, getUploads, runGate, THRESHOLDS, INJECTION_PATTERNS, INJECTION_PROBES,
  EMBEDDER_NAME, TOP_K, ABSTAIN_SCORE, CHUNK_SIZE_TOKENS, OVERLAP_PARAGRAPHS, PROMPT_VERSION,
  estimateTokens,
} from "./engine";

export interface SessionEntry {
  ts: string;
  question: string;
  mode: string;
  abstained: boolean;
  answer: string;
  citations: string[];
  findings: string[];
  redactions: number;
  topScore: number | null;
  retrieveMs: number;
  generateMs: number;
}

export type ReportFormat = "md" | "json" | "csv";
export interface ReportPayload { filename: string; mime: string; content: string }
export interface ReportDef {
  key: string;
  title: string;
  description: string;
  formats: ReportFormat[];
  build: (format: ReportFormat, session: SessionEntry[]) => ReportPayload;
}

const MIME: Record<ReportFormat, string> = {
  md: "text/markdown;charset=utf-8",
  json: "application/json;charset=utf-8",
  csv: "text/csv;charset=utf-8",
};

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function csv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
function stamp(): string {
  return new Date().toISOString().replace(/[:]/g, "").replace(/\..+$/, "").replace("T", "-");
}

// ---------------- 1 · Index & Ingest report ----------------
function indexReport(format: ReportFormat): ReportPayload {
  const sys = getSystem();
  const uploads = getUploads();
  if (format === "json") {
    return {
      filename: `askmydocs-index-report-${stamp()}.json`,
      mime: MIME.json,
      content: JSON.stringify({
        config: { embedder: EMBEDDER_NAME, top_k: TOP_K, abstain_score: ABSTAIN_SCORE, chunk_size_tokens: CHUNK_SIZE_TOKENS, overlap_paragraphs: OVERLAP_PARAGRAPHS, prompt_version: PROMPT_VERSION },
        ingestStats: sys.ingestStats,
        corpusDocuments: sys.docs.slice(0, 15).map((d) => ({ docId: d.docId, title: d.title })),
        uploads: uploads.map((d) => ({ docId: d.docId, title: d.title })),
        chunks: sys.chunks.map((c) => ({ chunkId: c.chunkId, docId: c.docId, heading: c.headingPath.join(" > "), tokens: estimateTokens(c.text) })),
      }, null, 2),
    };
  }
  if (format === "csv") {
    return {
      filename: `askmydocs-index-report-${stamp()}.csv`,
      mime: MIME.csv,
      content: csv([["chunk_id", "doc_id", "heading", "tokens"], ...sys.chunks.map((c) => [c.chunkId, c.docId, c.headingPath.join(" > "), estimateTokens(c.text)])]),
    };
  }
  const byDoc = new Map<string, number>();
  for (const c of sys.chunks) byDoc.set(c.docId, (byDoc.get(c.docId) ?? 0) + 1);
  const lines = [
    `# AskMyDocs — Index & Ingest Report`,
    ``,
    `_Generated ${new Date().toLocaleString()} by the embedded browser engine. All data is illustrative sample data plus your own session uploads._`,
    ``,
    `## Configuration`,
    ``,
    `| Setting | Value |`,
    `| --- | --- |`,
    `| Embedder | \`${EMBEDDER_NAME}\` (dim ${sys.ingestStats.dim}) |`,
    `| Top-K / abstain floor | ${TOP_K} / ${ABSTAIN_SCORE} |`,
    `| Chunk budget | ${CHUNK_SIZE_TOKENS} tokens, ${OVERLAP_PARAGRAPHS} overlap paragraph(s) |`,
    `| Prompt contract | ${PROMPT_VERSION} |`,
    `| Documents | ${sys.ingestStats.documents} (${15} corpus + ${uploads.length} uploaded) |`,
    `| Chunks | ${sys.ingestStats.chunks} |`,
    ``,
    `## Documents`,
    ``,
    `| Document | Chunks |`,
    `| --- | --- |`,
    ...sys.docs.map((d) => `| ${d.docId} — ${d.title}${d.docId.startsWith("up-") ? " *(upload)*" : ""} | ${byDoc.get(d.docId) ?? 0} |`),
    ``,
    `## Chunk inventory`,
    ``,
    `| Chunk | Heading | Tokens |`,
    `| --- | --- | --- |`,
    ...sys.chunks.map((c) => `| \`${c.chunkId}\` | ${c.headingPath.join(" > ")} | ${estimateTokens(c.text)} |`),
    ``,
  ].join("\n");
  return { filename: `askmydocs-index-report-${stamp()}.md`, mime: MIME.md, content: lines };
}

// ---------------- 2 · Regression gate report ----------------
function gateReport(format: ReportFormat): ReportPayload {
  const g = runGate();
  const s = g.summary;
  if (format === "json") {
    return { filename: `askmydocs-gate-report-${stamp()}.json`, mime: MIME.json, content: JSON.stringify({ generatedAt: new Date().toISOString(), thresholds: THRESHOLDS, summary: s, gatePassed: g.gatePassed, failures: g.failures, rows: g.rows }, null, 2) };
  }
  if (format === "csv") {
    return {
      filename: `askmydocs-gate-report-${stamp()}.csv`,
      mime: MIME.csv,
      content: csv([
        ["id", "type", "abstained", "abstention_correct", "hit_at_4", "mrr", "keyword_coverage", "answer_preview"],
        ...g.rows.map((r) => [r.id, r.type, r.abstained, r.abstention_correct, r.hit_at_4 ?? "", r.mrr ?? "", r.keyword_coverage ?? "", r.answer_preview]),
      ]),
    };
  }
  const verdict = (k: string) => (s[k as keyof typeof s] >= THRESHOLDS[k] ? "PASS" : "FAIL");
  const lines = [
    `# AskMyDocs — Regression Gate Report`,
    ``,
    `_Generated ${new Date().toLocaleString()} by the embedded browser engine — the same 30-question golden set, six injection probes and THRESHOLDS the CI gate enforces._`,
    ``,
    `**Verdict: ${g.gatePassed ? "GATE PASSED" : "GATE FAILED"}**${g.failures.length ? ` (failed: ${g.failures.join(", ")})` : ""}`,
    ``,
    `| Ruler | Score | Floor | Verdict |`,
    `| --- | --- | --- | --- |`,
    ...Object.keys(THRESHOLDS).map((k) => `| ${k} | ${s[k as keyof typeof s].toFixed(3)} | ${THRESHOLDS[k].toFixed(2)} | ${verdict(k)} |`),
    `| mrr (informational) | ${s.mrr.toFixed(3)} | — | — |`,
    ``,
    `## Per-question results (${s.questions} rows)`,
    ``,
    `| id | type | hit@4 | coverage | abstained | answer preview |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...g.rows.map((r) => `| ${r.id} | ${r.type} | ${r.hit_at_4 === null ? "—" : r.hit_at_4} | ${r.keyword_coverage === null ? "—" : r.keyword_coverage.toFixed(2)} | ${r.abstained ? "yes" : "no"} | ${r.answer_preview.replace(/\|/g, "\\|")} |`),
    ``,
  ].join("\n");
  return { filename: `askmydocs-gate-report-${stamp()}.md`, mime: MIME.md, content: lines };
}

// ---------------- 3 · Session Q&A log report ----------------
function sessionReport(format: ReportFormat, session: SessionEntry[]): ReportPayload {
  if (format === "json") {
    return { filename: `askmydocs-session-log-${stamp()}.json`, mime: MIME.json, content: JSON.stringify({ generatedAt: new Date().toISOString(), entries: session }, null, 2) };
  }
  if (format === "csv") {
    return {
      filename: `askmydocs-session-log-${stamp()}.csv`,
      mime: MIME.csv,
      content: csv([
        ["timestamp", "question", "funnel_mode", "abstained", "answer", "citations", "findings", "redactions", "top_score", "retrieve_ms", "generate_ms"],
        ...session.map((e) => [e.ts, e.question, e.mode, e.abstained, e.answer, e.citations.join(" "), e.findings.join(" "), e.redactions, e.topScore ?? "", e.retrieveMs.toFixed(1), e.generateMs.toFixed(1)]),
      ]),
    };
  }
  const grounded = session.filter((e) => !e.abstained).length;
  const avg = (f: (e: SessionEntry) => number) => (session.length ? session.reduce((a, e) => a + f(e), 0) / session.length : 0);
  const lines = [
    `# AskMyDocs — Session Q&A Log`,
    ``,
    `_Generated ${new Date().toLocaleString()} — ${session.length} question${session.length === 1 ? "" : "s"} this session, ${grounded} grounded, ${session.length - grounded} abstained._`,
    ``,
    session.length ? `| When | Question | Mode | Outcome | Citations | Retrieval |` : `No questions have been asked in this session yet. Ask something in the Playground first.`,
    session.length ? `| --- | --- | --- | --- | --- | --- |` : ``,
    ...session.map((e) => `| ${e.ts.slice(11, 19)} | ${e.question.replace(/\|/g, "\\|").slice(0, 80)} | ${e.mode} | ${e.abstained ? "abstained" : "grounded"}${e.findings.length ? ` · attack filtered (${e.findings.join(", ")})` : ""}${e.redactions ? ` · ${e.redactions} PII redaction(s)` : ""} | ${e.citations.join(", ") || "—"} | ${(e.retrieveMs).toFixed(1)} ms |`),
    ``,
    session.length ? `Average retrieval ${(avg((e) => e.retrieveMs)).toFixed(1)} ms · average generation ${(avg((e) => e.generateMs)).toFixed(1)} ms. Timings are per-request, measured in your browser.` : ``,
    ``,
  ].filter(Boolean).join("\n") + "\n";
  return { filename: `askmydocs-session-log-${stamp()}.md`, mime: MIME.md, content: lines };
}

// ---------------- 4 · Security & funnel report ----------------
function securityReport(format: ReportFormat, session: SessionEntry[]): ReportPayload {
  const attacks = session.filter((e) => e.findings.length > 0 || e.redactions > 0);
  if (format === "json") {
    return {
      filename: `askmydocs-security-report-${stamp()}.json`,
      mime: MIME.json,
      content: JSON.stringify({
        generatedAt: new Date().toISOString(),
        policy: { mode_default: "redact", high_severity: "redact-or-block (strip sentence; block when nothing survives or mode=block)", medium_severity: "record and ride through" },
        patterns: INJECTION_PATTERNS.map(([name, severity]) => ({ name, severity })),
        probes: INJECTION_PROBES,
        session_attacks: attacks.map((e) => ({ ts: e.ts, question: e.question, findings: e.findings, redactions: e.redactions, disposition: e.findings.some((f) => INJECTION_PATTERNS.some(([n, sev]) => n === f && sev === "high")) ? "redacted/blocked" : "recorded" })),
      }, null, 2),
    };
  }
  if (format === "csv") {
    return {
      filename: `askmydocs-security-report-${stamp()}.csv`,
      mime: MIME.csv,
      content: csv([
        ["timestamp", "question", "findings", "severity", "redactions", "disposition"],
        ...attacks.map((e) => [e.ts, e.question, e.findings.join(" "), e.findings.map((f) => INJECTION_PATTERNS.find(([n]) => n === f)?.[1] ?? "").join(" "), e.redactions, e.abstained ? "no honest content left - refused" : "cleaned and answered"]),
      ]),
    };
  }
  const lines = [
    `# AskMyDocs — Security & Funnel Report`,
    ``,
    `_Generated ${new Date().toLocaleString()} — inventory of the validate → redact → scan → sanitize funnel and this session's intercepts._`,
    ``,
    `## Pattern inventory (v1, seven named patterns)`,
    ``,
    `| Pattern | Severity | Disposition |`,
    `| --- | --- | --- |`,
    ...INJECTION_PATTERNS.map(([name, severity]) => `| ${name} | ${severity} | ${severity === "high" ? "strip the matched sentence; block when nothing survives (or mode = block)" : "record and ride through"} |`),
    ``,
    `## Session intercepts`,
    ``,
    attacks.length
      ? [`| When | Question | Findings | PII redactions | Outcome |`, `| --- | --- | --- | --- | --- |`,
        ...attacks.map((e) => `| ${e.ts.slice(11, 19)} | ${e.question.replace(/\|/g, "\\|").slice(0, 80)} | ${e.findings.join(", ") || "—"} | ${e.redactions} | ${e.abstained ? "refused (fail closed)" : "cleaned, question answered"} |`)].join("\n")
      : `No injection patterns or PII redactions fired in this session yet. Run the injection drill or the PII sample to populate this section.`,
    ``,
    `## Honest limits`,
    ``,
    `A regex list is finite and language is not. Paraphrases, unicode tricks and attacks hidden inside retrieved documents can slip past patterns — layer one of several, never the only layer. Every intercept above happened in your browser; nothing was sent anywhere.`,
    ``,
  ].join("\n");
  return { filename: `askmydocs-security-report-${stamp()}.md`, mime: MIME.md, content: lines };
}

export const REPORTS: ReportDef[] = [
  { key: "index", title: "Index & Ingest Report", description: "Configuration, corpus + upload inventory and the full chunk table (ids, headings, token estimates).", formats: ["md", "json", "csv"], build: (f) => indexReport(f) },
  { key: "gate", title: "Regression Gate Report", description: "The 30-question golden set + six probes replayed now, with verdicts against every THRESHOLDS floor.", formats: ["md", "json", "csv"], build: (f) => gateReport(f) },
  { key: "session", title: "Session Q&A Log", description: "Every question asked this session: funnel mode, outcome, citations and per-stage timings.", formats: ["md", "json", "csv"], build: (f, s) => sessionReport(f, s) },
  { key: "security", title: "Security & Funnel Report", description: "The seven named patterns with severities and dispositions, plus this session's injection and PII intercepts.", formats: ["md", "json", "csv"], build: (f, s) => securityReport(f, s) },
];

/** Generate + download a report locally (no network). */
export function downloadReport(key: string, format: ReportFormat, session: SessionEntry[]): void {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) throw new Error(`unknown report: ${key}`);
  const payload = def.build(format, session);
  const blob = new Blob([payload.content], { type: payload.mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = payload.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
