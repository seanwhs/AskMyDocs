> **Status:** Completed: Part 4 — Context Engineering: You Are the Scene-Setter · **Active:** Part 5 — Ingestion: From Documents to Index Cards · **Next:** Part 6 — Embeddings and Vector Search: Meaning as Geometry

## What this part covers

- Explain chunking with the Four Questions and the chunk-size trade-off
- Build a deterministic loader and defend determinism as a feature
- Describe section-aware, paragraph-packed chunking with one-paragraph overlap
- Design chunk IDs as a stable contract that citations and evaluations can rely on

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| The RAG Pipeline | Parts 0–4 (workspace, models, LLM, prompts, context) | 90 min | `scripts/make_corpus.py`, `src/askmydocs/loader.py`, `src/askmydocs/chunker.py`, `tests/selfcheck_m05.py` | Turn 15 markdown documents into exactly 32 addressable, stably-named chunks |

In this part you build the front door of AskMyDocs: a script that writes the fifteen-document NimbusCloud sample corpus, a loader that reads it in a fixed order, and a chunker that cuts each document into retrieval-ready index cards — 15 files in, exactly 32 chunks out, each with an ID that Part 7's citations and Part 10's evaluations will depend on. Everything runs offline, standard library only.

## Step 1 — Generate the NimbusCloud corpus

### The Target

A script, `scripts/make_corpus.py`, that writes fifteen markdown files into `corpus/nimbuscloud/` — the raw material every later part retrieves from.

### The Concept

**What it is.** The **corpus** is the body of documents your assistant may answer from: fifteen markdown files about a fictional cloud platform called NimbusCloud, each with one `#` H1 title and two or three `##` H2 sections of solid prose paragraphs.

**Why it matters.** Retrieval can only be as good as the text you store. Concrete sample facts (times, quotas, commands) let later parts *check* answers against known text instead of judging vibes, and because a script writes the files, every reader has byte-identical documents — the first ingredient of reproducibility.

**When to use it (and when not).** Use a generated fixture corpus while building and testing; swap in your own documents later by pointing the loader at their folder. Do not hand-write test corpora file by file — a script keeps them identical across machines and re-runs.

**How it works, step by step.** The script holds the fifteen documents as data (filename, title, section bodies) and `render()` turns each entry into markdown: one H1 line, then per section an H2 heading and one paragraph. Running it is idempotent — run it twice, get the same fifteen files.

### The Implementation

#### scripts/make_corpus.py

