# AI Engineering from Zero to Production — AskMyDocs Learning Series

**Draft Edition · FOSS · MIT (code) + CC BY-SA 4.0 (text & figures)**

The complete educational ecosystem for building **AskMyDocs** — a production-minded
RAG documentation assistant — from first principles to a gated, observed, Dockerized
release. Twelve modules, one running case study, zero placeholders.

## What is inside

```
.
├── books/                  Main Book + Companion Workbook (DOCX + PDF)
├── training/               Slide deck (PPTX + PDF) + Trainer Guide + Student Guide (DOCX + PDF)
├── tutorials/              13-part tutorial series (part-00 … part-12), MD
├── content/curriculum.json Canonical curriculum model (single source of truth)
├── website/                React 19 + Vite + TS + Tailwind + React Three Fiber companion site
├── scripts/verify-repo.py  Runnable verification checks (see below)
└── .github/workflows/      deploy-pages.yml + ci (gate) workflow
```

- **Main Book (132 pages)** — full instructional text, 24 figures, Four-Question
  Framework per concept, five kinds of callout boxes, per-module openers with
  prerequisite chips, rigor-mode reading paths and Pitfall Trap Labs, glossary,
  configuration reference, quick troubleshooting. Running header/footer carry
  “Draft Edition” on every page.
- **Companion Workbook** — 12 labs with tasks, deliverables, debugging challenges,
  self-check questions, a four-criterion rubric, three architecture worksheets and
  complete answer keys.
- **Tutorial series** — each part follows *The Target → The Concept → The
  Implementation → The Verification* with complete runnable code (Python 3.12,
  stdlib + NumPy; FastAPI only in the part-12 service step; the LLM is an offline
  MockLLM behind an interface).
- **Slide deck** — 34 widescreen slides with full speaker notes, per-module pairs,
  lab-transition cue slides, recap and closing.
- **Trainer / Student guides** — run of show (2-day workshop + 6-week cohort pacing),
  slide-by-slide cues, three live-demo scripts, misconceptions matrix, lab
  troubleshooting matrix, grading notes; prep checklist, module summaries,
  checkpoints, glossary, action plan.
- **Website** — read the curriculum, workbook labs and all 13 tutorial parts online
  (search + rigor toggle), download every artifact, upload and manage your own
  library (IndexedDB + JSON manifest export/import), and track mastery
  (localStorage only: visits, labs, self-checks, game score; export/import/reset;
  problem bank JSON/CSV export; print-styled worksheets).
- **Embedded application** — the AskMyDocs Playground (route /playground) runs the
  course's actual pipeline in your browser: a TypeScript port with the same corpus
  (15 docs → 32 chunks), the hashed-256-v1 embedder, cosine top-k retrieval, the
  v1.2.0 prompt contract, MockLLM, the citation airlock, the validate→redact→scan→
  sanitize funnel and the 30-question regression gate — no network, no keys. Upload your own
  documents (md, txt, csv, json, py, js, ts, html, pdf, docx, pptx, xlsx; media stored for
  reference) into the live session index, and download four reports (index, gate, session
  log, security) as Markdown, JSON or CSV — all generated in your browser.
- **Pipeline Defense (two-phase 3D game)** — build the eight-stage request path,
  then defend it: query, poisoned-document and PII packets fly through the placed
  pipeline and every outcome (grounded / abstained / sanitized / blocked) is
  computed live by the embedded engine, never scripted. Keyboard-accessible.

## Quick start (website)

```bash
cd website
npm ci            # locked dependency tree (package-lock.json is committed)
npm run dev       # local dev server
npm run build     # type-checks, builds to dist/, copies dist/index.html → dist/404.html
npm run serve:dist  # npx serve dist -s — verify locally
```

## Push to GitHub and publish with GitHub Pages

