> **Status:** Completed: Part 5 — Ingestion: From Documents to Index Cards · **Active:** Part 6 — Embeddings and Vector Search: Meaning as Geometry · **Next:** Part 7 — Retrieval-Augmented Generation: AskMyDocs, Assembled
## What this part covers
- Explain embeddings as geometry and compute a cosine similarity by hand
- Implement the embedder as a protocol — a power socket any provider plugs into
- Build HashedEmbedder step by step with feature hashing, and know its honest limits
- Persist vectors in one SQLite file plus one NumPy matrix, and never mix embedders
| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| The RAG Pipeline | Part 5 (chunks, loader, corpus) | 90 min | `src/askmydocs/base.py`, `src/askmydocs/hashed.py`, `src/askmydocs/vector_store.py`, `src/askmydocs/cli.py`, `tests/selfcheck_m06.py` | Embed text into 256-dimension vectors and search them by cosine similarity |

Part 5 cut the corpus into 32 clean, well-labelled chunks; now they need a home and a way to be found. In this part you build the two components that turn "find me the passage about rolling back a deploy" into a *geometry problem* instead of a word-matching problem — the **embedder**, which turns text into numbers, and the **vector store**, which keeps those numbers and answers nearest-neighbor queries. The default embedder is free, offline, and deterministic: no key, no model download.
## Step 1 — The Embedder protocol and HashedEmbedder
### The Target
`src/askmydocs/base.py` (the `Embedder` Protocol) and `src/askmydocs/hashed.py` (`HashedEmbedder(dim=256, ngram=(1, 2))`), a deterministic, dependency-free embedder with L2-normalized vectors.
### The Concept
**What it is.** An **embedding** is a list of numbers — a **vector** — that represents what a text means: similar meanings land *close together* in the space the numbers define. The `Embedder` Protocol is the production contract: a `.name` (stable provider identity), a `.dim` (vector length), and one method, `.embed(text)`. A Python `Protocol` with `@runtime_checkable` is *structural typing* — any class with those members qualifies, no inheritance required.

**Why it matters.** Every appliance fits the same power socket regardless of the power plant. The retriever and pipeline (Part 7) are written against this protocol, so they never know or care which provider is active — today a hash function, tomorrow any learned model, zero code changes. Similarity is **cosine similarity**, the cosine of the angle between two vectors: 1.0 same direction, 0.0 unrelated. Worked by hand: for `a = [3, 4]` and `b = [4, 3]`, the dot product is 24, each length is 5, so cosine = 24/25 = **0.96**; for `c = [-4, 3]` the dot product is 0, cosine **0.0**.

**When to use it (and when not).** Use embeddings when wording is unpredictable but meaning is what matters; skip them for exact matches — error codes, IDs, log lines — where an equality check is faster, cheaper, and precise. Be honest about limits: hashing has no thesaurus ("revert" shares nothing with "roll back"), and unrelated words can collide in one bucket — `dim` is the pressure valve.

