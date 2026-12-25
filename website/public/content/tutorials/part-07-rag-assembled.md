> **Status:** Completed: Part 6 — Embeddings and Vector Search: Meaning as Geometry · **Active:** Part 7 — Retrieval-Augmented Generation: AskMyDocs, Assembled · **Next:** Part 8 — Structured Outputs and Tool Calling
## What this part covers
- Narrate the life of one question through the full pipeline
- Explain RAG as an open-book exam, and when open-book still abstains
- Assemble the prompt contract: retrieved passages with markers, rules, output shape
- Wire the anti-hallucination airlock: citations must reference chunks that exist
- Instrument every request with its own timings

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| The RAG Pipeline | Parts 3, 5, 6 (prompts, chunks, vectors) | 90 min | `src/askmydocs/retriever.py`, `src/askmydocs/pipeline.py`, `src/askmydocs/cli.py` (ask), `tests/selfcheck_m07.py` | Ask AskMyDocs a question and get a cited, honest, timed answer |

You own every ingredient: 32 labelled chunks (Part 5), vectors and a cosine store (Part 6), a prompt contract (Part 3), and a deterministic MockLLM (Part 2). This part wires them into one request path — **RAG, Retrieval-Augmented Generation**: retrieve grounded passages, let the model answer only from them, verify every citation, and abstain honestly when the evidence is weak. The result is the complete AskMyDocs ask path, fully offline.
## Step 1 — The retriever: the R in RAG
### The Target
`src/askmydocs/retriever.py` — `retrieve(question, k=TOP_K)`, which returns the top-k `(chunk, score)` passages for a question, best first.
### The Concept
**What it is.** Retrieval turns a question into evidence. It embeds the question with the **same embedder** that embedded the corpus (the same-embedder rule from Part 6 is not optional here), asks the store for the cosine top-k, and returns ranked `(chunk, score)` pairs. Rank order matters: the pipeline assigns **markers** — the best chunk becomes `[1]`, the next `[2]` — and those markers become the vocabulary of the prompt, the answer, and the citations.

**Why it matters.** Retrieval quality is the ceiling on everything downstream: the model can only quote what retrieval found. `retrieve` is deliberately boring because every interesting decision was made earlier — the chunker's boundaries (Part 5), the embedder's geometry (Part 6), and now just plumbing done honestly.

**When to use it (and when not).** Embed-and-rank is the right tool when the *wording* of a question is unpredictable; do not use it for exact lookups — error codes and IDs are faster and perfectly precise with equality checks. An empty or whitespace question returns `[]` rather than embedding nothing.

**How it works, step by step.** (1) Guard: blank question in, empty list out. (2) Build the embedder from config and load the index from `data/index/store.sqlite3` — or raise `IndexMissingError` that names the ingest command, because a missing index is a misconfiguration, not an empty result. (3) `store.require_embedder(embedder.name)` refuses any embedder mismatch loudly. (4) `store.search(qvec, k)` returns the ranked passages.
### The Implementation
#### src/askmydocs/retriever.py
```python
"""Retriever - the R in RAG.

Embed the question with the SAME embedder that embedded the corpus
(mixing embedders silently produces garbage scores), then take the
cosine top-k from the store, best first.
"""
import numpy as np

from askmydocs.config import TOP_K
from askmydocs.hashed import get_embedder
from askmydocs.models import Chunk
from askmydocs.vector_store import DEFAULT_INDEX_PATH, VectorStore


class IndexMissingError(RuntimeError):
    """No index exists yet - run the ingest command first."""


def retrieve(question: str, k: int = TOP_K, *,
             embedder=None, store=None) -> list[tuple[Chunk, float]]:
    """Return the top-k (chunk, score) passages for a question, best first."""
    if not question.strip():
        return []
    embedder = embedder or get_embedder()
    store = store if store is not None else VectorStore.load(DEFAULT_INDEX_PATH)
    if store is None:
        raise IndexMissingError(
            "no index found - run: PYTHONPATH=src python -m askmydocs.cli ingest corpus/nimbuscloud")
    store.require_embedder(embedder.name)
    return store.search(np.asarray(embedder.embed(question), dtype=np.float32), k=k)
```
### The Verification
```text
$ PYTHONPATH=src python -c "
from askmydocs.retriever import retrieve
hits = retrieve('When is the NimbusCloud maintenance window?')
print(len(hits), hits[0][0].doc_id, hits[0][0].chunk_id)
print(hits[0][0].heading_path[-1])
print([h[0].doc_id for h in hits])
"
4 09-maintenance-windows 09-maintenance-windows:000
Maintenance windows
['09-maintenance-windows', '05-databases', '08-monitoring', '11-runbooks']
```