```python
"""Create the NimbusCloud sample corpus: 15 markdown documents, identical on every re-run. Each doc has an H1 title and 2-3 H2 sections of prose with concrete facts for evaluation."""
from pathlib import Path

# (filename, H1 title, [(H2 heading, paragraph), ...])
DOCS: list[tuple[str, str, list[tuple[str, str]]]] = [
    ("01-getting-started.md", "Getting Started with NimbusCloud", [
        ("Creating a project", "A project is a workspace that holds your instances, storage, and settings. Create one from the dashboard with a unique name and a region, and every resource you make afterwards belongs to exactly one project. Projects scope billing, quotas, and access control, which keeps teams and environments cleanly separated."),
        ("Installing the CLI", "The nim CLI ships as a single static binary for Linux, macOS, and Windows. Download it from the dashboard, add it to your PATH, and run nim auth login to connect it to your account. The token it stores expires after thirty days, so re-authenticate when commands start failing.")]),
    ("02-compute.md", "Compute Instances", [
        ("Instance types", "NimbusCloud offers three instance families: standard for general workloads, compute-optimized for batch jobs, and memory-optimized for caches. Each family comes in small, medium, and large sizes. Matching capacity to load inside one family is cheaper than changing families later."),
        ("Scaling instances", "Autoscaling adds instances when CPU stays above seventy percent for five minutes, and scale-down events wait ten minutes to prevent flapping when traffic dips. You can also change the instance count manually from the dashboard or with nim scale.")]),
    ("03-storage.md", "Object Storage", [
        ("Buckets and regions", "Object storage buckets are regional: new buckets land in ap-southeast-1 unless you pass an explicit region flag at creation time. A bucket name must be unique within its region and can hold an unlimited number of objects. Objects inside one bucket always stay in that bucket's region."),
        ("Uploads and lifecycle", "Upload objects with nim storage put, which streams files over HTTPS and verifies checksums on arrival. Lifecycle rules can expire old versions after thirty days or move cold objects to cheaper archive storage automatically.")]),
    ("04-networking.md", "Networking", [
        ("Virtual networks", "Every project gets a default virtual network with one subnet per availability zone, and custom subnets use CIDR ranges you choose. Instances attach to one or more subnets and receive private addresses automatically. Traffic between subnets stays inside the project unless you publish it."),
        ("Load balancers", "A load balancer distributes traffic across healthy instances in the same region, hitting a health-check path you configure every ten seconds. TLS termination happens at the balancer, so instances can serve plain HTTP internally.")]),
    ("05-databases.md", "Managed Databases", [
        ("Supported engines", "Managed databases run PostgreSQL 16, MySQL 8, and Redis 7, and engine minor versions patch automatically during maintenance windows. Each database gets a private endpoint reachable only from instances inside the same project network."),
        ("Backups and restores", "Daily backups run at 02:00 SGT and are retained for seven days. Restores create a brand new database instance rather than overwriting the original, and point-in-time recovery reaches back to the last transaction within that retention period.")]),
    ("06-security.md", "Security", [
        ("Encryption at rest", "All data at rest is encrypted with AES-256, and keys are managed per project and rotated every ninety days. You can bring your own key by granting the storage service access to a key in your own account, which keeps root control with you."),
        ("Audit logs", "Every administrative action lands in an audit log entry that survives for one year, including who did what and from where. Stream audit events to your own sink with a signed webhook for long-term retention.")]),
    ("07-identity-sso.md", "Identity and SSO", [
        ("SAML single sign-on", "Team SSO uses SAML 2.0: register your identity provider metadata once, and every member signs in through it. SCIM provisioning keeps group membership in sync, deactivating accounts the same day they lose access in your provider."),
        ("Roles and permissions", "Three built-in roles cover most teams: viewer, editor, and admin. Custom roles combine granular permissions when the defaults do not fit, and role changes take effect at the next sign-in rather than mid-session.")]),
    ("08-monitoring.md", "Monitoring", [
        ("Metrics and alerts", "Metrics for CPU, memory, disk, and network are collected every minute and kept for thirteen months. Alert rules compare a metric against a threshold and fire a notification when it stays breached for two consecutive minutes."),
        ("Notification channels", "Alerts route to email, webhooks, or chat channels you register per project. Each channel can be muted during maintenance windows so routine patching does not page anyone at night.")]),
    ("09-maintenance-windows.md", "Maintenance Windows", [
        ("Maintenance windows", "The NimbusCloud maintenance window is Sunday 01:00-03:00 SGT, and routine patching happens inside it once a week. Instances may restart during the window, so deployments should tolerate a two minute blip. Nothing outside this window restarts without an incident."),
        ("Skipping or rescheduling", "You can postpone a maintenance round once per instance by up to seven days from the dashboard. Critical security patches cannot be postponed and always run in the earliest window, whatever you scheduled."),
        ("Notifications", "A reminder banner appears in the dashboard seventy-two hours before each window. Email notices go to project admins only, one week ahead and one day ahead.")]),
    ("10-incident-response.md", "Incident Response", [
        ("Severity levels", "Incidents are classified SEV-1 through SEV-4: SEV-1 means total outage, while SEV-4 covers cosmetic defects. Severity decides the response, so SEV-1 pages the on-call engineer immediately while SEV-4 waits for business hours."),
        ("Status page and updates", "Public incident updates post to the status page every thirty minutes during a SEV-1 or SEV-2 event. Each update states what is known, what is next, and when the next update lands."),
        ("Post-incident reviews", "Every SEV-1 and SEV-2 incident gets a written review within five working days. Reviews list timelines and action items, and are shared with all project admins.")]),
    ("11-runbooks.md", "Runbooks", [
        ("Rotate the API key", "Run nim auth rotate to mint a replacement API key; the old key keeps working for twenty-four hours. Update your deployment environment with the new key, then revoke the old one with nim auth revoke. Verify a deploy succeeded before revoking anything."),
        ("Rolling back a deploy", "Open the Deployments tab and press Rollback, or run `nim rollback --to <deploy-id>` from the CLI. A rollback reuses the previous build artifact, so it completes in about two minutes without rebuilding.")]),
    ("12-api-reference.md", "API Reference", [
        ("Authentication", "The API base URL is https://api.nimbuscloud.example/v1, and every request sends your key as a bearer token in the Authorization header. Keys are created in the dashboard and can be scoped to read-only access."),
        ("Rate limits", "Read endpoints allow sixty requests per minute per key, and write endpoints allow twenty. When you exceed a limit, the API answers 429 with a Retry-After header telling you how long to wait.")]),
    ("13-quotas.md", "Quotas", [
        ("Default quotas", "The default compute quota is 8 vCPU per project, storage quotas start at five hundred gigabytes per region, and instance count is capped at twenty per project. Quotas apply per project, not per account."),
        ("Requesting increases", "Open a quota request from the dashboard; approvals usually land within two business days. Quota reviews check your usage history and billing status before granting any increase.")]),
    ("14-billing.md", "Billing", [
        ("Billing cycles and invoices", "Invoices are issued on the first day of each month for the previous month's usage. Each invoice itemizes compute hours, storage gigabyte-months, and network transfer separately, so spikes are easy to attribute."),
        ("Payment methods", "Cards and bank transfer are accepted, and card charges settle automatically on issue. Failed payments retry three times before the account is suspended.")]),
    ("15-deprecations.md", "Deprecations", [
        ("Current deprecations", "The legacy nim deploy v1 command is deprecated and will be removed in March 2027. Deprecation notices appear in CLI output and in release notes six months before removal."),
        ("Migration guides", "Each deprecated feature links to a migration guide with side-by-side command examples. Migrations are tested against a sandbox project before you touch production.")]),
]


def render(title: str, sections: list[tuple[str, str]]) -> str:
    """Render one doc: an H1, then each H2 section followed by a blank line."""
    parts: list[str] = [f"# {title}", ""]
    for heading, body in sections:
        parts.extend([f"## {heading}", "", body.strip(), ""])
    return "\n".join(parts).rstrip() + "\n"


def main() -> None:
    root = Path(__file__).resolve().parent.parent / "corpus" / "nimbuscloud"
    root.mkdir(parents=True, exist_ok=True)
    for filename, title, sections in DOCS:
        (root / filename).write_text(render(title, sections), encoding="utf-8")
    print(f"wrote {len(DOCS)} documents to {root}")


if __name__ == "__main__":
    main()
```

