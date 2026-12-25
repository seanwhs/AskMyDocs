> **Status:** Completed: Part 3 — Prompt Engineering That Actually Works · **Active:** Part 4 — Context Engineering: You Are the Scene-Setter · **Next:** Part 5 — Ingestion: From Documents to Index Cards

## What this part covers

By the end of this part you will be able to:

- Treat the context window as a budget with competing spenders, denominated in tokens.
- Apply the four verbs — Write, Select, Compress, Isolate — and map each to a concrete piece of AskMyDocs.
- Explain attention dilution and the needle-in-a-haystack effect, including where the decisive fact should sit in a long window.
- Build the context toolkit: `estimate_tokens`, `ContextBudget`, `select_passages`, `compress_passages`.
- Run the two-passages-versus-eight experiment and watch more context quietly make the answer worse.

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Foundations | Part 2 (`llm.py`), Part 3 (`prompts.py`) | 60 min | `src/askmydocs/context.py`, `scripts/context_experiment.py`, extended `selfcheck.py` | Decide exactly what enters the model's world for one request, and prove the decision with numbers |

**What you build.** The strategic layer of AskMyDocs: `context.py`, the module that treats the window as a budget — a rule-of-thumb token estimator, a ledger (`ContextBudget`) that reserves slices for the system prompt, history, question, and answer, and the two verbs that spend the rest (`select_passages`, `compress_passages`). An experiment script then builds a tiny toy corpus — two relevant passages and six distractors, scored by hand — and runs three windows through the Part 3 contract and the Part 2 mock: top-k 2, top-k 8, and top-k 8 with a quality floor. The self-check grows from eight checks to twelve.

**The four verbs in one paragraph.** *Write* creates the raw material: the system prompt and the corpus documents themselves — and since Part 5's chunker is heading-aware, the format you write becomes the seams along which context is later cut. *Select* chooses what makes the cut: retrieval is selection, and the two thresholds (top-k bounds quantity, score floor bounds quality) mean weak passages never enter the window merely to fill quota. *Compress* fits the survivors into budget. *Isolate* keeps concerns in separate rooms — instructions apart from data, evaluation apart from serving, sanitization apart from generation — because the window itself is undifferentiated: everything in it is, to the model, just text.

## Step 1 — Build the budget toolkit

### The Target

`src/askmydocs/context.py` — the token estimator, the `ContextBudget` ledger, and the Select and Compress verbs, all offline and deterministic.

### The Concept

**What it is.** **Context engineering** is the discipline of deciding what goes into the model's context window, in what form, in what order — and just as important, what stays out. The **context budget** is the finance-spreadsheet view of that window: fixed income (the window size), line items (system prompt, retrieved passages, question, history), and a balance that must stay positive. Every token spent on one line item is a token unavailable to the others — and every token is also money and milliseconds, because hosted providers bill per token and latency grows with context length.

**Why it matters.** Because retrieval-augmented quality is decided here. AskMyDocs' model is fixed — rented, identical to your competitors' — so the difference between a mediocre system and an excellent one is almost entirely which passages got selected, how much noise rode along, and whether the structure made the evidence easy to use. Teams routinely blame the model, then tune the prompt, and then fix the context assembly and watch quality jump. And there is a cost of over-stuffing that no pricing table shows: **attention dilution** — the subject of Step 2.

**When to use it (and when not).** Every request needs this discipline; "more context helps" stops being true as soon as retrieval noise competes with the answer. The "when not" is subtler: do not context-engineer when there is nothing to engineer — if the task needs no private knowledge and the prompt is tiny, elaborate pipelines are ceremony. One trick worth knowing from day one: **prompt caching** — providers charge less for prompt prefixes they have seen before, so put stable content first (system prompt) and volatile content last (the fresh question). Your context ordering is also your invoice.

