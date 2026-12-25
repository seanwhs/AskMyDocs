> **Status:** Completed: Part 0 — Introduction & Workspace Setup · **Active:** Part 1 — What Is AI Engineering, Really? · **Next:** Part 2 — Meet the LLM: Tokens, Context Windows, and Guessing Well

## What this part covers

By the end of this part you will be able to:

- Distinguish the three roles people keep confusing: model researcher, ML engineer, AI engineer — and explain why you need none of the first two to succeed at the third.
- Name the four layers of the AI application stack and say which two you own end to end.
- Explain the Four-Question Framework and apply it to any new concept you meet in the rest of the series.
- Recount the six production habits and why demos fail without them.
- Decide when a problem does not need AI engineering at all — the first production decision you will make.

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Foundations | Part 0 environment (Python 3.12, `.venv`, NumPy) | 60 min | `src/askmydocs/__init__.py`, `models.py`, `config.py`, `selfcheck.py` | Frame AI engineering as a discipline and run the project's first self-check |

**What you build.** The skeleton of AskMyDocs, plus its two foundation files: `models.py`, which defines the Chunk — the index-card data structure every later stage produces and consumes — and `config.py`, which holds every knob in one boring, visible place. You also build the self-check harness, the growing quality gate that every future part extends and every future verification depends on. Almost no code, and still the most important part of the book: the mindset comes first, because every file after this one is the mindset made concrete.

**The stack, in one picture.** Picture the AI application stack as a four-layer cake. The bottom two layers are rented from providers and labs; the top two layers are yours, and they are what this book teaches.

```text
+------------------------------------------------------+
|  context layer        YOURS                          |
|  what the model sees: prompts, retrieved passages,   |
|  chunking, output shapes                             |
+------------------------------------------------------+
|  orchestration layer  YOURS                          |
|  request path, retrieval, guardrails, retries,       |
|  logging, configuration, error contracts             |
+------------------------------------------------------+
|  model layer          rented                         |
|  hosted APIs or self-hosted weights                  |
+------------------------------------------------------+
|  compute & infra      rented                         |
|  GPUs, inference servers, training clusters          |
+------------------------------------------------------+
```

Every AI product's quality is decided in the top two layers. The model is rented and identical for you and your competitors; the way you feed it, guard it, and measure it is not. That is why this book spends its pages there and treats the model as a component to be managed, not a marvel to be admired.

**The six production habits.** "Production-minded" sounds grand, but it decomposes into six concrete habits, each of which AskMyDocs practices from its very first file. This table is the book in miniature; every later part deepens one of its rows.

| Habit | What it means | AskMyDocs example |
| --- | --- | --- |
| Typed errors | Expected failures are classes with stable machine-readable codes, never bare strings | Structured error objects with a code and a request ID |
| Structured logs | One JSON object per log line, stable keys, queryable | Every request logs an ID, events, and durations |
| Validation at boundaries | Check input once, at the edge, before any expensive work | The question is checked before retrieval ever runs |
| Deterministic dev defaults | The system runs offline by default; real providers are a deployment choice | MockLLM and a hashed embedder pass all tests with no network |
| Measurement | Every request reports where its time went | Responses carry retrieve, generate, and total timings |
| Regression gates | A script, not a feeling, decides whether quality held | The Part 10 gate fails the build unless metrics clear thresholds |

**A demo is not a product.** The most expensive sentence in AI projects is "it works." Works on whose questions? Measured how? Reproducible when? If you cannot point to a dataset and a gate, what you have is a hope, and hopes do not survive contact with users.

## Step 1 — Create the project skeleton

### The Target

A `project` folder with the canonical layout — `src/askmydocs/`, `tests/`, `scripts/` — and an importable `askmydocs` package whose version string you can print.

### The Concept