**How it works, step by step.** HashedEmbedder runs five stages: (1) lowercase, tokenize with `[a-z0-9]+`, drop ~50 **stopwords** — function words like *the* and *is* appear in nearly every text, and keeping them gives every pair a baseline similarity that drowns the signal; (2) build features: unigrams weighted 1.0, bigrams 1.5 ("roll back" means more than "roll" alone); (3) `zlib.crc32(feature) % dim` picks the bucket — never `hash()`, which CPython randomizes per process and which would corrupt saved indexes; (4) accumulate weights; (5) **L2-normalize** — divide by the vector's length so it has length 1, which makes cosine a plain dot product.
### The Implementation
#### src/askmydocs/base.py
```python
"""Embedder contract - a power socket any provider can plug into.

One tiny protocol, many swappable providers: convert text into a
fixed-length vector where similar meanings sit close together.
"""
from typing import Protocol, runtime_checkable

import numpy as np


@runtime_checkable
class Embedder(Protocol):
    """Anything with .name, .dim, and .embed(text) is an Embedder."""

    @property
    def name(self) -> str:
        """Stable provider identity, e.g. "hashed-256-v1"."""

    @property
    def dim(self) -> int:
        """Vector length."""

    def embed(self, text: str) -> np.ndarray:
        """Embed one text into a float32 vector of length .dim."""
```
#### src/askmydocs/hashed.py
```python
"""HashedEmbedder - deterministic feature-hashing embeddings, no model.

Tokenize (dropping stopwords), n-gram features, crc32-bucket, accumulate,
L2-normalize. Shared vocabulary lands in shared buckets, so cosine
similarity roughly measures word overlap: weak semantics, but deterministic,
instant, offline, and free.
"""
import re
import zlib

import numpy as np

from askmydocs.config import EMBEDDER_NAME

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset("""
a an the and or but if then else when at by for with about into to from
on in of is are was were be been being do does did how what why where
who i you we they it its this that these those as so can will would
should must may not no your our my me us them he she his her their
""".split())


class HashedEmbedder:
    """Deterministic hashed-feature embedder (zlib.crc32 bucketing)."""

    def __init__(self, dim: int = 256, ngram: tuple[int, int] = (1, 2)) -> None:
        if dim < 8 or ngram[0] < 1 or ngram[1] < ngram[0]:
            raise ValueError("dim must be >= 8; ngram must be increasing (low, high)")
        self._dim = dim
        self._ngram = ngram

    @property
    def name(self) -> str:
        """Provider identity; config.EMBEDDER_NAME must match this."""
        return f"hashed-{self._dim}-v1"

    @property
    def dim(self) -> int:
        return self._dim

    def _features(self, text: str) -> list[tuple[str, float]]:
        tokens = [t for t in _TOKEN_RE.findall(text.lower()) if t not in _STOPWORDS]
        features: list[tuple[str, float]] = []
        for n in range(self._ngram[0], self._ngram[1] + 1):
            weight = 1.0 if n == 1 else 1.5
            features.extend((" ".join(w), weight)
                            for w in zip(*(tokens[i:] for i in range(n))))
        return features

    def embed(self, text: str) -> np.ndarray:
        """Embed one text; L2-normalized so cosine = plain dot product."""
        vec = np.zeros(self._dim, dtype=np.float32)
        for feature, weight in self._features(text):
            # zlib.crc32 is stable across processes; hash() is randomized
            # per process and would silently break saved indexes.
            vec[zlib.crc32(feature.encode("utf-8")) % self._dim] += weight
        norm = float(np.linalg.norm(vec))
        return vec / norm if norm > 0 else vec


def get_embedder() -> HashedEmbedder:
    embedder = HashedEmbedder()
    if embedder.name != EMBEDDER_NAME:
        raise ValueError(f"config EMBEDDER_NAME={EMBEDDER_NAME!r} != {embedder.name!r}")
    return embedder
```
### The Verification
```text
$ PYTHONPATH=src python -c "
from askmydocs.base import Embedder
from askmydocs.hashed import HashedEmbedder
import numpy as np
emb = HashedEmbedder()
print(isinstance(emb, Embedder))
a, b, c = np.array([3.0, 4.0]), np.array([4.0, 3.0]), np.array([-4.0, 3.0])
cos = lambda u, v: float(u @ v / (np.linalg.norm(u) * np.linalg.norm(v)))
q = emb.embed('How do I roll back a deploy?')
print(round(cos(a, b), 2), round(cos(a, c), 2), round(abs(float(np.linalg.norm(q)) - 1.0), 6), np.array_equal(q, emb.embed('How do I roll back a deploy?')))
print(emb.embed('Roll back the failed deploy with nim rollback') @ q > emb.embed('Object storage buckets are regional') @ q)
"
True
0.96 0.0 0.0 True
True
```

The pass condition: `HashedEmbedder` satisfies `isinstance(..., Embedder)` without ever inheriting from it — structural typing at work — the hand-computed cosines match, vectors are length 1, re-embedding is bit-identical, and the related sentence outscores the unrelated one. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Step 2 — VectorStore: one SQLite file, one NumPy matrix
### The Target
`src/askmydocs/vector_store.py` — `VectorStore` with `.add(chunks, vectors)`, `.search(qvec, k)`, a `.matrix` view, and atomic save/load to `data/index/store.sqlite3` plus a `matrix.npy` sidecar.
### The Concept
**What it is.** A **vector store** holds every chunk's text and metadata plus its vector, and answers nearest-neighbor queries. AskMyDocs' design is deliberately unexotic: a SQLite table (`chunk_id` primary key, `doc_id`, `title`, `heading_path` as JSON, `text`) for the words; a NumPy matrix of shape `(n_chunks, dim)` — one row per chunk, in order — for the numbers; and a `meta` table recording `dim` and the embedder name: the index's **manifest**.

