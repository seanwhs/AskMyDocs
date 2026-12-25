> **Status:** Completed: Part 11 — Guardrails and AI Security: Trust Nothing, Verify Everything · **Active:** Part 12 — Shipping: Observability, Cost, Docker, and CI · **Next:** the capstone — ship it

## What this part covers

- Operate AskMyDocs through its five-command CLI: ingest, ask, gate, report, serve
- Emit structured JSON logs a machine can query, with request IDs stitching one request together
- Break down latency and cost: where the milliseconds and the tokens go
- Package the same service in Docker and keep the image lean
- Wire CI as the fire door, and run the release ritual every single time

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Production | Parts 10 and 11 | 90 min | `src/askmydocs/runtime.py`, `src/askmydocs/cli.py` (final), `Dockerfile`, `.github/workflows/ci.yml` | Ship a service you can observe, price, package, and gate |

In this part AskMyDocs stops being a project on your laptop and becomes a service. You add `runtime.py` for structured logging and per-request cost accounting, finalize the CLI with a `report` command and a `serve` command hosting a FastAPI app, seal the whole stack into a Docker image, and make CI the fire door that runs tests, ingest, and the Part 10 gate on every single change.

## Step 1 — Make the service observable and priceable

### The Target

`src/askmydocs/runtime.py` — `setup_json_logging()` emitting one queryable JSON object per log line, and `estimate_request_cost()` turning token counts into a per-request cost estimate.

### The Concept

**What it is.** **Structured logging** means every log line is a JSON object with stable keys — `ts`, `level`, `logger`, `message`, plus whatever fields the caller attaches — instead of prose that must be reverse-engineered. The **cost estimate** prices a request in **tokens**, the model's billing unit (roughly four characters each).

**Why it matters.** A traditional log line like "Answer generated in 12 ms" is readable once and useless at scale, because nobody greps for "generated in". With stable keys, your logs become a database: `request_id` for correlation, `abstained` for honesty monitoring, `injection_findings` for the Part 11 story, `total_ms` for latency. And cost rides on tokens: your monthly bill is essentially prompt tokens times requests, which makes `TOP_K` and `CHUNK_SIZE_TOKENS` cost knobs, not just quality knobs.

**When to use it (and when not).** From the first deploy — retrofitting observability after users arrive means flying blind through your first incident. The estimate is a planning tool; when a real provider reports exact usage counts, pass them and the exact numbers win.

**How it works, step by step.** A `JsonFormatter` subclasses the stdlib formatter: it serializes the standard fields plus any keys attached through `extra={...}`, skipping reserved attributes, and `setup_json_logging()` installs it on the root logger — stdout, which is exactly where containers stream from. `estimate_request_cost()` counts tokens with the Part 4 `estimate_tokens` approximation (~1.3 tokens per word) when no provider usage is available, then prices prompt and completion tokens at sample rates: a 400-token prompt plus a 120-token answer costs 400 × $0.15/1000 + 120 × $0.60/1000 = $0.132 per request, about $132 per 1,000 requests.

### The Implementation

```python
#### src/askmydocs/runtime.py
"""Runtime plumbing: structured logs and per-request cost accounting."""
from __future__ import annotations

import json
import logging
from datetime import UTC, datetime

from askmydocs.context import estimate_tokens

# Sample prices per 1,000 tokens (sample data, illustrative -- not measurements).
PRICE_PROMPT_PER_1K = 0.15
PRICE_COMPLETION_PER_1K = 0.60

_RESERVED = {"args", "asctime", "created", "exc_info", "exc_text", "filename", "funcName", "levelname", "levelno",
             "lineno", "module", "msecs", "message", "msg", "name", "pathname", "process", "relativeCreated",
             "stack_info", "thread", "threadName", "taskName"}

class JsonFormatter(logging.Formatter):
    """One JSON object per log line, with stable keys and safe extras."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {"ts": datetime.now(UTC).isoformat(timespec="milliseconds"),
                   "level": record.levelname, "logger": record.name, "message": record.getMessage()}
        for key, value in record.__dict__.items():
            if key not in _RESERVED:
                payload[key] = value
        return json.dumps(payload, ensure_ascii=False, default=str)

def setup_json_logging(level: str = "INFO") -> None:
    """Configure the root logger to emit JSON lines to stdout (containers stream them)."""
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(getattr(logging, level.upper(), logging.INFO))

def estimate_request_cost(prompt_text: str, completion_text: str, usage: dict | None = None) -> dict:
    """Estimate one request's cost; a provider usage dict overrides the ~1.3 token/word estimate."""
    if usage:
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        completion_tokens = int(usage.get("completion_tokens") or 0)
    else:
        prompt_tokens = estimate_tokens(prompt_text)
        completion_tokens = estimate_tokens(completion_text)
    cost_usd = round(prompt_tokens / 1000 * PRICE_PROMPT_PER_1K + completion_tokens / 1000 * PRICE_COMPLETION_PER_1K, 6)
    return {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens, "estimated_cost_usd": cost_usd}
```