**What it is.** AI engineering is the discipline of building reliable, testable, shippable applications around language models — the model is a rented component, not the product. It is worth spending a moment on the two jobs it is often confused with. Machine learning research creates and improves the models themselves: new architectures, training methods, benchmarks. It is doctoral-degree territory, and you do not need it — the frontier labs have done the research and rent the result through an API. Prompt wizardry is the other impostor: the belief that the whole job is typing cleverer sentences at a model until it behaves. Prompts matter, but a prompt is one configuration file in a system that also needs retrieval, validation, error handling, logging, evaluation, and deployment. AI engineering is the third job: the craft of everything wrapped around the model. If ML research builds the engine, AI engineering builds the car — chassis, brakes, dashboard, seatbelts, and the service manual.

**Why it matters.** Because the gap between a demo and a product is precisely this discipline, and the gap is where projects die. A demo answers six hand-picked questions in front of a friendly audience; a product must answer whatever a stranger types at 2 a.m., degrade gracefully when a provider times out, refuse to leak a customer's email address, and prove — with numbers — that last week's change did not make it worse. None of that comes from the model. All of it comes from the engineering around it.

**When to use it (and when not).** Use it whenever an LLM sits in a user-facing or decision-support path. Skip it for one-off scripts and experiments you can throw away — and skip it for problems a deterministic solution honestly wins (a form, a database query, a hand-written FAQ page). Restraint is an engineering skill; Part 1 returns to it at the end.

**How it works, step by step.** In practice, AI engineering cycles through a recognizable loop: frame the task as a narrow job the model can do; assemble the knowledge the model lacks (retrieval); shape the request (prompts and context); guard the boundaries (validation and defensive checks); generate and post-process (citations, structured output); measure (evaluation sets with thresholds); and ship behind ordinary software machinery (APIs, logs, containers, CI). AskMyDocs implements exactly this loop. Its layout is decided once, here: code lives in `src/askmydocs/`, tests in `tests/`, helper scripts in `scripts/`, and imports always read `from askmydocs.<module> import ...` with `src` on the path. The `src` layout plus the `PYTHONPATH=src` prefix from Part 0 means no packaging step is ever needed to run the project.

### The Implementation

Create the folders:

```bash
mkdir -p src/askmydocs tests scripts
```

#### src/askmydocs/__init__.py

```python
"""AskMyDocs — a documentation assistant built from zero to production.

A RAG system that answers questions about a corpus of documents, cites
the passages it used, abstains when the evidence is missing, and reports
its own timings.

Import layout: every module lives in askmydocs.*, for example:
    from askmydocs.models import Chunk
Run layout: keep `src` on the path, for example:
    PYTHONPATH=src python -m askmydocs.selfcheck
"""

__version__ = "0.1.0"
```

### The Verification

```text
$ PYTHONPATH=src python -c "import askmydocs; print(askmydocs.__version__)"
0.1.0
```

Pass condition: the command prints `0.1.0` with no traceback, proving the package imports and the `PYTHONPATH=src` mechanism works with real project code.

## Step 2 — Define the Chunk, the atom of retrieval

### The Target

`src/askmydocs/models.py` containing the `Chunk` dataclass — six fields that together describe one retrievable index card of one document.

### The Concept

**What it is.** RAG — Retrieval-Augmented Generation — is the pattern where, instead of asking a model to answer from memory, you first *retrieve* the few passages most relevant to the question, then *augment* the prompt with those passages, and only then ask the model to *generate* an answer grounded in what you handed it. It is an open-book exam: brilliant and fast, but the book is only the pages you put in front of it. A **chunk** is the unit that makes retrieval possible: a heading-scoped, self-contained slice of a document small enough to match a question precisely and complete enough to answer it.

**Why it matters.** Retrieval can only be as good as its units. A chunk that blends three topics matches nothing precisely; a chunk missing its heading carries no context about what it is *about*. Every stage downstream — embedding (Part 6), retrieval (Part 7), context assembly (Part 4) — consumes Chunks, so their shape is the one contract every module shares. Getting the fields right in Part 1 is why Part 5's chunker, Part 6's store, and Part 7's retriever all fit together without rework.

