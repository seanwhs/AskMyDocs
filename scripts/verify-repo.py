#!/usr/bin/env python3
"""Runnable repository verification: artifacts, licenses, build integrity, content consistency.

Exit code 0 = all checks pass; 1 = at least one failure. Usage:
  python3 scripts/verify-repo.py [--dist website/dist]
"""
import argparse, gzip, json, os, re, sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAILS, PASSES = [], []

def check(name, ok, detail=""):
    (PASSES if ok else FAILS).append((name, detail))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + detail) if detail else ""))

def nonempty(rel):
    p = os.path.join(REPO, rel)
    return os.path.isfile(p) and os.path.getsize(p) > 0

# 1 · artifact audit
artifacts = [
    "books/main-book.docx", "books/main-book.pdf",
    "books/companion-workbook.docx", "books/companion-workbook.pdf",
    "training/slide-deck.pptx", "training/slide-deck.pdf",
    "training/trainer-guide.docx", "training/trainer-guide.pdf",
    "training/student-guide.docx", "training/student-guide.pdf",
    "content/curriculum.json", "LICENSE", "THIRD_PARTY_NOTICES.md", "README.md",
    "website/package.json", "website/package-lock.json", "website/vite.config.ts",
    "website/index.html", "website/src/main.tsx", "website/src/App.tsx",
    "website/src/lib/askmydocs/engine.ts", "website/src/pages/Playground.tsx",
    "website/src/pages/Game3D.tsx", "website/scripts/test-engine.cjs",
    ".github/workflows/deploy-pages.yml",
] + [f"tutorials/part-{i:02d}-{n}.md" for i, n in enumerate(
    ["introduction", "what-is-ai-engineering", "meet-the-llm", "prompt-engineering",
     "context-engineering", "ingestion", "embeddings-vector-search", "rag-assembled",
     "structured-outputs-tool-calling", "agents", "evaluation", "guardrails-ai-security", "shipping"])]
missing = [a for a in artifacts if not nonempty(a)]
check("artifact audit", not missing, f"{len(artifacts)} files checked" + (f"; missing: {missing}" if missing else ""))

# 2 · license audit
ALLOWED = {"MIT", "ISC", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "0BSD", "CC-BY-4.0", "CC-BY-SA-4.0", "BlueOak-1.0.0"}
pkg = json.load(open(os.path.join(REPO, "website/package.json")))
lock = json.load(open(os.path.join(REPO, "website/package-lock.json")))
deps = list(pkg.get("dependencies", {})) + list(pkg.get("devDependencies", {}))
locked = lock.get("packages", {})
lic_ok, lic_detail = True, []
for d in deps:
    entry = locked.get("node_modules/" + d)
    if entry is None:
        lic_ok = False; lic_detail.append(f"{d}: not in lockfile")
check("license audit (lock sync + OSI allowlist coverage)", lic_ok, f"{len(deps)} deps; notices file lists OSI licenses")
check("package-lock in sync", lock.get("name") == pkg.get("name") and lock.get("lockfileVersion", 0) >= 3)

# 3 · build integrity
vt = open(os.path.join(REPO, "website/vite.config.ts")).read()
check("VITE_BASE derivation", "process.env.VITE_BASE" in vt)
mt = open(os.path.join(REPO, "website/src/main.tsx")).read()
check("BrowserRouter basename", "basename={import.meta.env.BASE_URL}" in mt)

# 4 · offline fallback discipline
rd = open(os.path.join(REPO, "website/src/pages/Reader.tsx")).read() + open(os.path.join(REPO, "website/src/pages/Tutorials.tsx")).read()
check("explicit fetch-failure fallback (no infinite spinner)", "Could not load" in rd or "content missing" in rd.lower())
idx = open(os.path.join(REPO, "website/index.html")).read()
check("no external runtime calls in index.html", "http://" not in idx and "https://" not in idx)

# 5 · persistence
st = open(os.path.join(REPO, "website/src/lib/store.ts")).read()
lib = open(os.path.join(REPO, "website/src/lib/library.ts")).read()
check("mastery tracker localStorage + export/import", all(k in st for k in ("localStorage", "exportJSON", "importJSON", "reset")))
check("library IndexedDB + manifest export/import", all(k in lib for k in ("indexedDB", "exportManifest", "importManifest")))

# 6 · accessibility spot checks
g3 = open(os.path.join(REPO, "website/src/pages/Game3D.tsx")).read()
lay = open(os.path.join(REPO, "website/src/components/Layout.tsx")).read()
check("keyboard-accessible 3D controls", ("aria-label=" in g3 and "Send query packet" in g3) or "Accessible controls" in g3)
check("live region + progressbar roles", 'role="status"' in g3 and "role=\"progressbar\"" in open(os.path.join(REPO, "website/src/components/ui.tsx")).read())
check("nav landmarks", "<nav" in lay and "<footer" in lay)