### The Verification

```text
$ rm -rf corpus && python scripts/make_corpus.py
$ ls corpus/nimbuscloud | wc -l
wrote 15 documents to .../corpus/nimbuscloud
15
```

The pass condition: exactly 15 files exist, and `head -8 corpus/nimbuscloud/09-maintenance-windows.md` shows the H1 `# Maintenance Windows`, the `## Maintenance windows` heading, and the window paragraph starting "The NimbusCloud maintenance window is Sunday 01:00-03:00 SGT". (Sample data — illustrative modeling parameters, not measurements of a real system.)

## Step 2 — The loader: determinism is a feature

### The Target

`src/askmydocs/loader.py` — `load_corpus(directory)` returning `Doc` records in a fixed, sorted order.

### The Concept

**What it is.** A **loader** reads every file in the corpus and returns `Doc` records: a stable `doc_id` (filename without extension), the `title` (first `#` heading), and the full `text`. AskMyDocs' loader is *deterministic* — same corpus in, same documents out, in the same order, every time.

**Why it matters.** The loader sorts file paths before reading, so document order never depends on filesystem quirks. That habit makes chunk IDs reproducible, and chunk IDs are referenced by citations, selfchecks, and Part 10's golden questions. If loading shuffled the corpus like a deck of cards, an ID such as `09-maintenance-windows:000` would point somewhere different every run.