The pass condition: the maintenance-window question returns k=4 ranked chunks led by the `09-maintenance-windows` section — the exact chunk whose text names Sunday 01:00-03:00 SGT. Exact scores vary with the embedder; the ranking must not. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Step 2 — The pipeline: assemble, generate, airlock
### The Target
`src/askmydocs/pipeline.py` — `answer_question(question, k)` returning `Response(question, answer, citations, abstained, timings)`, with the anti-hallucination airlock and `ABSTAIN_SCORE = 0.12`.
### The Concept
**What it is.** RAG is an **open-book exam**. For every question the pipeline (1) retrieves top-k passages, (2) renders them as numbered `[[n]] (source: doc - heading)` blocks inside Part 3's `build_user_message(question, passages)` contract, (3) calls the LLM — the deterministic `MockLLM` from Part 2 by default — and (4) passes the answer through the **airlock**: every `[n]` citation must map to a chunk actually retrieved for *this* request, or it is dropped.

**Why it matters.** A model's weights are frozen: they know nothing private, nothing new, nothing about NimbusCloud. Grounding converts "what the model memorized" into "what your documents say", and the airlock converts *promises* into *receipts*: a hallucinated `[7]` with four passages retrieved produces no citation and can never reach the client dressed up as evidence. Two honest-abstention rules complete the exam: if the best cosine score is below `ABSTAIN_SCORE = 0.12`, the evidence is too weak — the pipeline never even calls the model; and if no citation survives grounding, the answer fails closed to the abstention sentence rather than an invention.

**When to use it (and when not).** Use RAG when answers must be grounded in a body of documents that is private, changing, or citable. Do not use it when a static FAQ answers ninety percent of questions (build the FAQ first), and not for general chat or computation the corpus cannot settle.

**How it works, step by step.** (1) Time the retrieval. (2) Abstain immediately on weak or empty evidence — skipping the call saves latency and cost, and asking a model to answer without evidence is asking it to invent. (3) Build the prompt, call `llm.complete(system, user)`, time it. (4) Run the airlock to ground citations. (5) Package `Response` with `timings` — `retrieve_ms`, `generate_ms`, `total_ms` — because per-stage timings are how production AI systems are debugged.
### The Implementation
#### src/askmydocs/pipeline.py
```python
"""The RAG pipeline - retrieve, generate, ground, respond.

RAG is an open-book exam: retrieve passages, let the model answer only
from them with [n] citations, then verify every citation maps to a chunk
actually retrieved for THIS request (the airlock). Weak evidence
abstains honestly instead of guessing.
"""
import re
import time
from dataclasses import dataclass

from askmydocs.config import TOP_K
from askmydocs.llm import MockLLM
from askmydocs.models import Chunk
from askmydocs.prompts import build_system_prompt, build_user_message
from askmydocs.retriever import retrieve

ABSTAIN_SCORE = 0.12  # cosine floor: below this the evidence is too weak to answer
ABSTAIN_ANSWER = "I could not find this in the indexed documents."

_MARKER_RE = re.compile(r"\[(\d+)\]")


@dataclass
class Citation:
    """A grounded reference from the answer back to a retrieved chunk."""
    marker: int
    chunk_id: str
    doc_id: str
    title: str
    heading: str
    score: float


@dataclass
class Response:
    """Everything one request produced: answer, citations, verdict, timings."""
    question: str
    answer: str
    citations: list[Citation]
    abstained: bool
    timings: dict[str, float]


def _heading(chunk: Chunk) -> str:
    return " > ".join(chunk.heading_path) or chunk.title


def _passages(hits: list[tuple[Chunk, float]]) -> list[str]:
    """Render each hit as a [[n]] (source: doc - heading) block for the prompt."""
    return [f"[[{i}]] (source: {c.doc_id} - {_heading(c)})\n{c.text}"
            for i, (c, _) in enumerate(hits, start=1)]


def airlock(answer: str, hits: list[tuple[Chunk, float]]) -> list[Citation]:
    """Keep only [n] markers that map to chunks actually retrieved.

    A hallucinated [9] with four passages retrieved produces no
    citation - it can never reach the client dressed up as evidence.
    """
    citations: list[Citation] = []
    for n in dict.fromkeys(int(m) for m in _MARKER_RE.findall(answer)):
        if 1 <= n <= len(hits):
            chunk, score = hits[n - 1]
            citations.append(Citation(n, chunk.chunk_id, chunk.doc_id,
                                      chunk.title, _heading(chunk), score))
    return citations


def answer_question(question: str, k: int = TOP_K, *, llm=None) -> Response:
    """One full request: retrieve, generate, ground, respond - with timings."""
    t0 = time.perf_counter()
    hits = retrieve(question, k=k)
    retrieve_ms = (time.perf_counter() - t0) * 1000
    if not hits or hits[0][1] < ABSTAIN_SCORE:  # no evidence: never ask a model to invent
        return Response(question, ABSTAIN_ANSWER, [], True,
                        {"retrieve_ms": retrieve_ms, "generate_ms": 0.0,
                         "total_ms": (time.perf_counter() - t0) * 1000})
    t1 = time.perf_counter()
    llm = llm or MockLLM()
    answer = llm.complete(build_system_prompt(),
                          build_user_message(question, _passages(hits)))
    generate_ms = (time.perf_counter() - t1) * 1000
    citations = airlock(answer, hits)
    if not citations:  # grounding failed - fail closed, never ship an ungrounded answer
        answer, citations = ABSTAIN_ANSWER, []
    return Response(question, answer, citations, not citations,
                    {"retrieve_ms": retrieve_ms, "generate_ms": generate_ms,
                     "total_ms": (time.perf_counter() - t0) * 1000})
```
### The Verification
```text
$ PYTHONPATH=src python -c "
from askmydocs.pipeline import ABSTAIN_SCORE, airlock
from askmydocs.retriever import retrieve
hits = retrieve('When is the NimbusCloud maintenance window?')
print('ABSTAIN_SCORE =', ABSTAIN_SCORE, '| top doc:', hits[0][0].doc_id)
print([c.marker for c in airlock('Sunday 01:00-03:00 SGT [1]. See also [9].', hits)])
print([c.chunk_id for c in airlock('Sunday 01:00-03:00 SGT [1].', hits)])
"
ABSTAIN_SCORE = 0.12 | top doc: 09-maintenance-windows
[1]
['09-maintenance-windows:000']
```