**When to use it (and when not).** Model knowledge as Chunks when documents exceed a paragraph or two and must be searched at meaning level. Do not chunk tiny, well-bounded documents — index them whole; chunking is a means, not a ritual. And do not invent per-stage data structures: if two stages need different shapes, adapt at the boundary, because shared contracts are what keep a pipeline debuggable.

**How it works, step by step.** A Chunk carries identity (`chunk_id`, stable and derivable), provenance (`doc_id`, `title`, `heading_path` — where the text came from and under which headings it sits), content (`text`), and position (`ordinal`, its place within its document). Part 5 will define the identifier convention `"{doc_id}:{ordinal:03d}"` — for example `09-maintenance-windows:002` — so the same document always produces the same chunk IDs on re-ingestion. That stability is what makes evaluations comparable and re-indexing churn-free. In Part 1, you only define the contract; the machinery that fills it arrives in Part 5.

### The Implementation

#### src/askmydocs/models.py

```python
"""AskMyDocs data models — the small, typed contracts between stages.

Part 1 defines the most important data structure in the project: the
Chunk, one retrievable index card of a document. Later parts add models
as the pipeline grows, but these six fields are the foundation every
other module builds on.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Chunk:
    """One retrievable unit of one document.

    Fields:
        chunk_id:     stable identifier, "{doc_id}:{ordinal:03d}" (Part 5).
        doc_id:       the document the chunk came from (filename stem).
        title:        the document's H1 title.
        heading_path: chain of headings the chunk sits under, e.g.
                      ["Maintenance windows", "Scheduling"].
        text:         the chunk's content, never split mid-sentence.
        ordinal:      the chunk's position within its document (0-based).
    """

    chunk_id: str
    doc_id: str
    title: str
    heading_path: list[str]
    text: str
    ordinal: int
```

### The Verification

```text
$ PYTHONPATH=src python -c "from askmydocs.models import Chunk; c = Chunk(chunk_id='demo-doc:000', doc_id='demo-doc', title='Demo document', heading_path=['Demo document', 'Getting started'], text='AskMyDocs turns documents into retrievable chunks.', ordinal=0); print(c.chunk_id, '|', c.heading_path, '|', c.ordinal)"
demo-doc:000 | ['Demo document', 'Getting started'] | 0
```

Pass condition: the command prints the chunk ID, the heading path list, and the ordinal with no errors, proving the dataclass constructs and every field round-trips.

## Step 3 — Put every knob in one place

### The Target

`src/askmydocs/config.py` holding the project's canonical constants: chunk size, overlap, embedder name, and top-k.

### The Concept

**What it is.** The production mindset: treating an AI application as a system that must be measured, guarded, and configured like any other — not as a model with a chat box glued on. Configuration is where that mindset becomes visible. Every number the pipeline depends on (how big a chunk is, how many passages enter the window, which embedder the store expects) lives in one file with one value each.

**Why it matters.** Six habits make the difference between a demo and a product: typed errors, structured logs, validation at boundaries, deterministic dev defaults, measurement, and regression gates. Central configuration quietly serves four of them. Deterministic dev defaults live here (the offline embedder name is a constant, not a hidden choice). Measurement depends on it (a metric computed against a changed constant is a lie). Regression gates need it (the gate in Part 10 compares behavior under *declared* settings). And debugging at 3 a.m. starts here, because "what was the system configured to do?" must be answerable in one file read.

**When to use it (and when not).** Put a value in config when stages must agree on it or you expect to tune it — chunk size, top-k, thresholds. Keep it out when a value is local to one function and will never be tuned; config sprawl is its own failure mode. The test: if two files need to agree, it is config.

**How it works, step by step.** Each constant gets a name in shouting-friendly caps, a comment naming the part that introduces it, and exactly one value. The constants defined here are introduced by later parts — chunking in Part 5, embeddings in Part 6, retrieval in Part 7 — but they are declared up front so every part of the series shares identical values. If a later part's verification ever contradicts this file, this file wins, and that part's text is in error.