**When to use it (and when not).** A sorted loader is right when filenames are already stable identifiers, as ours are (`01-getting-started.md` becomes `01-getting-started`). If your filenames contain spaces or capitals, normalize them into kebab-case IDs once, at load time.

**How it works, step by step.** (1) If the directory is missing or holds no markdown, raise `CorpusMissingError` loudly — an empty "success" would only surface days later when every question abstains. (2) Glob `*.md` recursively and sort the paths. (3) Read each file, take the first `# ` heading as the title (falling back to the doc_id), append a `Doc`.

### The Implementation

#### src/askmydocs/loader.py

```python
"""Corpus loader - deterministic, sorted, loud about misconfiguration."""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

_TITLE_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)


@dataclass
class Doc:
    """One source document loaded from the corpus."""
    doc_id: str   # filename without extension, e.g. "02-compute"
    title: str    # first "# " heading, e.g. "Compute Instances"
    text: str     # full file content


class CorpusMissingError(RuntimeError):
    """The corpus directory is missing or holds no markdown files."""


def load_corpus(corpus_dir: Path) -> list[Doc]:
    """Load every .md file under corpus_dir, sorted by relative path."""
    corpus_dir = Path(corpus_dir)
    if not corpus_dir.is_dir():
        raise CorpusMissingError(f"corpus directory not found: {corpus_dir}")
    paths = sorted(corpus_dir.rglob("*.md"))
    if not paths:
        raise CorpusMissingError(f"corpus holds no markdown: {corpus_dir}")
    docs: list[Doc] = []
    for path in paths:
        text = path.read_text(encoding="utf-8")
        match = _TITLE_RE.search(text)
        title = match.group(1).strip() if match else path.stem
        docs.append(Doc(doc_id=path.stem, title=title, text=text))
    return docs
```

### The Verification

```text
$ PYTHONPATH=src python -c "
from pathlib import Path; from askmydocs.loader import load_corpus
docs = load_corpus(Path('corpus/nimbuscloud'))
print(len(docs), docs[0].doc_id, '|', docs[-1].doc_id)
try: load_corpus(Path('corpus/does-not-exist'))
except Exception as exc: print(type(exc).__name__)
"
15 01-getting-started | 15-deprecations
CorpusMissingError
```

The pass condition: 15 docs load in filename order, and a bad path fails loudly with `CorpusMissingError` instead of returning an empty list.

## Step 3 — The chunker: sections, paragraphs, packed chunks

### The Target

`src/askmydocs/chunker.py` — `chunk_documents(docs)` turning each `Doc` into heading-scoped `Chunk` records with IDs like `09-maintenance-windows:000`.

### The Concept

**What it is.** A **chunk** is the atomic unit of retrieval: a heading-scoped, paragraph-packed slice of one document with a stable ID. AskMyDocs' chunker is *heading-aware* (cuts at markdown headings) and *paragraph-preserving* (never slices a sentence in half).

**Why it matters.** In Part 6 every chunk becomes one point in a space of meaning. A tight, single-idea section becomes a sharp point that matches questions precisely; a whole page becomes a fuzzy average of everything it mentions. Bad chunks break answers even with a perfect embedder and model — chunking is the highest-leverage decision in the pipeline.

**When to use it (and when not).** Use heading-aware chunking on prose documentation like this corpus. Do not chunk tiny documents that fit one passage anyway, and do not force prose chunking onto structured records (JSON lines, CSV facts): the record is the natural unit there.