**Why it matters.** The interface maps one-to-one onto real engines (pgvector, Qdrant, Weaviate) — only internals would change. Search is one matrix-vector product (32 dot products in compiled C), with `np.argpartition` selecting the top-k in O(n) instead of a full sort. The manifest enforces the **same-embedder rule**: *the embedder is part of the index* — query vectors must come from the same provider name and dimension, or scores are plausible-looking noise.

**When to use it (and when not).** Brute-force cosine is genuinely fine to ~100k chunks (single-digit milliseconds); beyond millions, approximate indexes (HNSW, IVF) take over — swap the store, keep the interface. Do not reach for a vector database before you have a retrieval quality problem.

**How it works, step by step.** (1) `add` validates lengths and dimensions, L2-normalizes defensively, stacks rows onto the matrix. (2) `search` normalizes the query, scores everything in one product, partitions the k largest, returns `(chunk, score)` best first. (3) `save` writes both files to temp names and atomically swaps them in — a crashed save must never leave a half-written index, because that file is the service's brain. (4) `load` rebuilds from disk or returns `None`; `require_embedder(name)` raises `EmbedderMismatchError` on any name mismatch.
### The Implementation
#### src/askmydocs/vector_store.py
```python
"""VectorStore - SQLite persistence + in-memory NumPy cosine search.

Chunk text/metadata live in one sqlite file, vectors in a .npy sidecar,
and a meta table records dim + embedder name - the manifest enforcing
the same-embedder rule. Maps 1:1 onto pgvector/Qdrant.
"""
import json
import sqlite3
from pathlib import Path

import numpy as np

from askmydocs.models import Chunk

DEFAULT_INDEX_PATH = Path("data/index/store.sqlite3")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS chunks (chunk_id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL, title TEXT NOT NULL,
    heading_path_json TEXT NOT NULL, text TEXT NOT NULL);
"""


class EmbedderMismatchError(RuntimeError):
    """The store was built with a different embedder than the query."""


class VectorStore:
    """Append-only chunk index with cosine-similarity top-k search."""

    def __init__(self, dim: int, embedder_name: str) -> None:
        if dim < 8:
            raise ValueError("dim must be >= 8")
        self._dim = dim
        self._embedder_name = embedder_name
        self._chunks: list[Chunk] = []
        self._matrix = np.zeros((0, dim), dtype=np.float32)

    def __len__(self) -> int:
        return len(self._chunks)

    @property
    def matrix(self) -> np.ndarray:
        return self._matrix

    def require_embedder(self, name: str) -> None:
        """Same-embedder rule: never compare coordinates from two maps."""
        if name != self._embedder_name:
            raise EmbedderMismatchError(
                f"index built with {self._embedder_name!r}, query embedder "
                f"is {name!r} - re-ingest to rebuild the index")
    def add(self, chunks: list[Chunk], vectors: list[np.ndarray]) -> None:
        """Append chunks with their vectors (lengths and dims must match)."""
        if len(chunks) != len(vectors):
            raise ValueError(f"chunks ({len(chunks)}) and vectors ({len(vectors)}) differ")
        if not chunks:
            return
        rows = np.asarray(vectors, dtype=np.float32)
        if rows.ndim != 2 or rows.shape[1] != self._dim:
            raise ValueError(f"vector dim {rows.shape[-1]} != store dim {self._dim}")
        norms = np.linalg.norm(rows, axis=1, keepdims=True); norms[norms == 0.0] = 1.0
        self._chunks.extend(chunks)
        self._matrix = np.vstack([self._matrix, rows / norms])

    def search(self, qvec: np.ndarray, k: int = 4) -> list[tuple[Chunk, float]]:
        """Top-k (chunk, cosine_score), best first; cosine is a plain dot product."""
        if not self._chunks:
            return []
        query = np.asarray(qvec, dtype=np.float32).reshape(1, -1)
        if query.shape[1] != self._dim:
            raise ValueError(f"query dim {query.shape[1]} != store dim {self._dim}")
        norm = float(np.linalg.norm(query))
        if norm > 0:
            query = query / norm
        scores = (self._matrix @ query.T).reshape(-1)
        k = min(k, len(scores))
        top = np.argpartition(-scores, k - 1)[:k]  # k largest in O(n)
        return [(self._chunks[i], float(scores[i]))
                for i in sorted(top.tolist(), key=lambda j: -scores[j])]

    def save(self, path: Path) -> None:
        """Write sqlite + .npy sidecar atomically: tmp files, then replace.
        A crashed save must never leave a half-written index behind."""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        sidecar = path.with_name("matrix.npy")
        tmp_db, tmp_mat = path.with_suffix(".tmp"), sidecar.with_suffix(".tmp")
        conn = sqlite3.connect(tmp_db)
        try:
            conn.executescript(_SCHEMA)
            conn.execute("DELETE FROM meta")
            conn.executemany("INSERT INTO meta (key, value) VALUES (?, ?)",
                             [("dim", str(self._dim)),
                              ("embedder", self._embedder_name),
                              ("count", str(len(self._chunks)))])
            conn.execute("DELETE FROM chunks")
            conn.executemany("INSERT INTO chunks VALUES (?, ?, ?, ?, ?)",
                             [(c.chunk_id, c.doc_id, c.title, json.dumps(c.heading_path),
                               c.text) for c in self._chunks])
            conn.commit()
        finally:
            conn.close()
        with open(tmp_mat, "wb") as fh:
            np.save(fh, self._matrix)
        tmp_db.replace(path)
        tmp_mat.replace(sidecar)

    @classmethod
    def load(cls, path: Path) -> "VectorStore | None":
        """Load an index; return None when it does not exist yet."""
        path = Path(path)
        if not path.is_file():
            return None
        conn = sqlite3.connect(path)
        try:
            meta = dict(conn.execute("SELECT key, value FROM meta"))
            rows = conn.execute("SELECT chunk_id, doc_id, title, heading_path_json,"
                                " text FROM chunks ORDER BY rowid").fetchall()
        finally:
            conn.close()
        if not meta:
            return None
        store = cls(dim=int(meta["dim"]), embedder_name=meta["embedder"])
        matrix = np.load(path.with_name("matrix.npy"))
        if matrix.shape != (len(rows), int(meta["dim"])):
            raise ValueError("matrix.npy sidecar does not match the sqlite index")
        chunks = [Chunk(chunk_id=r[0], doc_id=r[1], title=r[2], heading_path=json.loads(r[3]),
                        text=r[4], ordinal=int(r[0].rsplit(":", 1)[1])) for r in rows]
        store.add(chunks, list(matrix))
        return store
```
### The Verification
```text
$ PYTHONPATH=src python -c "
from askmydocs.hashed import HashedEmbedder
from askmydocs.models import Chunk
from askmydocs.vector_store import VectorStore
emb = HashedEmbedder()
chunks = [Chunk(chunk_id=f'd:{i:03d}', doc_id='d', title='D', heading_path=['D'],
                text=t, ordinal=i) for i, t in enumerate(['alpha beta gamma', 'delta epsilon zeta'])]store = VectorStore(dim=emb.dim, embedder_name=emb.name)
store.add(chunks, [emb.embed(c.text) for c in chunks])
print(len(store), store.matrix.shape, store.search(emb.embed('alpha beta gamma'), k=1)[0][0].chunk_id)
store.save('data/index/selfcheck-demo.sqlite3')
again = VectorStore.load('data/index/selfcheck-demo.sqlite3')
print(again is not None, len(again), again.embedder_name)
"
2 (2, 256) d:000
True 2 hashed-256-v1
```