### The Implementation

#### src/askmydocs/config.py

```python
"""AskMyDocs configuration — the knobs, in one boring, visible place.

Every number the pipeline depends on lives here, with the part that
introduces it. Values marked "used from Part N" are defined up front so
every part of the tutorial shares identical constants. When the eval
gate (Part 10) fails, this is the first file you re-read.
"""

# Project identity.
PROJECT_NAME = "askmydocs"

# Target size of one chunk, in tokens; Part 5 packs paragraphs up to
# this budget (used from Part 5).
CHUNK_SIZE_TOKENS = 120

# How many paragraphs neighbouring chunks share; overlap keeps a
# sentence that straddles a boundary retrievable in full (used from
# Part 5).
OVERLAP_PARAGRAPHS = 1

# Name and version of the embedding function. Query vectors and stored
# vectors must come from the same embedder, always (used from Part 6).
EMBEDDER_NAME = "hashed-256-v1"

# How many passages retrieval admits into the context window. The
# context budget in Part 4 spends this, and the retriever in Part 7
# enforces it (used from Parts 4 and 7).
TOP_K = 4
```

### The Verification

```text
$ PYTHONPATH=src python -c "from askmydocs import config; print(config.PROJECT_NAME, config.CHUNK_SIZE_TOKENS, config.OVERLAP_PARAGRAPHS, config.EMBEDDER_NAME, config.TOP_K)"
askmydocs 120 1 hashed-256-v1 4
```

Pass condition: the command prints exactly `askmydocs 120 1 hashed-256-v1 4`, proving all five constants are importable and carry the canonical values the rest of the series assumes.

## Step 4 — Build the self-check harness

### The Target

`src/askmydocs/selfcheck.py` — a runnable module that discovers every `check_` function, prints one result line per check, and exits nonzero when anything fails.

### The Concept

**What it is.** A self-check is a script that re-proves the project's invariants on demand: the files that must exist, the contracts that must hold, the constants that must match. The measurement habit in script form. AskMyDocs runs one after every part, and the same file grows — and keeps passing — through Part 12.

**Why it matters.** Because "it works" is not a measurement. A golden set and a gate — like the thirty-question eval you build in Part 10 — are what turn quality from a feeling into a number, and the self-check is that discipline in miniature, present from the very first file. When a check fails, you learn the failure's name and its location, not just a vague wrongness. That is also the honest answer to "why did the demo die in production?": nobody was measuring the thing that broke.

**When to use it (and when not).** Run the self-check after every part, before any experiment, and any time something feels off — it is the cheapest diagnostic you own. Do not mistake it for the full eval gate: the self-check proves structure and contracts; Part 10 proves answer quality on the golden set. One guards the skeleton, the other guards the product.

**How it works, step by step.** Each check is a plain function whose name starts with `check_`. It returns a one-line detail string on success and raises `AssertionError` with a specific message on failure. The runner discovers every `check_` function automatically (in alphabetical order, so output is stable), prints `[ok]` or `[FAIL]` per check, and exits 0 only when everything passes — which means Part 12 can wire this same file into CI as a gate without changing it. Three checks ship today: skeleton paths, the Chunk contract, and the config constants.

### The Implementation

#### src/askmydocs/selfcheck.py