**How it works, step by step.** (1) `_split_sections` opens a new section at every `#`–`######` heading, keeping the stack of headings above it as `heading_path` — an `##` under an `#` yields `["Maintenance Windows", "Maintenance windows"]`. (2) Each section body splits into paragraphs on blank lines. (3) `_pack_paragraphs` greedily joins whole paragraphs while they fit `CHUNK_SIZE_TOKENS = 120` tokens (measured with Part 4's `estimate_tokens`), then carries its last `OVERLAP_PARAGRAPHS = 1` paragraph into the next chunk — that **overlap** keeps a sentence straddling a boundary fully present in both neighbours. (4) `_split_long_paragraph` is the safety valve: an oversized paragraph is cut at *sentence* boundaries, never mid-sentence. Every chunk gets `chunk_id = f"{doc_id}:{ordinal:03d}"`, and because every section in this corpus fits one chunk, 15 documents yield **exactly 32 chunks**: thirteen docs with 2 sections plus two docs with 3 sections (09 and 10).

### The Implementation

#### src/askmydocs/chunker.py

```python
"""Heading-aware, paragraph-preserving chunker: split at headings, pack
whole paragraphs up to a token budget, overlap one across boundaries,
never cut mid-sentence.
"""
from __future__ import annotations

import re

from askmydocs.config import CHUNK_SIZE_TOKENS, OVERLAP_PARAGRAPHS
from askmydocs.context import estimate_tokens
from askmydocs.loader import Doc
from askmydocs.models import Chunk

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
_PARAGRAPH_RE = re.compile(r"\n\s*\n")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


def _split_sections(text: str) -> list[tuple[list[str], list[str]]]:
    """Group lines into (heading_path, body_lines) sections."""
    sections: list[tuple[list[str], list[str]]] = [([], [])]
    heading_path: list[str] = []
    for line in text.splitlines():
        match = _HEADING_RE.match(line)
        if match:
            level, title = len(match.group(1)), match.group(2).strip()
            heading_path = heading_path[: level - 1]
            heading_path.append(title)
            sections.append((list(heading_path), []))
        else:
            sections[-1][1].append(line)
    return sections


def _split_long_paragraph(paragraph: str, budget_tokens: int) -> list[str]:
    """Safety valve: cut an oversized paragraph at sentence ends; a single
    over-budget sentence is hard-cut - the only mid-sentence cut."""
    parts: list[str] = []
    current = ""
    for sentence in _SENTENCE_SPLIT_RE.split(paragraph):
        candidate = f"{current} {sentence}".strip()
        if estimate_tokens(candidate) <= budget_tokens:
            current = candidate
            continue
        if current:
            parts.append(current)
        words: list[str] = []
        for word in sentence.split():
            joined = " ".join([*words, word])
            if words and estimate_tokens(joined) > budget_tokens:
                parts.append(" ".join(words))
                words = [word]
            else:
                words.append(word)
        current = " ".join(words)
    if current:
        parts.append(current)
    return parts


def _pack_paragraphs(paragraphs: list[str], budget_tokens: int,
                     overlap_paragraphs: int) -> list[str]:
    """Pack whole paragraphs; carry the last `overlap_paragraphs` into
    the next chunk so a sentence near a boundary is never orphaned."""
    pieces: list[str] = []
    for paragraph in paragraphs:
        pieces.extend(_split_long_paragraph(paragraph, budget_tokens))
    chunks: list[str] = []
    buffer: list[str] = []
    for piece in pieces:
        if buffer and estimate_tokens("\n\n".join([*buffer, piece])) > budget_tokens:
            chunks.append("\n\n".join(buffer))
            tail = buffer[-overlap_paragraphs:] if overlap_paragraphs > 0 else []
            if tail and estimate_tokens("\n\n".join([*tail, piece])) > budget_tokens:
                tail = []  # never let the overlap itself overflow the budget
            buffer = list(tail)
        buffer.append(piece)
    if buffer:
        chunks.append("\n\n".join(buffer))
    return [c for c in chunks if c.strip()]


def chunk_documents(docs: list[Doc], *, chunk_size_tokens: int = CHUNK_SIZE_TOKENS,
                    overlap_paragraphs: int = OVERLAP_PARAGRAPHS) -> list[Chunk]:
    """Split Documents into heading-scoped Chunks with stable IDs."""
    chunks: list[Chunk] = []
    for doc in docs:
        doc_id, ordinal = doc.doc_id, 0
        for heading_path, body_lines in _split_sections(doc.text):
            body = "\n".join(body_lines).strip()
            if not body:
                continue
            paragraphs = [p.strip() for p in _PARAGRAPH_RE.split(body) if p.strip()]
            for text in _pack_paragraphs(paragraphs, chunk_size_tokens, overlap_paragraphs):
                chunks.append(Chunk(
                    chunk_id=f"{doc_id}:{ordinal:03d}",
                    doc_id=doc.doc_id, title=doc.title,
                    heading_path=list(heading_path), text=text, ordinal=ordinal,
                ))
                ordinal += 1
    return chunks
```

### The Verification

```text
$ PYTHONPATH=src python -c "
from pathlib import Path; from askmydocs.loader import load_corpus
from askmydocs.chunker import chunk_documents
chunks = chunk_documents(load_corpus(Path('corpus/nimbuscloud')))
print(len(chunks), chunks[0].chunk_id, chunks[-1].chunk_id)
print(' > '.join(chunks[0].heading_path))
"
32 01-getting-started:000 15-deprecations:001
Getting Started with NimbusCloud > Creating a project
```

The pass condition: the corpus yields **exactly 32 chunks**, IDs follow `doc_id:000` with a zero-padded ordinal, and each heading path names where the chunk lives in the outline. (Sample data — illustrative modeling parameters, not measurements of a real system.)

## Step 4 — The part selfcheck

### The Target

`tests/selfcheck_m05.py` — a script that locks this part's invariants in place and exits non-zero on any failure.

### The Concept

**What it is.** A **selfcheck** is the per-part assertion script: it verifies the corpus file count, the sorted doc order, the 32-chunk total, the ID format, the token budget, and the overlap behavior.

**Why it matters.** From Part 10 onward every change to chunking is judged by a quality gate, and the gate needs a stable starting point. The selfcheck pins the numbers that must not drift silently — 15 documents, 32 chunks — and the ID format downstream parts depend on.

**When to use it (and when not).** Run it after every edit to these files and before starting Part 6, whose `ingest` command will build on this stage. Do not grow it into a full test suite yet — each part adds its own selfcheck, and Part 10 does the heavyweight measuring.

**How it works, step by step.** Plain `assert` statements, no framework: five invariant checks plus one synthetic packing demo that proves one paragraph of overlap really crosses a chunk boundary.

### The Implementation

#### tests/selfcheck_m05.py

```python
"""Part 5 selfcheck. Run: PYTHONPATH=src python tests/selfcheck_m05.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from askmydocs.chunker import _pack_paragraphs, chunk_documents  # noqa: E402
from askmydocs.config import CHUNK_SIZE_TOKENS, OVERLAP_PARAGRAPHS  # noqa: E402
from askmydocs.context import estimate_tokens  # noqa: E402
from askmydocs.loader import load_corpus  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
docs = load_corpus(ROOT / "corpus" / "nimbuscloud")
chunks = chunk_documents(docs)

assert len(docs) == 15 and [d.doc_id for d in docs] == sorted(d.doc_id for d in docs)
assert len(chunks) == 32
assert all(c.chunk_id == f"{c.doc_id}:{c.ordinal:03d}" for c in chunks)
assert all(c.heading_path and c.heading_path[0] == c.title for c in chunks)
assert all(estimate_tokens(c.text) <= CHUNK_SIZE_TOKENS for c in chunks)

# Overlap, demonstrated on squeezed synthetic paragraphs (tiny budget).
packed = _pack_paragraphs(["alpha beta gamma.", "delta epsilon zeta.",
                           "eta theta iota."], budget_tokens=10,
                          overlap_paragraphs=OVERLAP_PARAGRAPHS)
assert len(packed) == 2 and packed[1].startswith("delta epsilon zeta.")
print(f"selfcheck m05: 15 docs, {len(chunks)} chunks, all invariants hold")
```

### The Verification

```text
$ PYTHONPATH=src python tests/selfcheck_m05.py
selfcheck m05: 15 docs, 32 chunks, all invariants hold
```

The pass condition: the script prints the one-line summary and exits 0; any violated invariant raises `AssertionError` and exits non-zero. (Sample data — illustrative modeling parameters, not measurements of a real system.)

## Pitfall Trap Lab: The Fixed-Split Chunking Trap

**The trap:** chunk every 500 characters, blindly — the first splitter anyone writes, and quietly wrong. The scenario: replace the chunker with a fixed character chopper and ingest the runbooks document.

```python
# The tempting five-line splitter - DO NOT SHIP THIS
def chop(text: str, size: int = 500) -> list[str]:
    return [text[i : i + size] for i in range(0, len(text), size)]
```

The broken output: `chop()` slices `11-runbooks.md` wherever character 500 falls — mid-sentence. The heading `## Rotate the API key` lands at the tail of one chunk while a step starts the next: `ours. Update your deployment environment with the new key, then revoke the old one...` — a fragment with no subject, no heading, and no instructions. Retrieved alone, that fragment is exactly what the model quotes, and the answer omits the one thing the user asked for. Two failure classes, both invisible in the code and obvious only in answers: mid-sentence fragments embed into vectors representing partial thoughts, and headings get separated from their content — chunks about two things, vectors about nothing.

The corrective derivation: a heading is the one place an author *announced* a change of subject, so it is the only honest place to cut. Whole paragraphs are the smallest units that read like coherent notes and embed like single ideas. The fix is the chunker you built in Step 3 — split at headings, pack whole paragraphs up to the budget, overlap one paragraph so nothing is orphaned, and keep IDs stable so re-ingestion does not churn the store:

```text
$ PYTHONPATH=src python -c "
from pathlib import Path; from askmydocs.loader import load_corpus
from askmydocs.chunker import chunk_documents
docs = load_corpus(Path('corpus/nimbuscloud'))
rb = next(d for d in docs if d.doc_id == '11-runbooks')
for c in chunk_documents([rb]):
    print(c.chunk_id, '|', ' > '.join(c.heading_path), '|', c.text[:40])
"
11-runbooks:000 | Runbooks > Rotate the API key | Run nim auth rotate to mint a replacem
11-runbooks:001 | Runbooks > Rolling back a deploy | Open the Deployments tab and press
```

Every chunk opens under a heading and with a complete sentence. A change is not an improvement until measurement says so — in Part 10 the golden set arbitrates chunk size, never your eye. (Sample data — illustrative modeling parameters, not measurements of a real system.)

Self-check question: what breaks if chunk IDs change on every re-ingestion even when the content did not?

<details><summary>Reveal answer</summary>Evaluations lose comparability (hit@4 and MRR move for non-content reasons), cached metadata dangles, and the regression gate fires on false diffs. The ID is a contract: citations, golden questions, and 2 a.m. log greps all assume `11-runbooks:000` points at the same text tomorrow that it points at today.</details>

## Self-check

1. Why is a deterministic loader a feature rather than a nicety?

<details><summary>Reveal answer</summary>Same inputs must produce the same chunks and IDs, so evaluations are comparable across runs, citations stay valid, and re-ingestion does not churn the store. Determinism is what makes every later layer — embedder, retriever, gate — verifiable.</details>

2. What does the one-paragraph overlap between neighbouring chunks prevent?

<details><summary>Reveal answer</summary>The sentence that lives in both neighbours getting cut. Overlap keeps a boundary-straddling sentence fully present in both chunks, so whichever one retrieval picks, the sentence arrives with a compatible neighbour instead of alone.</details>

3. When should you not chunk at all?

<details><summary>Reveal answer</summary>When documents are tiny, well-bounded units — index them whole — or when the material is structured records (JSON lines, CSV facts), where the record itself is the natural retrieval unit and flattening it to prose destroys structure the model could have used.</details>

## Coming next

The 32 index cards now need coordinates: Part 6 turns each chunk into a vector so "find me the passage about rolling back a deploy" becomes a geometry problem instead of a word-matching problem. You will compute a cosine similarity by hand and build a working embedder from a hash function and a counter.

## Portal companion

Open the Playground (/playground) and check the ingest badges: **15 docs, 32 chunks, dim 256, hashed-256-v1** — the browser port runs the same deterministic chunker on the same corpus, so the numbers you produce here must match it. If your Python ingest prints anything else, your chunker drifted.