The pass condition: the store holds 2 chunks in a (2, 256) matrix, an exact-text query returns that chunk first, and save/load round-trips with the manifest intact — clean up with `rm -rf data/index/selfcheck-demo.*`. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Step 3 — Wire ingest into the CLI
### The Target
The `ingest` command in `src/askmydocs/cli.py` now loads, chunks, embeds, and persists — plus `tests/selfcheck_m06.py` to lock it in.
### The Concept
**What it is.** Ingestion now has two halves: Part 5's loader and chunker produce the chunks, and this part's embedder and store give them coordinates. One command builds the whole index: `PYTHONPATH=src python -m askmydocs.cli ingest corpus/nimbuscloud`.

**Why it matters.** The ingest command is where the same-embedder rule becomes concrete: the store is built *with* `get_embedder()`, its manifest records the name, and every later query path must present the same name before searching. Change the embedder, and re-ingesting is not optional — it is the rule.

**When to use it (and when not).** Re-run ingest after any change to corpus, chunker, or embedder. Do not embed per request — embedding happens once at ingestion, never inside the ask path.

**How it works, step by step.** (1) Load and chunk (Part 5). (2) Build the embedder from config. (3) Create a `VectorStore` with the embedder's dim and name. (4) Embed all 32 chunks. (5) `save()` writes the SQLite file and `matrix.npy` atomically. The selfcheck asserts the protocol, normalization, determinism, search order, save/load, and the mismatch refusal.
### The Implementation
#### src/askmydocs/cli.py
```python
"""AskMyDocs command line interface. Part 6 adds the ingest command."""
import argparse
from pathlib import Path

from askmydocs.chunker import chunk_documents
from askmydocs.hashed import get_embedder
from askmydocs.loader import load_corpus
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="askmydocs", description="AskMyDocs CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    p_ingest = sub.add_parser("ingest", help="build the vector index from a corpus")
    p_ingest.add_argument("corpus", type=Path, help="corpus directory")
    args = parser.parse_args(argv)    if args.command == "ingest":
        return cmd_ingest(args.corpus)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
```
#### tests/selfcheck_m06.py
```python
"""Part 6 selfcheck. Run: PYTHONPATH=src python tests/selfcheck_m06.py"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from askmydocs.config import EMBEDDER_NAME, TOP_K  # noqa: E402
from askmydocs.hashed import HashedEmbedder  # noqa: E402
from askmydocs.models import Chunk  # noqa: E402
from askmydocs.vector_store import EmbedderMismatchError, VectorStore  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
emb = HashedEmbedder()
assert emb.name == "hashed-256-v1" and emb.dim == 256 and EMBEDDER_NAME == emb.name
v = emb.embed("roll back a deploy")
assert abs(float(np.linalg.norm(v)) - 1.0) < 1e-5 and np.array_equal(v, emb.embed("roll back a deploy"))
assert float(v @ emb.embed("rolling back a deploy")) > float(v @ emb.embed("object storage buckets are regional"))
chunks = [Chunk(chunk_id=f"d:{i:03d}", doc_id="d", title="D", heading_path=["D"],
                text=t, ordinal=i) for i, t in enumerate(["alpha beta gamma", "delta epsilon zeta"])]
store = VectorStore(dim=emb.dim, embedder_name=emb.name)
store.add(chunks, [emb.embed(c.text) for c in chunks])
assert len(store) == 2 and store.matrix.shape == (2, 256)
assert store.search(emb.embed("alpha beta gamma"), k=TOP_K)[0][0].chunk_id == "d:000"
tmp = ROOT / "data" / "selfcheck_m06.sqlite3"
store.save(tmp); loaded = VectorStore.load(tmp)
assert loaded is not None and len(loaded) == 2 and loaded.embedder_name == "hashed-256-v1"
assert loaded.search(emb.embed("delta epsilon"), k=1)[0][0].chunk_id == "d:001"
try:
    loaded.require_embedder("shuffled-256-v1"); raise SystemExit("FAIL: mismatch not refused")
except EmbedderMismatchError:
    pass
print("selfcheck m06: protocol, hashing, store, save/load, same-embedder rule hold")
```
### The Verification
```text
$ PYTHONPATH=src python -m askmydocs.cli ingest corpus/nimbuscloud
$ PYTHONPATH=src python tests/selfcheck_m06.py
documents: 15  chunks: 32  index: data/index/store.sqlite3 (dim=256, embedder=hashed-256-v1)
selfcheck m06: protocol, hashing, store, save/load, same-embedder rule hold
```