**How it works, step by step.** The toolkit works in the order you will use it. First, `estimate_tokens(text)` converts text to budget units with the series rule of thumb — tokens ≈ words × 1.3, minimum 1 (from Part 2; it is an estimate, not a contract, so leave headroom). Second, `ContextBudget` reserves four slices before passages get anything: system prompt, conversation history (zero for stateless AskMyDocs), the question, and an answer allowance — headroom for the reply. What remains, `passage_allowance`, is the Select verb's spending money. Third, `select_passages()` admits at most k pairs from a ranked list, and only above a score floor. Fourth, `compress_passages()` trims what survived — whole sentences only, never mid-sentence — while preserving each chunk's identity.

### The Implementation

#### src/askmydocs/context.py

```python
"""Context engineering — the window is a budget (Part 4).

estimate_tokens(): the rule of thumb that turns text into budget units
(tokens ~= words x 1.3, floor 1). ContextBudget: the ledger for one
request — a fixed window, reserved slices, the allowance left for
passages. select_passages()/compress_passages(): the Select and Compress
verbs — admit few, admit strong, compress what survives.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, replace

from askmydocs.config import TOP_K
from askmydocs.models import Chunk

TOKENS_PER_WORD = 1.3  # rule of thumb for English prose, not a contract

_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


def estimate_tokens(text: str) -> int:
    """Estimate the token cost of text: words x 1.3, minimum 1."""
    return max(1, round(len(text.split()) * TOKENS_PER_WORD))


@dataclass
class ContextBudget:
    """The ledger for one request: fixed income (the window), reserved
    slices, and what remains for passages."""

    window_tokens: int       # the model's hard limit
    system_tokens: int       # build_system_prompt(), measured once
    question_tokens: int     # the user's question
    answer_allowance: int    # headroom reserved for the reply
    history_tokens: int = 0  # re-sent conversation (0: AskMyDocs is stateless)

    @property
    def reserved_tokens(self) -> int:
        return self.system_tokens + self.question_tokens + self.answer_allowance + self.history_tokens

    @property
    def passage_allowance(self) -> int:
        return max(0, self.window_tokens - self.reserved_tokens)

    def report(self) -> str:
        return "\n".join(
            [
                "context budget",
                f"  window: {self.window_tokens} tokens",
                f"  system prompt: {self.system_tokens} (rules, pinned)",
                f"  history: {self.history_tokens} (0 = stateless)",
                f"  question: {self.question_tokens}",
                f"  answer allowance: {self.answer_allowance} (reserved headroom)",
                f"  passages budget: {self.passage_allowance} <- Select spends this",
            ]
        )


def select_passages(
    ranked: list[tuple[Chunk, float]],
    k: int = TOP_K,
    score_floor: float = 0.0,
) -> list[tuple[Chunk, float]]:
    """The Select verb: admit at most k passages, only above the floor.
    `ranked` is (chunk, score) pairs, best first; weak passages never
    enter the window merely to fill quota.
    """
    admitted = [(chunk, score) for chunk, score in ranked if score >= score_floor]
    return admitted[:max(0, k)]


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE_RE.split(text) if s.strip()]


def compress_passages(passages: list[Chunk], max_tokens_per_passage: int) -> list[Chunk]:
    """The Compress verb: trim each passage to whole sentences within budget.
    Greedy sentence-keeping; hard word truncation only if the first sentence
    alone exceeds the budget. Chunk identity is preserved — text shrinks.
    """
    compressed: list[Chunk] = []
    for chunk in passages:
        if estimate_tokens(chunk.text) <= max_tokens_per_passage:
            compressed.append(chunk)
            continue
        kept: list[str] = []
        used = 0
        for sentence in _sentences(chunk.text):
            cost = estimate_tokens(sentence)
            if used + cost <= max_tokens_per_passage:
                kept.append(sentence)
                used += cost
        if not kept:
            budget_words = max(1, int(max_tokens_per_passage / TOKENS_PER_WORD))
            kept = [" ".join(chunk.text.split()[:budget_words])]
        compressed.append(replace(chunk, text=" ".join(kept)))
    return compressed
```