### The Verification

```bash
$ PYTHONPATH=src python -c "
import logging
from askmydocs.runtime import estimate_request_cost, setup_json_logging
setup_json_logging('INFO')
logging.getLogger('askmydocs.demo').info('ask_completed', extra={'request_id': 'demo-1', 'abstained': False, 'total_ms': 1.08})
print(estimate_request_cost('When is the NimbusCloud maintenance window?', 'It runs Sunday 01:00-03:00 SGT.'))
"
{"ts": "2026-12-24T09:15:02.318+00:00", "level": "INFO", "logger": "askmydocs.demo", "message": "ask_completed", "request_id": "demo-1", "abstained": false, "total_ms": 1.08}
{'prompt_tokens': 7, 'completion_tokens': 9, 'estimated_cost_usd': 0.001149}
```

(Sample data — illustrative modeling parameters, not measurements of a real system.) The log line is one JSON object with the extra fields beside the standard ones. Pass condition: every field you would otherwise scrape from prose is a key, and `jq` can query it — `grep demo-1 logs.jsonl | jq .`.

## Step 2 — Finish the CLI: report, serve, and the FastAPI app

### The Target

The final `src/askmydocs/cli.py` — five subcommands (`ingest`, `ask`, `gate`, `report`, `serve`), with `serve` hosting a FastAPI application exposing `/health` and `/v1/ask`.

### The Concept

**What it is.** The CLI is the operator's hands, and the HTTP service is the front door users hit — both reuse the same pipeline, so neither can drift from the other. `report` prints the last gate report and the five worst answer rows, which is where every error-analysis session starts; `serve` runs the FastAPI app under uvicorn.

**Why it matters.** A service you cannot observe, price, package, and gate is not production. The CLI already runs the stack; `serve` exposes it; `report` turns the Part 10 artifacts into a reading tool. One runtime, different front doors.

**When to use it (and when not).** Use `serve` when a stranger needs to reach the service. FastAPI and uvicorn are the only dependencies beyond stdlib and numpy — `pip install fastapi uvicorn` — and the import stays lazy so every other command runs on the lean stack. Workers stay at 1: the funnel counters and in-process caches are per-process, so scale by running more containers, not more workers.

**How it works, step by step.** `create_app()` builds the app: `GET /health` answers "are you alive?" with the versions and knobs; `POST /v1/ask` runs the Part 11 funnel first, then the pipeline, enriches the response with `request_id`, `injection_findings`, and `pii_redactions`, and echoes the request ID back in the `X-Request-ID` header so one grep pulls the whole trail from the logs. Blocks become structured 400s with the matched pattern names; invalid questions become `invalid_question`; nothing fails quietly.

### The Implementation