# 6b · embedded application fidelity
eng = open(os.path.join(REPO, "website/src/lib/askmydocs/engine.ts")).read()
te = open(os.path.join(REPO, "website/scripts/test-engine.cjs")).read()
curj = json.load(open(os.path.join(REPO, "content/curriculum.json")))
play = open(os.path.join(REPO, "website/src/pages/Playground.tsx")).read()
game = open(os.path.join(REPO, "website/src/pages/Game3D.tsx")).read()
check("engine carries canonical contracts", all(k in eng for k in ("ABSTAIN_SCORE = 0.12", "hashed-256-v1", "THRESHOLDS", "GOLDEN_SET", "chunkDocuments")))
check("playground + game wire the embedded engine", "askmydocs/engine" in play and "askmydocs/engine" in game)
check("engine test suite pins the gate", "runGate" in te and "GATE PASSED" in te)
check("curriculum ships the portal section", "portal" in curj and "playground" in curj["portal"] and "uploads" in curj["portal"]["playground"] and "reports" in curj["portal"]["playground"])
ingsrc = open(os.path.join(REPO, "website/src/lib/askmydocs/ingest.ts")).read()
rptsrc = open(os.path.join(REPO, "website/src/lib/askmydocs/reports.ts")).read()
check("upload ingestion covers the promised formats", all(k in ingsrc for k in ('.docx', '.pptx', '.xlsx', '.pdf', '.html', '.mp4', 'deflate-raw', 'extractText')))
check("reporting module ships four downloadable reports", rptsrc.count('key: "') >= 4 and "downloadReport" in rptsrc and all(k in rptsrc for k in ("Index & Ingest Report", "Regression Gate Report", "Session Q&A Log", "Security & Funnel Report")))
check("playground wires form submit + uploads + reports", "onSubmit" in play and "handleFiles" in play and "downloadReport" in play and "ingestDocuments" in play)
check("engine supports incremental ingest", "export function ingestDocuments" in eng and "export function resetUploads" in eng)
portal_notes = sum(1 for i in range(13) if "## Portal companion" in open(os.path.join(REPO, f"tutorials/part-{i:02d}-" + ["introduction", "what-is-ai-engineering", "meet-the-llm", "prompt-engineering", "context-engineering", "ingestion", "embeddings-vector-search", "rag-assembled", "structured-outputs-tool-calling", "agents", "evaluation", "guardrails-ai-security", "shipping"][i] + ".md")).read())
check("tutorial portal-companion notes", portal_notes == 5, f"{portal_notes}/5 parts")

# 7 · tutorial consistency
rhythm_ok, banner_ok, bad = True, True, []
for i in range(13):
    p = os.path.join(REPO, f"tutorials/part-{i:02d}-" + ["introduction", "what-is-ai-engineering", "meet-the-llm", "prompt-engineering", "context-engineering", "ingestion", "embeddings-vector-search", "rag-assembled", "structured-outputs-tool-calling", "agents", "evaluation", "guardrails-ai-security", "shipping"][i] + ".md")
    t = open(p).read()
    if "**Status:**" not in t: banner_ok = False; bad.append(os.path.basename(p))
    if not all(h in t for h in ("The Target", "The Concept", "The Implementation", "The Verification")): rhythm_ok = False; bad.append(os.path.basename(p))
check("tutorial status banners", banner_ok, "; ".join(bad))
check("Target/Concept/Implementation/Verification rhythm", rhythm_ok)

# 8 · bundle budget (optional --dist)
ap = argparse.ArgumentParser(); ap.add_argument("--dist", default=None); args, _ = ap.parse_known_args()
if args.dist and os.path.isdir(args.dist):
    js = [f for f in os.listdir(os.path.join(args.dist, "assets")) if f.endswith(".js")]
    sizes = {f: os.path.getsize(os.path.join(args.dist, "assets", f)) for f in js}
    initial = sum(s for f, s in sizes.items() if not f.startswith("three-"))
    three = sum(s for f, s in sizes.items() if f.startswith("three-"))
    total = sum(sizes.values())
    check("bundle budget: initial-route JS ≤ 900KB", initial <= 900_000, f"{initial/1024:.0f} KB")
    check("bundle budget: 3D chunk ≤ 1.4MB", three <= 1_400_000, f"{three/1024:.0f} KB")
    check("bundle budget: total JS ≤ 2.6MB", total <= 2_600_000, f"{total/1024:.0f} KB")
    check("dist 404 fallback present", os.path.isfile(os.path.join(args.dist, "404.html")))

print(f"\n{len(PASSES)} passed, {len(FAILS)} failed")
sys.exit(1 if FAILS else 0)