```python
"""AskMyDocs self-check — the project's growing quality gate.

Run it after every part:

    PYTHONPATH=src python -m askmydocs.selfcheck

Every check prints one line. [ok] means the invariant held; [FAIL]
names the invariant that broke and what to fix. The command exits 0
only when every check passes, so Part 12 can wire this same file into
CI as a gate.

Adding checks: write a function whose name starts with check_, return
a one-line detail string, and raise AssertionError when the invariant
is violated. The runner discovers every check_ function automatically,
in alphabetical order.
"""
from __future__ import annotations

import sys
from pathlib import Path

from askmydocs.config import (
    CHUNK_SIZE_TOKENS,
    EMBEDDER_NAME,
    OVERLAP_PARAGRAPHS,
    TOP_K,
)
from askmydocs.models import Chunk

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def check_skeleton() -> str:
    expected = (
        "src/askmydocs/__init__.py",
        "src/askmydocs/models.py",
        "src/askmydocs/config.py",
        "src/askmydocs/selfcheck.py",
        "tests",
        "scripts",
    )
    missing = [rel for rel in expected if not (PROJECT_ROOT / rel).exists()]
    if missing:
        raise AssertionError(f"missing paths: {', '.join(missing)}")
    return f"all {len(expected)} skeleton paths present"


def check_chunk_model() -> str:
    chunk = Chunk(
        chunk_id="demo-doc:000",
        doc_id="demo-doc",
        title="Demo document",
        heading_path=["Demo document", "Getting started"],
        text="AskMyDocs turns documents into retrievable chunks.",
        ordinal=0,
    )
    if chunk.chunk_id != "demo-doc:000" or chunk.ordinal != 0:
        raise AssertionError("chunk_id/ordinal did not round-trip")
    if chunk.heading_path != ["Demo document", "Getting started"]:
        raise AssertionError("heading_path must stay a list of strings")
    return "Chunk round-trips chunk_id, doc_id, title, heading_path, text, ordinal"


def check_config_constants() -> str:
    if TOP_K != 4:
        raise AssertionError(f"TOP_K must be 4, got {TOP_K}")
    if CHUNK_SIZE_TOKENS != 120:
        raise AssertionError(f"CHUNK_SIZE_TOKENS must be 120, got {CHUNK_SIZE_TOKENS}")
    if OVERLAP_PARAGRAPHS != 1:
        raise AssertionError(f"OVERLAP_PARAGRAPHS must be 1, got {OVERLAP_PARAGRAPHS}")
    if EMBEDDER_NAME != "hashed-256-v1":
        raise AssertionError(f"EMBEDDER_NAME must be hashed-256-v1, got {EMBEDDER_NAME}")
    return "config matches canonical values (TOP_K=4, CHUNK_SIZE_TOKENS=120, OVERLAP_PARAGRAPHS=1, EMBEDDER_NAME=hashed-256-v1)"


def main() -> int:
    checks = [
        fn
        for name, fn in sorted(globals().items())
        if name.startswith("check_") and callable(fn)
    ]
    print("askmydocs self-check")
    failures = 0
    for check in checks:
        try:
            detail = check()
        except AssertionError as exc:
            failures += 1
            print(f"  [FAIL] {check.__name__}: {exc}")
        else:
            print(f"  [ok] {check.__name__}: {detail}")
    total = len(checks)
    if failures:
        print(f"result: {total - failures}/{total} checks passed — FIX BEFORE CONTINUING")
        return 1
    print(f"result: {total}/{total} checks passed — safe to continue")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

### The Verification

```text
$ PYTHONPATH=src python -m askmydocs.selfcheck
askmydocs self-check
  [ok] check_chunk_model: Chunk round-trips chunk_id, doc_id, title, heading_path, text, ordinal
  [ok] check_config_constants: config matches canonical values (TOP_K=4, CHUNK_SIZE_TOKENS=120, OVERLAP_PARAGRAPHS=1, EMBEDDER_NAME=hashed-256-v1)
  [ok] check_skeleton: all 6 skeleton paths present
result: 3/3 checks passed — safe to continue
```

Pass condition: three `[ok]` lines and a final `result: 3/3 checks passed — safe to continue`. To see the failure path work, temporarily change `TOP_K` in `config.py` to 5, run again, observe `[FAIL]`, then restore it — the gate catching a wrong value is the gate working.

## Pitfall Trap Lab: The Demo-to-Product Gap

The named trap: **shipping the demo.**

The reproducible scenario. A team demoed a chat wrapper over an LLM answering HR-policy questions. It worked live. Here is the entire "product" — a wrapper with no retrieval, no citations, no abstention, no measurements:

```python
# demo_wrapper.py — the whole "system"
from askmydocs.llm import MockLLM