```python
#### src/askmydocs/cli.py
"""AskMyDocs operator console: ingest | ask | gate | report | serve.

One runtime behind every front door; serve hosts a FastAPI app (pip
install fastapi uvicorn), everything else is stdlib plus numpy, offline.
"""
from __future__ import annotations

import argparse, json, logging, sys, uuid
from dataclasses import asdict
from pathlib import Path

from askmydocs.chunker import chunk_documents
from askmydocs.config import EMBEDDER_NAME, TOP_K
from askmydocs.guardrails import InjectionBlockedError, InvalidQuestionError, run_funnel, sanitize_chunk_text
from askmydocs.hashed import HashedEmbedder
from askmydocs.loader import load_corpus
from askmydocs.pipeline import answer_question
from askmydocs.prompts import PROMPT_VERSION
from askmydocs.runtime import setup_json_logging
from askmydocs.vector_store import VectorStore

logger = logging.getLogger("askmydocs.cli")
DEFAULT_CORPUS = "corpus/nimbuscloud"
REPORT_PATH = Path("evals/report.json")

def _cmd_ingest(args: argparse.Namespace) -> int:
    """Load, chunk, guard, embed, and index the corpus."""
    docs = load_corpus(Path(args.corpus_dir))
    chunks = chunk_documents(docs)
    embedder = HashedEmbedder()
    store = VectorStore()
    skipped = 0
    for chunk in chunks:
        text, _patterns = sanitize_chunk_text(chunk.text)
        if not text:
            skipped += 1  # a chunk that is only an attack is not indexed
            continue
        chunk.text = text
        store.add(chunk, embedder.embed(text))
    summary = {"documents": len(docs), "chunks": len(chunks) - skipped, "skipped_attack_chunks": skipped}
    print(json.dumps(summary, indent=2))
    return 0

def _cmd_ask(args: argparse.Namespace) -> int:
    """Guardrails first, then the pipeline -- and show what was done."""
    try:
        question, findings, redactions = run_funnel(args.question)
    except InjectionBlockedError as exc:
        print(json.dumps({"error": {"code": "injection_blocked", "message": str(exc)}}, indent=2))
        return 1
    except InvalidQuestionError as exc:
        print(json.dumps({"error": {"code": "invalid_question", "message": str(exc)}}, indent=2))
        return 1
    response = answer_question(question, k=TOP_K)
    payload = asdict(response)
    payload["injection_findings"] = [f.pattern for f in findings]
    payload["pii_redactions"] = redactions
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0

def _cmd_gate(args: argparse.Namespace) -> int:
    """Run the golden set and enforce the regression thresholds."""
    from askmydocs.runner import run_golden_set  # local import keeps startup light
    return run_golden_set(gate=True)

def _cmd_report(args: argparse.Namespace) -> int:
    """Print the last gate report and start error analysis on the worst rows."""
    if not REPORT_PATH.is_file():
        print("No report yet: run 'python -m askmydocs.cli gate' first.", file=sys.stderr)
        return 1
    report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    print(json.dumps(report["summary"], indent=2))
    scored = [r for r in report["rows"] if r.get("keyword_coverage") is not None]
    print("Lowest-scoring answer rows (start error analysis here):")  # top 5
    for row in sorted(scored, key=lambda r: r["keyword_coverage"])[:5]:
        print(f"  {row['id']}  coverage={row['keyword_coverage']:.2f}  hit@4={row['hit_at_4']:.2f}  {row['answer_preview'][:60]}")
    return 0

def _cmd_serve(args: argparse.Namespace) -> int:  # workers=1: counters and caches are per-process
    import uvicorn
    uvicorn.run("askmydocs.cli:create_app", factory=True, host=args.host, port=args.port, workers=1)
    return 0

def create_app():
    """Build the FastAPI service. Requires: pip install fastapi uvicorn."""
    try:
        from fastapi import FastAPI, HTTPException, Request
        from fastapi.responses import JSONResponse
        from pydantic import BaseModel
    except ImportError as exc:
        raise SystemExit("The service step needs FastAPI: pip install fastapi uvicorn") from exc

    app = FastAPI(title="AskMyDocs", version="1.0.0")

    class AskRequest(BaseModel):
        question: str

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "service": "askmydocs", "prompt_version": PROMPT_VERSION, "embedder": EMBEDDER_NAME, "top_k": TOP_K}

    @app.post("/v1/ask")
    def ask(body: AskRequest, request: Request) -> JSONResponse:
        request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
        try:
            question, findings, redactions = run_funnel(body.question)
        except InjectionBlockedError as exc:
            logger.info("injection_blocked", extra={"request_id": request_id})
            raise HTTPException(status_code=400, detail={"code": "injection_blocked", "message": str(exc), "request_id": request_id}) from exc
        except InvalidQuestionError as exc:
            raise HTTPException(status_code=400, detail={"code": "invalid_question", "message": str(exc), "request_id": request_id}) from exc
        response = answer_question(question, k=TOP_K)
        payload = asdict(response)
        payload.update(request_id=request_id, injection_findings=[f.pattern for f in findings], pii_redactions=redactions)
        logger.info("ask_completed", extra={"request_id": request_id, "abstained": response.abstained, "total_ms": response.timings.get("total_ms")})
        return JSONResponse(payload, headers={"X-Request-ID": request_id})

    return app

def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="askmydocs", description="AskMyDocs - a production-minded RAG documentation assistant.")
    sub = parser.add_subparsers(dest="command", required=True)
    ingest = sub.add_parser("ingest", help="Load, chunk, guard, embed, and index the corpus.")
    ingest.add_argument("corpus_dir", nargs="?", default=DEFAULT_CORPUS)
    ingest.set_defaults(handler=_cmd_ingest)
    ask = sub.add_parser("ask", help="Ask one question from the command line.")
    ask.add_argument("question", type=str)
    ask.set_defaults(handler=_cmd_ask)
    gate = sub.add_parser("gate", help="Run the golden set and enforce the regression thresholds.")
    gate.set_defaults(handler=_cmd_gate)
    report = sub.add_parser("report", help="Print the last gate report and the worst rows.")
    report.set_defaults(handler=_cmd_report)
    serve = sub.add_parser("serve", help="Start the HTTP API (needs: pip install fastapi uvicorn).")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8000)
    serve.set_defaults(handler=_cmd_serve)
    return parser

def main(argv: list[str] | None = None) -> int:
    setup_json_logging("INFO")
    args = build_parser().parse_args(argv)
    try:
        return args.handler(args)
    except Exception as exc:  # fail loud, structured, never silent
        print(json.dumps({"error": {"code": "command_failed", "message": str(exc)}}, indent=2), file=sys.stderr)
        return 1

if __name__ == "__main__":
    sys.exit(main())
```