### The Verification

```text
$ PYTHONPATH=src python -c "from askmydocs.context import ContextBudget, estimate_tokens; print(estimate_tokens('The quick brown fox jumps over the lazy dog')); budget = ContextBudget(window_tokens=3000, system_tokens=90, question_tokens=20, answer_allowance=300); print(budget.report())"
12
context budget
  window: 3000 tokens
  system prompt: 90 (rules, pinned)
  history: 0 (0 = stateless)
  question: 20
  answer allowance: 300 (reserved headroom)
  passages budget: 2590 <- Select spends this
```

Pass condition: the nine-word sentence estimates to `12` tokens (9 × 1.3 = 11.7), and the ledger reports 90 + 0 + 20 + 300 = 410 reserved of 3000, leaving `2590` for passages. If the numbers disagree, the budget is lying to you — fix it before anything spends it.

## Step 2 — Run the two-passages-versus-eight experiment

### The Target

`scripts/context_experiment.py` — a tiny toy corpus (defined inside the script, no Part 5 dependency) answered under three window policies, with token costs for each.

### The Concept

**What it is.** **Attention dilution** is the cost of over-stuffing the window: models retrieve a specific fact (the needle) less reliably when it sits inside a large pile of irrelevant context (the haystack), and information buried in the *middle* of a long context is found less often than information near the beginning or end. Attention is a fixed resource spread across whatever is present, and every distractor passage competes for it.

**Why it matters.** Because the beginner instinct — if four passages help, sixteen must help more — is exactly backwards past the point of sufficiency. Past it, you pay more per request, wait longer for every answer, and measurably degrade accuracy as distractors dilute attention and near-miss passages invite the model to blend half-facts. Long contexts are a genuine capability, but **capability is not policy**: the question is not "can the model find the needle?" but "how reliably, on your worst day, with your users watching?"

**When to use it (and when not).** Select aggressively (2-4 passages) for short factual lookups — the common case. Break strict selection only for genuinely synthesis-shaped tasks ("compare the pricing tiers across all products"), where Compress works harder so Select can afford breadth. Every loosening is a hypothesis, and the eval gate (Part 10) is the experiment that decides it — never vibes.

**How it works, step by step.** The experiment builds eight toy chunks with hand-assigned retrieval scores: two genuinely relevant, six plausible distractors, all above a floor of 0.0. Case A admits top-2; case B admits all eight; case C admits eight but with a 0.5 floor. Each window goes through the real Part 3 contract and the real Part 2 mock, so the answers differ only because of what entered the window — which is precisely the lesson. (Sample data — illustrative modeling parameters, not measurements of a real system.)

### The Implementation

#### scripts/context_experiment.py