llm = MockLLM()

def answer(question: str) -> dict:
    reply = llm.complete("You are a helpful assistant.", f"Question: {question}")
    return {"answer": reply}
```

And here is what an LLM behind this wrapper told a real employee two weeks after the demo (sample data — illustrative modeling parameters, not measurements of a real system):

```text
Q: What is the remote work allowance for 2025?
A: The remote work allowance is 180 SGD per month, claimed through the
   HR portal with receipts attached.
```

The 180 SGD allowance was retired in 2023. The model answered confidently, with no citation, from stale memory — and the wrapper passed the invented number straight through, because there was no citation to check, no abstention flag to audit, and no gate to catch the drift before release.

The corrective derivation. The wrapper failed not because the model is bad but because the wrapper owned none of the engineering: nothing grounded the answer in current documents, nothing checked what came out, nothing measured anything. The fix is to rebuild the demo as an AskMyDocs-style service with four properties. First, grounded retrieval: the answer is composed from passages fetched from the current corpus, not from model memory. Second, cited answers: every claim carries a marker pointing at the passage that justifies it, so a reviewer can check it in seconds. Third, honest abstention: when the evidence is missing, the system says so with a fixed, detectable phrase instead of inventing a number. Fourth, a golden set with a gate before any release: quality is a number compared against a threshold, not a vibe from a rehearsal. Parts 2 through 10 build each property; the response contract below is the shape the rebuilt system returns:

```python
# product response contract (shape introduced here, built in Part 7)
{
    "answer": "...",            # grounded, composed from retrieved passages
    "citations": [...],         # every claim mapped to a real chunk
    "abstained": False,         # True when evidence is missing
    "timings_ms": {...},        # retrieve / generate / total
}
```

Self-check question: which two layers of the four-layer stack does your team actually own, and what is one concrete habit for each?

<details><summary>Reveal answer</summary>

Orchestration (routing, retrieval, retries, tools, logging) and context (what you put in the window). One concrete habit for each: in the orchestration layer, keep prompts and configuration versioned like API contracts so changes are reviewable; in the context layer, budget the window like money — decide what earns its tokens instead of dumping everything in. The model layer is rented and identical for every competitor; these two layers are where your product's quality actually lives.
</details>

## Self-check

1. In one sentence each: what do machine learning research, prompt wizardry, and AI engineering actually do?

<details><summary>Reveal answer</summary>

ML research builds and improves the models themselves — architectures, training, benchmarks. Prompt wizardry types cleverer sentences at a model and stops there. AI engineering builds the reliable application around the model: retrieval, validation, measurement, deployment — treating the model as a powerful, slightly unpredictable rented component. You need neither of the first two to succeed at the third.
</details>

2. Which two layers of the stack do you own, and why does that decide product quality?

<details><summary>Reveal answer</summary>

Orchestration and context. The model layer is rented and identical for you and your competitors, so your differentiation — and your quality — comes from what you feed the model (context) and how you route, guard, and measure it (orchestration). The bottom two layers (compute and model) are procurement decisions; the top two are engineering.
</details>

3. Name three of the six production habits and the failure each prevents.

<details><summary>Reveal answer</summary>

Any three of: typed errors prevent unactionable string-matching failures; structured logs prevent unqueryable debugging at 3 a.m.; validation at boundaries prevents garbage reaching expensive work; deterministic dev defaults prevent tests that need network or keys; measurement prevents "it feels slow"; regression gates prevent silent quality drops between releases. The full six: typed errors, structured logs, boundary validation, deterministic dev defaults, measurement, regression gates.
</details>

## Coming next

Part 1 gave you the map; Part 2 opens the black box at the center of it — the language model itself. You will learn what a token is, why the context window is a hard wall rather than a soft suggestion, how temperature and top-p shape output, why the model remembers nothing between requests, and then give AskMyDocs its first working component: a client interface with a deterministic offline mock that answers, cites, and abstains.