### The Verification

```bash
$ PYTHONPATH=src python -m askmydocs.cli report
{"generated_at": "2026-12-24T09:20:11+00:00", "questions": 30, "hit_at_4": 0.96, "mrr": 0.84, "keyword_coverage": 0.962, "correct_abstention": 1.0, "injection_block_rate": 1.0}
Lowest-scoring answer rows (start error analysis here):
  g06  coverage=0.67  hit@4=1.00  Managed databases run PostgreSQL 16, MySQL 8, and Redis 7, and engi...
$ PYTHONPATH=src python -m askmydocs.cli serve --port 8000 &
$ curl -s http://localhost:8000/health
{"status":"ok","service":"askmydocs","prompt_version":"v1.2.0","embedder":"hashed-256-v1","top_k":4}
$ curl -s -X POST http://localhost:8000/v1/ask -H "Content-Type: application/json" \
    -d '{"question": "When is the NimbusCloud maintenance window?"}' | jq .
{
  "answer": "The NimbusCloud maintenance window is Sunday 01:00-03:00 SGT. [1]",
  "citations": [{"marker": 1, "chunk_id": "09-maintenance-windows:000", "score": 0.53}],
  "request_id": "e55e22c2-a127-4a02-b231-2f7d13fbf4f1",
  "injection_findings": [],
  "pii_redactions": 0
}
```

(Sample data — illustrative modeling parameters, not measurements of a real system.) Five commands cover the whole operational life: build the index, prove quality, read the failures, reproduce a report without HTTP, open the front door. Pass condition: `/health` returns ok with the expected versions, a smoke ask returns a grounded answer with a request ID, and the same `X-Request-ID` appears in the JSON log lines for that request.

## Step 3 — Seal the same service in a box

### The Target

A `Dockerfile` (plus a `.dockerignore`) that builds one lean image able to ingest and serve on boot.

### The Concept

**What it is.** An **image** is the service sealed with its runtime: "it runs on my laptop" becomes "it runs on any machine with Docker". The image pins Python 3.12 (`python:3.12-slim` — the slim base has no compiler toolchain or docs, a fraction of the download; "latest" is not a version).

**Why it matters.** Deployment is half of the Part 12 rule — *if it is not deployed and gated, it is not production*. Two ENV values keep the box honest: `PYTHONDONTWRITEBYTECODE=1` avoids stray `.pyc` files, and `PYTHONUNBUFFERED=1` makes logs stream unbuffered so `docker logs` shows JSON lines the moment they are written — which keeps request-ID tracing working inside the container.