1. Create a new GitHub repository (e.g. `ai-engineering-from-zero-to-production`).
2. From this folder:
   ```bash
   git init && git add -A && git commit -m "AskMyDocs learning series"
   git branch -M main
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
3. In the repository: **Settings → Pages → Build and deployment → Source:
   GitHub Actions**.
4. The included workflow (`.github/workflows/deploy-pages.yml`) installs with
   `npm ci` (cached), sets `VITE_BASE: /${{ github.event.repository.name }}/`,
   builds, copies `dist/index.html` → `dist/404.html`, and deploys via
   `actions/upload-pages-artifact` + `actions/deploy-pages`. Your site goes live at
   `https://<user>.github.io/<repo>/`.
5. Local verification of subpath hosting:
   ```bash
   VITE_BASE=/ai-engineering-from-zero-to-production/ npm run build
   npx serve dist -s
   ```
   The app uses `BrowserRouter basename={import.meta.env.BASE_URL}` and every asset
   path is base-relative, so deep links work under the repository subpath.

The site also works as a standalone repo: copy `website/` to its own repository and
repeat steps 2–5 — the workflow reads the repository name from the event payload.

## Runnable verification checks

```bash
python3 scripts/verify-repo.py          # repo artifact + license + content audit
cd website && npm ci && npm test        # embedded-engine suite: 14 check groups + gate
cd website && npm ci && npm run build   # build + 404 fallback + bundle budget check
python3 scripts/verify-repo.py --dist website/dist   # include dist-based checks
```

Pass conditions (all checked by the script):

1. **Artifact audit** — every deliverable exists and is non-empty: 2 books (docx+pdf),
   6 training files, 13 tutorial parts, curriculum model, website tree, workflow,
   LICENSE, THIRD_PARTY_NOTICES.md.
2. **License audit** — every npm dependency maps to an OSI-approved license in the
   allowlist inside THIRD_PARTY_NOTICES.md; LICENSE and notices present.
3. **Build integrity** — `website/dist/404.html` exists after `npm run build`;
   `package-lock.json` is in sync with `package.json` (name + lockfile v3);
   `vite.config.ts` derives base from `VITE_BASE`.
4. **Offline/blocked fallback discipline** — Reader and Tutorials render explicit
   “content missing” fallbacks on fetch failure (no infinite spinner); the site
   ships no external network calls at runtime.
5. **Persistence checks** — mastery tracker and library implement localStorage /
   IndexedDB with export + import functions present in source.
6. **Accessibility spot checks** — nav landmarks, `role="status"` live region,
   progressbar roles, aria-pressed rigor buttons, keyboard-accessible 3D controls.
7. **Tutorial consistency** — all 13 parts carry the status banner and the
   Target/Concept/Implementation/Verification rhythm.
8. **Bundle budget** — initial-route JS ≤ 900 KB raw, three/R3F chunk ≤ 1.4 MB raw,
   total JS ≤ 2.6 MB raw (checked with `--dist`).
9. **Embedded app fidelity** — `website/src/lib/askmydocs/engine.ts` carries the
   canonical contracts (ABSTAIN_SCORE 0.12, hashed-256-v1, THRESHOLDS, 15→32 corpus
   build), `scripts/test-engine.cjs` is present, the five tutorial parts carry
   Portal-companion notes, and `content/curriculum.json` ships the portal section.

## Source strategy & reference archive audit

All architectural decisions, schemas, APIs and terminology are grounded in the
attached content material (the AskMyDocs book) and kept 100% consistent across
books, guides, slides, tutorials and the website via `content/curriculum.json`.
Where the material left choices open (exact file layout, corpus size, gate
thresholds) the tutorial series fixes idiomatic values and states them. The
NimbusCloud corpus, all queries, timings, costs and metrics are **illustrative
sample data** — not measurements of any real system — and nothing here is policy
advice.

## Licenses

- Code (website, scripts, CI): **MIT** — see [LICENSE](LICENSE).
- Text, slides, figures: **CC BY-SA 4.0** — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## About the author

Sean Wong is an Enterprise Architect, AI-Native Full-Stack Developer, and
ACTA-certified Technical Trainer based in Singapore. He works at the intersection
of agentic AI engineering and cybersecurity operations, designing secure,
AI-augmented systems for high-stakes environments. Through training in Singapore
and regulated industries, he helps engineers and technical leaders move from
experimental AI pilots to resilient production systems.