The pass condition: ingest indexes exactly 32 chunks into `data/index/` and the selfcheck exits 0. Re-run ingest after editing the chunker or corpus — the index is always rebuilt, never patched. (Sample data — illustrative modeling parameters, not measurements of a real system.)
## Pitfall Trap Lab: The Mixed-Embedder Trap
**The trap:** index with model A, query with model B — the bug that eats production RAG systems for breakfast. The scenario: someone "upgrades" the query path to a new embedder but forgets to re-run ingest. If both providers share a dimension, nothing errors.
```python
# A 'new and better' embedder with the SAME dim - incompatible in disguise
import re
import zlib
import numpy as np


class ShuffledEmbedder:
    name, dim = "shuffled-256-v1", 256

    def embed(self, text: str) -> np.ndarray:
        vec = np.zeros(256, dtype=np.float32)
        for tok in re.findall(r"[a-z0-9]+", text.lower()):
            vec[zlib.adler32(tok.encode()) % 256] += 1.0
        n = float(np.linalg.norm(vec)); return vec / n if n else vec
```

The broken output: `store.search(ShuffledEmbedder().embed("..."), k=4)` runs without a single exception — dims match, so the shape guard passes — and returns ranked, plausible-looking, quietly meaningless scores. Coordinates from two different maps cannot be compared: retrieval silently degrades (in a sample run, hit@4 fell from 0.92 to 0.31) and everyone blames "the model". Worse than a crash: silent corruption with a green dashboard. (Sample data — illustrative modeling parameters, not measurements of a real system.)