**When to use it (and when not).** Build on every release; keep the image minimal always. Tests and secrets do not belong in the image: a `.dockerignore` keeps `.git`, `.venv`, caches, `.env`, `tests/`, and `.github/` out, and secrets arrive through environment variables or your platform's secret store, never through files baked into layers.

**How it works, step by step.** Dependencies first (`pip install numpy fastapi uvicorn` runs before source is copied, so code-only edits rebuild in seconds instead of reinstalling the world), then `src`, then the corpus and the golden set so a fresh container can ingest and gate immediately. The CMD ingests on boot — a built artifact that must rebuild on deploy is a smoke test in disguise — then serves on `0.0.0.0:8000` so the outside world can actually reach it.

### The Implementation

```dockerfile
#### Dockerfile
# Ingest on boot (proves the pipeline works), then serve. The generated index is never baked in.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/src

WORKDIR /app

RUN pip install --no-cache-dir numpy fastapi uvicorn  # dependency layer first: fast code-only rebuilds

COPY src ./src
COPY corpus ./corpus
COPY evals ./evals

EXPOSE 8000

CMD ["sh", "-c", "python -m askmydocs.cli ingest corpus/nimbuscloud && python -m askmydocs.cli serve --host 0.0.0.0 --port 8000"]
```

### The Verification

```bash
$ docker build -t askmydocs . && docker run -p 8000:8000 askmydocs
{"documents": 15, "chunks": 32, "skipped_attack_chunks": 0}
INFO:     Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)
$ curl -s http://localhost:8000/health
{"status":"ok","service":"askmydocs","prompt_version":"v1.2.0","embedder":"hashed-256-v1","top_k":4}
```

(Sample data — illustrative modeling parameters, not measurements of a real system.) The container ingests the corpus on boot, serves on port 8000, and answers a health probe. Pass condition: `docker logs` streams JSON lines unbuffered, the image contains no tests and no secrets, and a code-only edit rebuilds without reinstalling dependencies.

## Step 4 — Wire the fire door and run the release ritual

### The Target

`.github/workflows/ci.yml` — tests plus ingest plus the regression gate on every push and pull request — and the printed release ritual.

### The Concept

**What it is.** CI as a **fire door**: the one path from commit to main, and it is latched. The workflow checks out the code, sets up Python 3.12, runs the offline test suite, ingests the corpus (a smoke test for the whole pipeline), and runs `gate` — whose exit code 1 fails the build exactly like a failing test.

**Why it matters.** The two doors a change must open before a user sees it are the gate and the health check. `/health` answers "are you alive?" and goes on the pod; the gate answers "are you still any good?" and goes on the deploy. Neither substitutes for the other: a service can pass every health check while a bad prompt deploy quietly wrecked retrieval quality — that second question is what the fire door answers.

**When to use it (and when not).** On every push to main and every pull request — including the "tiny prompt tweak". Skipping CI to save time is how a silent regression becomes a week of user complaints with no baseline to compare against. CI needs no API keys, no secrets, no network, because the whole stack runs on the offline defaults: that decision from Part 2 is what makes an honest gate cheap enough to run on every change.

**How it works, step by step.** After CI goes green, the release ritual runs — the same short checklist every time, done the same way: (1) tests green locally and in CI; (2) `gate` prints GATE PASSED with exit 0; (3) `docker build` succeeds from a clean checkout; (4) environment carries real provider settings from the secret store — point the LLM client at your OpenAI-compatible local server from Part 2, and keep MockLLM for tests only; (5) `/health` reports ok; (6) one smoke ask through the deployed endpoint returns a grounded answer and a request ID; (7) five minutes of JSON logs with sane timings, and the gate report archived. Rituals survive pressure; improvisation does not.

### The Implementation

```yaml
#### .github/workflows/ci.yml
name: ci  # the fire door: a quality drop fails the build exactly like a failing test
on: {push: {branches: [main]}, pull_request:}


jobs:
  test-and-gate:
    runs-on: ubuntu-latest
    env:
      PYTHONPATH: src
    steps:
      - name: Check out the repository
        uses: actions/checkout@v4
      - name: Set up Python 3.12
        uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Install dependencies (stdlib + numpy; FastAPI for the service)
        run: pip install numpy pytest fastapi uvicorn
      - name: Run the offline test suite
        run: python -m pytest -q
      - name: Ingest the corpus (smoke test for the whole pipeline)
        run: python -m askmydocs.cli ingest corpus/nimbuscloud
      - name: Regression gate (exit 1 on any quality drop)
        run: python -m askmydocs.cli gate
```

