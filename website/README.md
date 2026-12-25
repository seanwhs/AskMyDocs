# Companion Website — AI Engineering from Zero to Production (Draft Edition)

React 19 + Vite 6 + TypeScript 5 + Tailwind CSS 3 + shadcn-style UI components +
React Router DOM v7 + React Three Fiber 9 / drei 10. 100% FOSS.

## Develop

```bash
npm ci          # exact locked tree
npm run dev     # vite dev server
```

## Build & verify locally (including GitHub Pages subpath)

```bash
VITE_BASE=/ai-engineering-from-zero-to-production/ npm run build
npx serve dist -s
```

- `vite.config.ts` sets `base = process.env.VITE_BASE ?? "/"`.
- `main.tsx` mounts `<BrowserRouter basename={import.meta.env.BASE_URL}>`.
- `npm run build` copies `dist/index.html` → `dist/404.html` (client-side routing
  fallback on GitHub Pages).
- No hard-coded `/` asset paths: every runtime fetch goes through
  `import.meta.env.BASE_URL`.

## What to check after build

| Check | Pass condition |
|---|---|
| 404 fallback | `dist/404.html` exists |
| Offline fallback | stop the content server → Reader/Tutorials show the explicit “content missing” notice, never an infinite spinner |
| Mastery tracker | visit pages, complete the 3D lab, reveal a self-check answer → Tracker counts rise; Export JSON → Reset → Import JSON restores values |
| Library | add a text file and a link → items persist after reload; Export manifest → Clear all → Import manifest restores them |
| Problem bank | Tracker exports `problem-bank.json` (48 items) and `.csv` |
| Keyboard/ARIA | tab through nav; the 3D game is fully playable from the “Accessible controls” buttons; `role="status"` announces game messages |
| Print worksheets | Worksheet page prints clean (nav/footer hidden via print CSS) |
| Bundle budget | initial JS ≤ 900 KB raw; three chunk ≤ 1.4 MB raw (see `scripts/verify-repo.py --dist`) |

## The embedded application (Playground) and Pipeline Defense

- `/playground` runs `src/lib/askmydocs/engine.ts` — a browser-native TypeScript
  port of the tutorial pipeline (same corpus, chunker contracts, embedder name,
  prompt contract v1.2.0, MockLLM, airlock, funnel, golden set, THRESHOLDS).
- `npm test` compiles the engine (`engine-build/`, gitignored) and runs
  `scripts/test-engine.cjs`: 14 check groups ending in the full regression gate.
  Exit code non-zero when any contract or threshold fails — CI-ready.
- Documented offline calibrations (see the engine header): domain stopwords, damped
  IDF feature weighting, the lexical-grounding prefilter and sentence-preserving
  PII redaction. All published contract values are unchanged.
- Uploads (session-only, `src/lib/askmydocs/ingest.ts`): text/code/csv/json/html as text, PDF
  via its text layer, docx/pptx/xlsx via a zero-dependency OOXML unzip (DecompressionStream
  deflate-raw); media files stored and reported for reference, not text-indexed. Uploaded
  chunks carry `up-` prefixed doc ids and join retrieval immediately.
- Reports desk (`src/lib/askmydocs/reports.ts`): index & ingest, regression gate, session
  Q&A log and security & funnel reports, downloadable as Markdown / JSON / CSV, generated
  client-side from the live index and session log.
- The two-phase game at `/game` resolves every packet through the same engine
  (`askGuarded`, `sanitizeChunkText`, `redactPii`) — no scripted outcomes.

The 3D runtime (`three`, `@react-three/fiber`, `@react-three/drei`) is lazy-loaded
as its own chunk so the reading routes stay light.