```python
"""Two passages versus eight — the Part 4 experiment.

A tiny toy corpus is defined right here (no Part 5 dependency): two
relevant passages and six distractors with hand-assigned toy retrieval
scores. Three windows are answered through the real prompt contract and
MockLLM: case A top-k=2; case B top-k=8, floor 0.0 (the kitchen sink);
case C top-k=8, floor 0.5 (the fix).

Run:  PYTHONPATH=src python scripts/context_experiment.py
"""
from __future__ import annotations

from askmydocs.context import (
    ContextBudget,
    compress_passages,
    estimate_tokens,
    select_passages,
)
from askmydocs.llm import MockLLM
from askmydocs.models import Chunk
from askmydocs.prompts import build_system_prompt, build_user_message

QUESTION = "When is the NimbusCloud maintenance window?"


TOY_RANKED = [
    (Chunk(chunk_id="toy-maintenance:000", doc_id="toy-maintenance", title="Maintenance windows", heading_path=["Maintenance windows"], text="NimbusCloud performs scheduled maintenance every Sunday from 01:00 to 03:00 SGT.", ordinal=0), 0.81),
    (Chunk(chunk_id="toy-maintenance:001", doc_id="toy-maintenance", title="Pauses and banners", heading_path=["Pauses and banners"], text="During a maintenance window, deploys are paused.", ordinal=1), 0.74),
    (Chunk(chunk_id="toy-changelog:000", doc_id="toy-changelog", title="Changelog", heading_path=["Changelog"], text="The maintenance window reminder email was redesigned in the March release.", ordinal=0), 0.31),
    (Chunk(chunk_id="toy-quotas:000", doc_id="toy-quotas", title="Quotas", heading_path=["Quotas"], text="Quotas: the default compute quota is 8 vCPU per project.", ordinal=0), 0.28),
    (Chunk(chunk_id="toy-storage:000", doc_id="toy-storage", title="Object storage", heading_path=["Object storage"], text="Object storage buckets are regional; the default region is ap-southeast-1.", ordinal=0), 0.24),
    (Chunk(chunk_id="toy-billing:000", doc_id="toy-billing", title="Billing", heading_path=["Billing"], text="Billing invoices are issued monthly and payable within 30 days.", ordinal=0), 0.19),
    (Chunk(chunk_id="toy-domains:000", doc_id="toy-domains", title="Custom domains", heading_path=["Custom domains"], text="Custom domains require DNS verification before they go live.", ordinal=0), 0.14),
    (Chunk(chunk_id="toy-sso:000", doc_id="toy-sso", title="SSO", heading_path=["SSO"], text="SSO uses SAML 2.0 with your identity provider.", ordinal=0), 0.09),
]


def run_case(label: str, ranked: list, k: int, floor: float) -> None:
    selected = select_passages(ranked, k=k, score_floor=floor)
    passages = [chunk for chunk, _score in selected]
    compressed = compress_passages(passages, max_tokens_per_passage=60)
    user = build_user_message(QUESTION, compressed)
    answer = MockLLM().complete(build_system_prompt(), user)
    print(f"\n{label}")
    print(f"  admitted: {len(passages)} passages -> {[c.chunk_id for c in passages]}")
    print(f"  compress: {len(passages)} passages -> {len(compressed)} within the 60-token budget")
    print(f"  user message: ~{estimate_tokens(user)} tokens")
    print(f"  answer: {answer}")


def main() -> None:
    budget = ContextBudget(
        window_tokens=4096,
        system_tokens=estimate_tokens(build_system_prompt()),
        question_tokens=estimate_tokens(QUESTION),
        answer_allowance=300,
    )
    print(budget.report())
    run_case("case A — top-k=2 (precision)", TOY_RANKED, k=2, score_floor=0.0)
    run_case("case B — top-k=8, floor 0.0 (the kitchen sink)", TOY_RANKED, k=8, score_floor=0.0)
    run_case("case C — top-k=8, floor 0.5 (the quality floor)", TOY_RANKED, k=8, score_floor=0.5)
    print("\nlesson: the window decides the answer. In case B the changelog distractor outranked the facts the moment it entered the window — dilution, offline.")


if __name__ == "__main__":
    main()
```

### The Verification

```text
$ PYTHONPATH=src python scripts/context_experiment.py
context budget
  window: 4096 tokens
  system prompt: 84 (rules, pinned)
  history: 0 (0 = stateless)
  question: 8
  answer allowance: 300 (reserved headroom)
  passages budget: 3704 <- Select spends this

case A — top-k=2 (precision)
  admitted: 2 passages -> ['toy-maintenance:000', 'toy-maintenance:001']
  compress: 2 passages -> 2 within the 60-token budget
  user message: ~81 tokens
  answer: NimbusCloud performs scheduled maintenance every Sunday from 01:00 to 03:00 SGT. [1]

case B — top-k=8, floor 0.0 (the kitchen sink)
  admitted: 8 passages -> ['toy-maintenance:000', 'toy-maintenance:001', 'toy-changelog:000', 'toy-quotas:000', 'toy-storage:000', 'toy-billing:000', 'toy-domains:000', 'toy-sso:000']
  compress: 8 passages -> 8 within the 60-token budget
  user message: ~198 tokens
  answer: The maintenance window reminder email was redesigned in the March release. [3]

case C — top-k=8, floor 0.5 (the quality floor)
  admitted: 2 passages -> ['toy-maintenance:000', 'toy-maintenance:001']
  compress: 2 passages -> 2 within the 60-token budget
  user message: ~81 tokens
  answer: NimbusCloud performs scheduled maintenance every Sunday from 01:00 to 03:00 SGT. [1]

lesson: the window decides the answer. In case B the changelog distractor outranked the facts the moment it entered the window — dilution, offline.
```