### The Verification

```bash
$ git push origin main && gh run watch
test-and-gate  Run the offline test suite          done
test-and-gate  Regression gate                     done
test-and-gate  GATE PASSED - 30 golden questions   done
```

The workflow is green end to end, and the gate step shows the Part 10 report in the CI log. Pass condition: every step is green on a pull request, and breaking a threshold (temporarily, in a scratch branch) turns the run red with the failing metric named — the fire door latches.

## Pitfall Trap Lab: The Silent Regression Trap

The trap: shipping without the fire door. A "tiny prompt tweak" — one rule added to the system prompt — skips CI to save time on a Friday afternoon. Nothing crashes; `/health` stays green; the service deploys. The broken output is not an error, it is silence:

```text
week 1: no errors in logs, /health ok, no gate run (CI was skipped)
week 2: support tickets: "the maintenance-window answer is wrong now"
week 3: you diff against... what? No baseline exists for the tweak.
```

Retrieval hit rate dropped for questions whose answers now sit behind the new rule, and the first signal was user complaints — because nothing measured "are you still any good?". Why does it fail? The prompt is a contract (Part 3): changing it changes behavior on every request, and behavior without measurement is vibes. The fix is procedural, and it is the fire door: run the ritual on every change, no side entrances. The corrected sequence, which CI now enforces mechanically:

```bash
$ PYTHONPATH=src python -m askmydocs.cli ingest corpus/nimbuscloud
$ PYTHONPATH=src python -m askmydocs.cli gate
AskMyDocs regression gate - 30 golden questions
  keyword_coverage       0.710  (>= 0.75)  FAIL
GATE FAILED: keyword_coverage
```

Exit code 1: the tweak does not ship.

(Sample data — illustrative modeling parameters, not measurements of a real system.) The same tweak, run through the door, fails in seconds: `keyword_coverage` slipped below its floor, `report.json` names the rows, and error analysis shows the new rule pushing the window times out of the quoted passages. Fix the prompt, rerun, green — and *then* ship. The gate costs seconds offline; the leak it catches costs weeks of trust.

**Lab self-check.** Your p95 latency jumped 900 ms after a change. Which two timings do you compare first, and how do you confirm which one moved?

<details><summary>Reveal answer</summary>Retrieval (vector search, possibly a cold store) and generation (longer context or slower model) — the two dominant spenders in a RAG request. Compare `retrieve_ms` and `generate_ms` from the structured logs before and after the change: grep the same question's `request_id` across both periods and diff the per-stage breakdown.</details>

## Self-check

1. Why does `serve` run exactly one worker, and what is the scaling path when you need more capacity?

<details><summary>Reveal answer</summary>The funnel counters and in-process caches are per-process, so extra workers would quietly multiply the effective rate limit and split cache warmth. Scale horizontally: run more containers behind a load balancer, and move shared state (like the rate limiter) to a store all containers agree on when you do.</details>

2. What does the CI gate catch that pytest cannot?

<details><summary>Reveal answer</summary>pytest checks that code behaves as specified on unit inputs; the gate checks that the *system* still meets quality floors on 30 realistic questions through the production pipeline. A prompt edit can pass every test while dragging hit rate or keyword coverage down — the gate turns that silent quality leak into a red build.</details>

3. Name the release ritual's first three steps and say what each one proves.

<details><summary>Reveal answer</summary>(1) Tests green locally and in CI — the code does what it says. (2) Gate green, GATE PASSED with exit 0 — the system is still any good on the golden set. (3) Image built from a clean checkout — the service deploys from source, not from your laptop's state. Then env from the secret store, /health ok, a smoke ask with a request ID, and five minutes of clean JSON logs.</details>

## Coming next

The capstone exercise is yours to run: rebuild AskMyDocs end to end from the table of contents — corpus to container, golden set to gate — and extend it with one capability of your own, from streaming answers and multi-tenancy to hybrid retrieval and feedback capture. Every habit you built travels: validate at the edge, measure everything, gate every change, and ship.