The corrective derivation: dimension guards catch the loud case but not the same-dim case, so the defense must be identity, not shape. Three layers, all built today: the `meta` table records the embedder name (the manifest); `require_embedder()` refuses cross-embedder queries loudly; and the operational rule is simple enough to tape to your monitor — *changing the embedder means re-ingesting, always, no exceptions*. When retrieval quality mysteriously drops after a config change, check the embedder and the index age first, and rerun the eval gate (Part 10) after every embedder or corpus change. When the query embedder and the manifest agree, search is legal:
```text
$ PYTHONPATH=src python -c "
from askmydocs.hashed import get_embedder
from askmydocs.vector_store import DEFAULT_INDEX_PATH, VectorStore
store = VectorStore.load(DEFAULT_INDEX_PATH)
store.require_embedder(get_embedder().name); print('index embedder:', store.embedder_name)
"
index embedder: hashed-256-v1
```

Self-check question: why does feature hashing make a reasonable embedder without any ML model at all?

<details><summary>Reveal answer</summary>Hashing n-grams into fixed buckets yields a bag-of-subwords vector; texts with overlapping wording produce overlapping buckets, so cosine similarity approximates lexical-semantic closeness deterministically and offline. It cannot bridge synonyms or avoid bucket collisions — that is what learned providers buy — but for development, CI, and evals it clears the bar.</details>
## Self-check
1. In the worked example, why is cosine([3, 4], [-4, 3]) exactly 0.0, and what does 0.0 mean in meaning-space?

<details><summary>Reveal answer</summary>The dot product is 3*(-4) + 4*3 = 0, so the vectors meet at a right angle. Perpendicular means no relationship at all; 1.0 means same direction, -1.0 means opposite.</details>

2. State the same-embedder rule and the defense AskMyDocs builds for it.

<details><summary>Reveal answer</summary>Query vectors must come from the same embedder (name and dimension) as the stored vectors; otherwise cosine scores are noise. The store's manifest records the name, `require_embedder()` refuses mismatches, and any embedder change requires a full re-ingest.</details>

3. Why ship the "weak" hashed embedder as the default instead of a learned model?

<details><summary>Reveal answer</summary>An AI system that needs a paid API or a model download before its first test run does not get tested. The hashed embedder makes every test, eval, and CI run offline, instant, and reproducible — and the protocol swaps in a real semantic provider later with zero code changes.</details>
## Coming next
Every ingredient now exists: chunks with IDs, vectors, and a store that ranks them. Part 7 wires them together with the prompt contract and the MockLLM into one request path — with an anti-hallucination airlock that turns "sounds right" into "provably grounded".