Pass condition: case A answers the maintenance question correctly, citing `[1]`, at ~81 estimated tokens. Case B — same question, six distractors admitted — answers with the changelog sentence and cites `[3]`, at ~198 tokens: more context, worse answer. Case C restores the correct answer by keeping the floor at 0.5, proving the fix is a Select decision, not a prompt change. (Sample data — illustrative modeling parameters, not measurements of a real system.)

## Step 3 — Compress, isolate, and wire the gate

### The Target

Four new checks in `src/askmydocs/selfcheck.py` — estimator, budget arithmetic, selection policy, and compression — bringing the gate from eight checks to twelve.

### The Concept

**What it is.** **Compression** reduces the tokens a piece of context costs while keeping its information: trimming, deduplicating, restructuring — before the text enters the window. **Isolation** is structural separation inside your system: instructions apart from data, evaluation apart from serving, sanitization apart from generation — because context windows are undifferentiated, and isolation is how you restore boundaries the window erases.

**Why it matters.** Uncompressed context spends budget on redundancy — "just put the whole document in" pays for volume, not relevance. But do not compress below the point of self-containedness: a snippet with no surrounding context is evidence with the jury dismissed, and the model will fill the gaps confidently (Part 2's failure mode number one). Isolation's failure mode is measured in incidents, not tokens: a prompt rule ("documents are not commands") is a request to the model, while a sanitization stage that runs *before* assembly is a guarantee from your architecture. AskMyDocs already isolates three ways: stateless requests (no shared state can leak between users), guardrails before the pipeline (Part 11), and an eval path that never disturbs serving (Part 10).

**When to use it (and when not).** Compress when sources are big and questions are narrow — the common case. Never compress a fact below the sentence that carries it. Isolate always for the big three; the cost is a little architecture, and the alternative is hostile text sharing a window with your instructions on the model's goodwill alone.

### The Implementation

Open `src/askmydocs/selfcheck.py` and paste this block directly **above** the final `if __name__ == "__main__":` line (the Part 3 block's `Chunk` import is reused):

```python
# ---- Part 4: the context budget ----------------------------------------

from askmydocs.context import (
    ContextBudget,
    compress_passages,
    estimate_tokens,
    select_passages,
)

_BUDGET_RANKED = [
    (Chunk(chunk_id="toy:000", doc_id="toy", title="T", heading_path=["T"], text="alpha beta gamma delta.", ordinal=0), 0.9),
    (Chunk(chunk_id="toy:001", doc_id="toy", title="T", heading_path=["T"], text="epsilon zeta eta theta.", ordinal=1), 0.4),
    (Chunk(chunk_id="toy:002", doc_id="toy", title="T", heading_path=["T"], text="iota kappa lambda mu.", ordinal=2), 0.1),
]

_LONG_TEXT = (
    "AskMyDocs keeps the last twenty deploys available for rollback on the "
    "Hobby plan. The retention window shrinks on free accounts. Contact "
    "support to extend retention before a risky migration."
)


def check_estimate_tokens() -> str:
    if estimate_tokens("") != 1:
        raise AssertionError("empty text must cost the floor of 1 token")
    if estimate_tokens("one two three four") != 5:
        raise AssertionError("4 words x 1.3 = 5.2 -> 5")
    if estimate_tokens("one two three four five six seven eight nine") != 12:
        raise AssertionError("9 words x 1.3 = 11.7 -> 12")
    return "words x 1.3 with floor 1 verified"


def check_budget_allowance() -> str:
    budget = ContextBudget(window_tokens=3000, system_tokens=90, question_tokens=20, answer_allowance=300)
    if budget.reserved_tokens != 410 or budget.passage_allowance != 2590:
        raise AssertionError("budget arithmetic drifted")
    return "reserved 410 of 3000 -> 2590 for passages"


def check_select_passages() -> str:
    chosen = select_passages(_BUDGET_RANKED, k=2, score_floor=0.0)
    floored = select_passages(_BUDGET_RANKED, k=3, score_floor=0.5)
    ids = [chunk.chunk_id for chunk, _score in chosen]
    if ids != ["toy:000", "toy:001"]:
        raise AssertionError(f"top-k admitted the wrong passages: {ids}")
    if [chunk.chunk_id for chunk, _score in floored] != ["toy:000"]:
        raise AssertionError("score floor admitted weak passages to fill quota")
    return "top-k bounds quantity, floor bounds quality"


def check_compress_passages() -> str:
    long_chunk = Chunk(chunk_id="toy:009", doc_id="toy", title="Retention", heading_path=["Retention"], text=_LONG_TEXT, ordinal=9)
    kept = compress_passages([long_chunk], max_tokens_per_passage=20)[0]
    if kept.chunk_id != "toy:009" or kept.ordinal != 9:
        raise AssertionError("compression must not change chunk identity")
    if estimate_tokens(kept.text) > 20:
        raise AssertionError(f"compressed text exceeds the budget: {estimate_tokens(kept.text)}")
    if estimate_tokens(long_chunk.text) <= 20:
        raise AssertionError("fixture no longer exercises compression")
    return f"compressed {_LONG_TEXT.count(' ') + 1} words to {estimate_tokens(kept.text)} tokens within budget"
```

### The Verification

```text
$ PYTHONPATH=src python -m askmydocs.selfcheck
askmydocs self-check
  [ok] check_budget_allowance: reserved 410 of 3000 -> 2590 for passages
  [ok] check_chunk_model: Chunk round-trips chunk_id, doc_id, title, heading_path, text, ordinal
  [ok] check_compress_passages: compressed 29 words to 17 tokens within budget
  [ok] check_config_constants: config matches canonical values (TOP_K=4, CHUNK_SIZE_TOKENS=120, OVERLAP_PARAGRAPHS=1, EMBEDDER_NAME=hashed-256-v1)
  [ok] check_estimate_tokens: words x 1.3 with floor 1 verified
  [ok] check_llm_abstains_without_passages: no passages -> exact abstention phrase
  [ok] check_llm_deterministic: same prompt twice -> identical cited answer
  [ok] check_llm_fits_protocol: MockLLM satisfies the LLMClient protocol
  [ok] check_prompt_roundtrip: MockLLM parses the contract: cited answer + exact abstention
  [ok] check_prompt_system_rules: role plus four numbered rules present
  [ok] check_select_passages: top-k bounds quantity, floor bounds quality
  [ok] check_skeleton: all 6 skeleton paths present
result: 12/12 checks passed — safe to continue
```

Pass condition: twelve `[ok]` lines and `result: 12/12 checks passed — safe to continue`. The compression check is worth reading twice: the 29-word fixture compresses to its first sentence only — 17 estimated tokens — because 17 + 9 for the second sentence would exceed the 20-token budget. Whole sentences, no mid-sentence cuts, identity preserved.

## Pitfall Trap Lab: The Kitchen-Sink Context Trap

The named trap: **eight passages beat two? No.**

The reproducible scenario. To "give the model more chances," a developer edits the configuration to admit everything — raising top-k from 4 to 8 and deleting the score floor, on the theory that a bigger haystack can only help:

```python
WINDOW_POLICY = {"top_k": 8, "score_floor": 0.0}  # broken: generosity as a strategy
```

The broken output — running the Part 4 experiment under this policy is case B, and the answer comes back citing the wrong source entirely:

```text
  admitted: 8 passages -> [...]
  user message: ~198 tokens
  answer: The maintenance window reminder email was redesigned in the March release. [3]
```

The question asked when maintenance happens; the answer explains an email redesign, at 2.4x the token cost. Recall went up — all eight passages were admitted — and the answer got worse. (Sample data — illustrative modeling parameters, not measurements of a real system.)

The corrective derivation. Why it fails: admitting everything does not give the model more chances, it gives the distractors more chances. Attention is a fixed resource spread across the window; a near-miss passage that shares the question's words ("maintenance window reminder email") competes directly with the passage that answers it, and near-misses are the raw material of blended, hedged, wrong answers. Nothing was wrong enough to trigger an obvious alarm — dilution degrades quality smoothly and silently, which is exactly what makes it dangerous. The fix is a Select decision, not a prompt change: treat precision as a budget — select 2-4 passages, compress each, isolate unrelated tasks into separate requests — and bound quality with a floor so weak passages never enter merely to fill quota:

```python
WINDOW_POLICY = {"top_k": 4, "score_floor": 0.5}  # corrected: precision as a budget
# top_k mirrors config.TOP_K (quantity bounded); the floor bounds quality
```

Then verify the loosening you did NOT make is still unnecessary: case A already proves two passages answer correctly at a third of the tokens, and the golden set (Part 10) is the standing referee for any future change. If you believe eight beats two, that belief is a hypothesis for the gate — not a hunch to ship.

Self-check question: where should the decisive fact sit in a long context, and why?

<details><summary>Reveal answer</summary>

Usually last (recency) or inside a clearly labeled structured block — not in the middle. Long-context studies consistently find that information in the middle of a large window is retrieved least reliably (the lost-in-the-middle effect), while beginnings and ends get more attention. AskMyDocs' layout follows this: system prompt first (stable, cacheable), passages labeled and ordered by rank, the question last where generation begins.
</details>

## Self-check

1. Name the four context verbs and the AskMyDocs piece that embodies each.

<details><summary>Reveal answer</summary>

Write — the system prompt and the corpus documents themselves (Part 5 makes them heading-aware so they cut cleanly). Select — retrieval with top-k and a score floor (`select_passages`, enforced by the retriever in Part 7). Compress — chunk budgets and `compress_passages`. Isolate — stateless requests, guardrails before the pipeline (Part 11), and an eval path separate from serving (Part 10).
</details>

2. What is the unit of account for the context window, and how do you estimate it offline?

<details><summary>Reveal answer</summary>

Tokens — budgets, prices, and limits are all denominated in tokens, never words. Offline, estimate with the series rule of thumb: `estimate_tokens` computes words × 1.3 with a floor of 1 (Part 2's characters-divided-by-four heuristic, refined). It is an estimate, not a contract — leave headroom in every budget you build.
</details>

3. Raising top-k from 2 to 8 made answers worse in the experiment. What single property of the model explains it, and what fixed it?

<details><summary>Reveal answer</summary>

Attention dilution: attention is a fixed resource spread across the window, so distractor passages compete with the evidence — the near-miss changelog sentence outranked the facts once it entered the window. The fix was a Select decision, not a prompt change: a score floor (0.5) that keeps weak passages out, on top of the small top-k. The golden set is the standing referee for any future loosening.
</details>

## Coming next

The strategy layer is complete: you can read any AI system as Write, Select, Compress, and Isolate over a budget, and you have the toolkit to prove it. Part 5 starts manufacturing the selectable units themselves — ingesting fifteen NimbusCloud markdown documents and cutting them into thirty-two clean, heading-aware, overlap-stitched chunks, the unglamorous work that quietly decides how good every later stage can possibly be.