The pass condition: the airlock keeps the grounded `[1]` and silently drops the invented `[9]` — fabricated markers can never become citations. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Step 3 — The ask command: AskMyDocs answers
### The Target
The `ask` command in `src/askmydocs/cli.py`, joining `ingest` (Part 6) so the whole system runs from two commands.
### The Concept
**What it is.** The CLI is the operator's hands: `ingest` builds the index once; `ask "..."` runs the pipeline and prints the annotated response — answer, citations with chunk IDs and scores, the abstained flag, and per-stage timings.

**Why it matters.** The printed response is the whole story of this part in one place: an answer you can check against its citations, an honest abstention when the corpus is silent, and timings that turn "it feels slow" into a stage-by-stage diagnosis. Every field a client or auditor needs is already here.

**When to use it (and when not).** Use `ask` for exploring and verifying behavior (Part 10's golden set goes through the same pipeline, not the CLI). MockLLM's exact wording is a deterministic template — what must hold on every run is the structure: a citation naming a real chunk, or an honest abstention.

**How it works, step by step.** `cmd_ask` calls `answer_question`, prints the answer, one line per surviving citation, the `abstained` flag, and `timings`. An out-of-corpus question — ask it and see — returns the abstention sentence with no citations and zero generate time, because the pipeline abstained before generation.
### The Implementation
#### src/askmydocs/cli.py
```python
"""AskMyDocs command line interface: ingest (Part 6) and ask (Part 7)."""
import argparse
from pathlib import Path

from askmydocs.chunker import chunk_documents
from askmydocs.hashed import get_embedder
from askmydocs.loader import load_corpus
from askmydocs.pipeline import answer_question
from askmydocs.vector_store import DEFAULT_INDEX_PATH, VectorStore


def cmd_ingest(corpus: Path) -> int:
    docs = load_corpus(corpus)
    chunks = chunk_documents(docs)
    embedder = get_embedder()
    store = VectorStore(dim=embedder.dim, embedder_name=embedder.name)
    store.add(chunks, [embedder.embed(c.text) for c in chunks])
    store.save(DEFAULT_INDEX_PATH)
    print(f"documents: {len(docs)}  chunks: {len(chunks)}  "
          f"index: {DEFAULT_INDEX_PATH} (dim={embedder.dim}, embedder={embedder.name})")
    return 0


def cmd_ask(question: str) -> int:
    response = answer_question(question)
    print(f"question:  {response.question}")
    print(f"answer:    {response.answer}")
    for c in response.citations:
        print(f"citation:  [{c.marker}] {c.chunk_id} - {c.heading} (score={c.score:.3f})")
    print(f"abstained: {response.abstained}")
    t = response.timings
    print(f"timings:   retrieve={t['retrieve_ms']:.1f}ms  generate={t['generate_ms']:.1f}ms  "
          f"total={t['total_ms']:.1f}ms")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="askmydocs", description="AskMyDocs CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    p_ingest = sub.add_parser("ingest", help="build the vector index from a corpus")
    p_ingest.add_argument("corpus", type=Path, help="corpus directory")
    p_ask = sub.add_parser("ask", help="ask the indexed corpus a question")
    p_ask.add_argument("question", type=str, help="the user's question")
    args = parser.parse_args(argv)
    if args.command == "ingest":
        return cmd_ingest(args.corpus)
    if args.command == "ask":
        return cmd_ask(args.question)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
```
### The Verification
```text
$ PYTHONPATH=src python -m askmydocs.cli ingest corpus/nimbuscloud
$ PYTHONPATH=src python -m askmydocs.cli ask "When is the NimbusCloud maintenance window?"
documents: 15  chunks: 32  index: data/index/store.sqlite3 (dim=256, embedder=hashed-256-v1)
question:  When is the NimbusCloud maintenance window?
answer:    The NimbusCloud maintenance window is Sunday 01:00-03:00 SGT. [1]
citation:  [1] 09-maintenance-windows:000 - Maintenance Windows > Maintenance windows (score=0.412)
abstained: False
timings:   retrieve=1.9ms  generate=0.8ms  total=2.7ms
$ PYTHONPATH=src python -m askmydocs.cli ask "What is NimbusCloud's armchair support policy?"
question:  What is NimbusCloud's armchair support policy?
answer:    I could not find this in the indexed documents.
abstained: True
timings:   retrieve=1.6ms  generate=0.0ms  total=1.6ms
```

The pass condition: the grounded question cites a real `09-maintenance-windows` chunk with `abstained: False`; the out-of-corpus question returns the abstention sentence with `abstained: True` and zero generate time. MockLLM's exact wording may differ; the citation, the flag, and the timings must not. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Step 4 — The part selfcheck
### The Target
`tests/selfcheck_m07.py` — asserts retrieval ranking, airlock grounding, honest abstention, and the timing contract.
### The Concept
**What it is.** The per-part selfcheck: five asserts that pin the behaviors Part 10's golden set will measure — grounded answers cite real chunks, fabricated markers vanish, weak evidence abstains before generation, and every response carries its three timings.

**Why it matters.** These are the promises of the open-book exam in executable form. Pinning them now means any later change to chunking, embedding, or prompting that breaks grounding or honesty fails loudly here before it can quietly regress users.

**When to use it (and when not).** Run it after any edit to the pipeline — and always after re-ingesting with a changed embedder. It does not measure quality (that is the gate's job in Part 10); it asserts the contract.

**How it works, step by step.** Ask the maintenance-window question and assert a grounded, non-abstained response with `09-maintenance-windows` as the citation's doc; run the airlock directly on a fabricated `[9]` and a real `[1]`; ask the armchair-support question and assert abstention with zero generate time; check the timings dict shape and that total >= retrieve + generate.
### The Implementation
#### tests/selfcheck_m07.py
```python
"""Part 7 selfcheck. Run: PYTHONPATH=src python tests/selfcheck_m07.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from askmydocs.pipeline import ABSTAIN_ANSWER, answer_question, airlock  # noqa: E402
from askmydocs.retriever import retrieve  # noqa: E402

good = answer_question("When is the NimbusCloud maintenance window?")
assert good.abstained is False and good.citations
assert good.citations[0].doc_id == "09-maintenance-windows"
assert good.citations[0].chunk_id == "09-maintenance-windows:000"
assert set(good.timings) == {"retrieve_ms", "generate_ms", "total_ms"}
assert good.timings["total_ms"] >= good.timings["retrieve_ms"] + good.timings["generate_ms"] - 0.5

hits = retrieve("When is the NimbusCloud maintenance window?")
assert airlock("Groundless claim [9].", hits) == []      # hallucinated marker dropped
assert [c.marker for c in airlock("Real claim [1].", hits)] == [1]

bad = answer_question("What is NimbusCloud's armchair support policy?")
assert bad.abstained is True and bad.citations == []
assert bad.answer == ABSTAIN_ANSWER and bad.timings["generate_ms"] == 0.0
print("selfcheck m07: retrieval, airlock, honest abstention, timings all hold")
```
### The Verification
```text
$ PYTHONPATH=src python tests/selfcheck_m07.py
selfcheck m07: retrieval, airlock, honest abstention, timings all hold
```

The pass condition: the selfcheck prints its one-line summary and exits 0; any broken grounding, false answer, or missing timing raises `AssertionError` and exits non-zero. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Pitfall Trap Lab: The Confident Fabrication Trap
**The trap:** the answer sounds right, cites nothing — the failure that gives RAG its bad reputation. The scenario: a teammate "simplifies" the pipeline by removing the airlock and the evidence check, shipping the model's raw text:
```python
# The trusting pipeline - DO NOT SHIP: it forwards whatever the model wrote
def answer_without_airlock(question: str, llm) -> Response:
    hits = retrieve(question)
    answer = llm.complete(build_system_prompt(),
                          build_user_message(question, _passages(hits)))
    return Response(question, answer, [], False, {})   # no grounding, no abstention
```

The broken output: asked about the NimbusCloud maintenance window with weak retrieval evidence, the model answers confidently — "The NimbusCloud maintenance window is 02:00-04:00 SGT" — while the corpus says Sunday 01:00-03:00 SGT. No citation is checked, `abstained` is hard-wired to `False`, and nothing in the response exposes the guess. Fluent, wrong, and uncheckable: nobody notices for a week. (Sample data — illustrative modeling parameters, not measurements of a real system.)

The corrective derivation: two defenses, both already built, both mandatory. First, gate generation on evidence — `ABSTAIN_SCORE = 0.12` makes the pipeline abstain before calling the model when the top score is too low, because asking a language model to answer without evidence is asking it to invent. Second, the airlock — `citations = airlock(answer, hits)` keeps only markers mapping to chunks retrieved for *this* request, and if none survive, the answer fails closed to `ABSTAIN_ANSWER`. Honest abstention is a feature: "I could not find this" is the one answer that can never be wrong. Re-run the Step 2 verification to see the airlock drop a fabricated `[9]` while keeping a real `[1]`, and the Step 3 verification to see the armchair question abstain with zero generate time.

Self-check question: which three fields of the response object would let you compute keyword coverage and correct abstention offline?

<details><summary>Reveal answer</summary>The cited chunk IDs, the answer text, and the abstained flag — scored against the golden set's expected keywords and expected behavior (with the retrieved chunk IDs for hit@k and MRR). That is why the response carries them: Part 10 measures exactly these fields.</details>
## Self-check
1. What does the airlock check, and what happens to a citation that fails?

<details><summary>Reveal answer</summary>Every [n] marker in the answer must map to a chunk actually retrieved for this request. A failing marker is dropped — it produces no citation — so a hallucinated reference can never reach the client dressed up as evidence.</details>

2. When does AskMyDocs abstain, and why is abstaining before generation both cheaper and safer?

<details><summary>Reveal answer</summary>When retrieval returns nothing or the top score is below ABSTAIN_SCORE (0.12), or when no citation survives grounding. Skipping the model call saves latency and cost, and a pipeline that never asks an evidence-free model to answer can never ship an invention — abstention is fail-closed.</details>

3. Why does every request report per-stage timings instead of one total?

<details><summary>Reveal answer</summary>Because a total hides its story. retrieve=2ms and generate=9ms says the model is the cost; retrieve=900ms says the index is. Comparing each stage to its own budget turns "the bot is slow" into a one-line diagnosis.</details>
## Coming next
Prose answers are exactly right for humans, but code needs fields and actions. Part 8 adds structured outputs — schema-declared, validated, retried with bounds — and tool calling, where the model proposes and your code disposes under least privilege.

## Portal companion

The Playground shows the full request path for any question: funnel findings, top-k chunks with cosine scores, the exact prompt contract, the airlock's citations and per-stage timings. Type the maintenance-window question and the armchair question there, compare with your CLI output, and use the differences to debug your pipeline. In the 3D lab (/game), query packets fly through the placed pipeline and return the engine's real answers.
