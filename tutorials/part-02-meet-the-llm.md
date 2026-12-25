> **Status:** Completed: Part 1 — What Is AI Engineering, Really? · **Active:** Part 2 — Meet the LLM: Tokens, Context Windows, and Guessing Well · **Next:** Part 3 — Prompt Engineering That Actually Works

## What this part covers

By the end of this part you will be able to:

- Explain tokens, token budgets, and why cost, latency, and limits are all denominated in tokens — never in words.
- Reason about the context window as the model's entire world, and state the golden rule that makes RAG exist: if it is not in the context, the model does not know it.
- Describe hallucination as confident gap-filling, not lying, and name the defense for each of the four failure modes.
- Predict the effect of temperature and top-p on output variance — and why grounded systems pin them low.
- Explain statelessness: why "the model remembers our chat" is always your code re-sending context.

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Foundations | Part 1 (project skeleton, `models.py`, `config.py`, selfcheck) | 75 min | `src/askmydocs/llm.py`, `scripts/llm_demo.py`, extended `selfcheck.py` | Call a language model behind a swappable interface, offline, with token-cost reasoning |

**What you build.** The model layer of AskMyDocs — behind an interface, so it is a component, not a marvel. You define the `LLMClient` protocol (the power socket every provider must fit) and `MockLLM`, a deterministic offline stand-in that answers like a careful open-book exam taker: it quotes the best-matching sentence from the passages in the window, cites the passage's marker, and abstains with an exact phrase when the evidence is missing. A demo script then shows statelessness and token cost with real numbers, and the self-check grows from three checks to seven.

## Step 1 — Give the model a socket and a mock

### The Target

`src/askmydocs/llm.py` containing the `LLMClient` protocol and `MockLLM`, the deterministic offline client every test, demo, and self-check in the rest of the book runs against.

### The Concept

**What it is.** A large language model (LLM) is, at its core, a next-token predictor of extraordinary quality: a system trained on a vast slice of human text to do one thing — given a sequence of text, produce a probability distribution over what piece of text comes next, then pick one. That is the whole trick. A machine forced to predict text well enough must implicitly learn grammar, facts, style, reasoning patterns, and how to follow instructions, which is why prediction at scale looks like understanding. The working analogy: an ultra-well-read colleague who has read enormous amounts of the public internet — and has *never read your company's docs*. Fluent on everything public; ignorant of everything private. An **LLM client** is the thin wrapper your code talks to: it sends a system prompt and a user message, plus sampling settings, and receives a string back.**Why it matters.** Because every property you must engineer around falls out of that one definition. A predictor only knows what is in front of it (the context window). Its knowledge is frozen at training time (staleness). When forced to continue text about something it never learned, it keeps predicting anyway, fluently and confidently (hallucination). And it was trained to continue text, not to be suspicious of it (injection). None of these are bugs someone forgot to fix; they are direct consequences of what the thing is — and each one maps to a defense AskMyDocs builds in later parts.

**When to use it (and when not).** Use an LLM where language is messy and judgment is needed: unpredictable question phrasings, summarizing, extracting structured data from prose, drafting, classifying. Do not use one where a deterministic answer exists: arithmetic (a calculator beats a model every time), exact lookups (a database query is cheaper and cannot hallucinate), or strict validation rules (code is provable; a model is not). AskMyDocs takes this seriously enough to ship a non-LLM LLM — the deterministic mock you are about to build.

**How it works, step by step.** One completion round-trips like this. First, your text is **tokenized**: split into small pieces called tokens (more in Step 2). Second, the model runs a forward pass: every token becomes vectors, and layers of arithmetic mix information across the whole sequence, so the final position "knows" everything before it. Third, the model outputs a probability distribution over its entire vocabulary for the next token. Fourth, a **sampling** strategy picks one token from that distribution, governed by settings like temperature. Fifth, the chosen token is appended and the loop repeats — predict, pick, append — until a stop condition. Text goes in one end and prediction-after-prediction comes out the other; there is no database of facts being consulted, no little librarian in the box. In AskMyDocs, the whole provider is hidden behind one method: `complete(system, user, temperature=0.2, top_p=0.9) -> str`. The canonical defaults are deliberately low-variance — a grounded documentation assistant wants retrieval, not the sampler, to do the varying. (When you eventually want a real provider, one FOSS adapter option is an OpenAI-compatible local server such as llama.cpp: run the server on your own machine, point a thin client at its local URL, and the rest of the pipeline cannot tell the difference. Production is a configuration choice, never a rewrite.)

### The Implementation

#### src/askmydocs/llm.py

```python
"""LLM clients — the model behind an interface (Part 2).

The LLMClient protocol is the power socket; MockLLM is the deterministic
plug that ships with the project, so every test, demo and self-check runs
offline — no network, no API key, no flakiness. A real OpenAI-compatible
provider (a local llama.cpp server, for example) fits the same protocol
later without touching any caller.

Deterministic by design: MockLLM extracts the sentence from the passages
that shares the most words with the question and cites that passage's
marker; with no passages (or no match) it returns the fixed abstention
phrase word for word. temperature and top_p are accepted so the
signature matches a real provider, but they change nothing — a mock has
no sampling die to roll.
"""
from __future__ import annotations

import re
from typing import Protocol, runtime_checkable

ABSTENTION_PHRASE = "I could not find this in the indexed documents."


@runtime_checkable
class LLMClient(Protocol):
    """The power socket every provider must fit: one method, one string back."""

    def complete(self, system: str, user: str, temperature: float = 0.2, top_p: float = 0.9) -> str:
        ...


_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")
_PASSAGE_RE = re.compile(r"^\[\[(\d+)\]\] \(source: (.+)\)$")
_QUESTION_RE = re.compile(r"^Question: (.+)$", re.MULTILINE)


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE_RE.split(text) if s.strip()]


def _extract_question(user: str) -> str:
    match = _QUESTION_RE.search(user)
    return match.group(1) if match else user


def _extract_passages(user: str) -> list[tuple[int, str]]:
    """Parse the passage format: '[[n]] (source: ...)' then text lines."""
    passages: list[tuple[int, str]] = []
    current_marker: int | None = None
    current_lines: list[str] = []
    for line in user.splitlines():
        header = _PASSAGE_RE.match(line)
        if header:
            if current_marker is not None:
                passages.append((current_marker, " ".join(current_lines)))
            current_marker = int(header.group(1))
            current_lines = []
        elif line.startswith("Answer (") or line.startswith("Question: "):
            if current_marker is not None:
                passages.append((current_marker, " ".join(current_lines)))
            current_marker = None
            current_lines = []
        elif current_marker is not None and line.strip():
            current_lines.append(line.strip())
    if current_marker is not None:
        passages.append((current_marker, " ".join(current_lines)))
    return passages


def _content_words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


class MockLLM:
    """Deterministic offline stand-in. self.calls counts completions to
    demonstrate statelessness: the count grows, knowledge never does."""

    name = "mock"

    def __init__(self) -> None:
        self.calls = 0

    def complete(self, system: str, user: str, temperature: float = 0.2, top_p: float = 0.9) -> str:
        self.calls += 1
        passages = _extract_passages(user)
        question = _extract_question(user)
        if not passages:
            return ABSTENTION_PHRASE
        question_words = _content_words(question)
        best_score = -1
        best_marker = 0
        best_sentence = ""
        for marker, text in passages:
            for sentence in _sentences(text):
                score = len(question_words & _content_words(sentence))
                if score > best_score:
                    best_score = score
                    best_marker = marker
                    best_sentence = sentence
        if best_score <= 0:
            return ABSTENTION_PHRASE
        return f"{best_sentence} [{best_marker}]"
```

### The Verification

```text
$ PYTHONPATH=src python -c "from askmydocs.llm import LLMClient, MockLLM; m = MockLLM(); print(isinstance(m, LLMClient), m.complete('You are AskMyDocs.', 'Question: When is the maintenance window?\n\nContext:\n\n[[1]] (source: 09-maintenance-windows - Maintenance windows)\nThe NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT.\n\nAnswer (cite sources as [n]):'))"
True The NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT. [1]
```

Pass condition: the command prints `True` (the mock satisfies the protocol at runtime) followed by the extractive, cited answer — the mock read the `[[1]]` passage from the message, chose its best-matching sentence, and attributed it to marker `[1]`.

## Step 2 — See statelessness and token cost for yourself

### The Target

`scripts/llm_demo.py` — three "sessions" against one mock client that prove the model remembers nothing, plus a token accounting of each request.

### The Concept

**What it is.** The **context window** is everything the model can see for one request: system prompt, instructions, conversation history, retrieved documents, the user's question — the whole assembly, measured in tokens. It is a hard wall, not a soft suggestion: beyond it, the model simply cannot perceive. The golden rule of the context window: **if it is not in the context, the model does not know it.** Not "knows it vaguely," not "can probably figure out" — does not know it. And **the model is stateless**: there is no conversation stored on the provider's servers that "the model" remembers. What looks like memory is your client re-sending the entire prior conversation with each new request. The model never met you before this prompt, and it will not know you after.

**Why it matters.** The golden rule is the single sentence that explains why RAG exists: your internal documentation, this week's incident notes, the customer's account details — the model has none of it unless your code puts it into the window. And statelessness has a practical consequence people feel in their wallet: a long conversation does not just *feel* long, it *is* long — every turn re-sends everything, so token count, cost, and latency climb until the oldest messages must be dropped or summarized. Debug "the AI forgot" complaints by dumping the exact outgoing prompt; you will almost always find missing context, not a faulty model.

**When to use it (and when not).** Design every feature by first asking: what will be inside the window for this request, and is everything the correct answer depends on actually there? Put stable content first (the system prompt) and volatile content last (the fresh question) — that ordering also makes provider-side prompt caching work for you. Do not chase "memory" features by hoping the provider remembers; persist state in your application, not the model.**How it works, step by step.** The demo below is the walkthrough: session 1 carries the facts; session 2 sends the follow-up without them and gets a blank stare; session 3 re-sends the facts and the follow-up works. Every "the AI forgot" bug you will ever debug lives in this gap — dump the outgoing prompt and look for missing context.

**A word on tokens first.** A **token** is the unit of text a model actually reads and writes: a short piece of a word, a whole word, or punctuation, drawn from a fixed vocabulary of typically 50,000 to 200,000 pieces. Tokenizers are statistical, not linguistic — frequent strings survive whole, rare strings get chopped. Pricing is per token, the window is a token limit, latency grows with token count; a "page of text" means nothing, but 800 tokens means something precise. English prose averages roughly one token per three-and-a-half to four characters, which gives the working estimate this series uses: **tokens ≈ words × 1.3** (leave headroom — it is a rule of thumb, not a contract). (Illustrative counts, depending on the tokenizer: "rollback" ≈ 2 tokens; "How do I roll back a deploy?" ≈ 7.)

### The Implementation

#### scripts/llm_demo.py

```python
"""Three sessions, one stateless model — the Part 2 demo.

Run:  PYTHONPATH=src python scripts/llm_demo.py

Session 1 has the facts in the window. Session 2 sends the follow-up
without them — same client, and the model still knows nothing. Session
3 is the fix: your code re-sends the facts. Token accounting uses the
words x 1.3 rule of thumb, which Part 4 promotes into
askmydocs.context.estimate_tokens.
"""
from __future__ import annotations

from askmydocs.llm import MockLLM


def preview_tokens(text: str) -> int:
    """Rule of thumb for English prose: words x 1.3, floor 1."""
    return max(1, round(len(text.split()) * 1.3))


def report(llm: MockLLM, title: str, user: str) -> str:
    """Run one session and print its answer plus its token accounting."""
    answer = llm.complete(SYSTEM, user)
    spent = preview_tokens(SYSTEM) + preview_tokens(user) + preview_tokens(answer)
    print(f"\n{title}")
    print(f"  answer: {answer}")
    print(
        f"  tokens: system ~{preview_tokens(SYSTEM)}"
        f" + user ~{preview_tokens(user)}"
        f" + answer ~{preview_tokens(answer)} = ~{spent}"
    )
    return answer


SYSTEM = "You are AskMyDocs, a documentation assistant."

SESSION_ONE_USER = """Question: When is the maintenance window?

Context:

[[1]] (source: 09-maintenance-windows - Maintenance windows)
The NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT.

Answer (cite sources as [n]):"""

SESSION_TWO_USER = "Question: And for staging?\n\nContext:\n\nAnswer (cite sources as [n]):"

SESSION_THREE_USER = """Question: And for staging?

Context:

[[1]] (source: 09-maintenance-windows - Maintenance windows)
The NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT.

[[2]] (source: 09-maintenance-windows - Staging schedule)
Maintenance windows apply to staging one hour earlier: Sunday 00:00 to 02:00 SGT.

Answer (cite sources as [n]):"""


def main() -> None:
    llm = MockLLM()
    print("one MockLLM client, three sessions, zero memory")
    one = report(llm, "session 1 — facts in the window", SESSION_ONE_USER)
    report(llm, "session 2 — same client, new request, nothing remembered", SESSION_TWO_USER)
    report(llm, "session 3 — the fix: your code re-sends the facts", SESSION_THREE_USER)
    replay = llm.complete(SYSTEM, SESSION_ONE_USER)
    print(f"\ndeterminism: replaying session 1 returned the same answer: {replay == one}")
    print(f"complete() calls on this client: {llm.calls} — and it still remembers nothing")


if __name__ == "__main__":
    main()
```

### The Verification

```text
$ PYTHONPATH=src python scripts/llm_demo.py
one MockLLM client, three sessions, zero memory

session 1 — facts in the window
  answer: The NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT. [1]
  tokens: system ~8 + user ~36 + answer ~14 = ~58

session 2 — same client, new request, nothing remembered
  answer: I could not find this in the indexed documents.
  tokens: system ~8 + user ~13 + answer ~12 = ~33

session 3 — the fix: your code re-sends the facts
  answer: Maintenance windows apply to staging one hour earlier: Sunday 00:00 to 02:00 SGT. [2]
  tokens: system ~8 + user ~58 + answer ~18 = ~84

determinism: replaying session 1 returned the same answer: True
complete() calls on this client: 4 — and it still remembers nothing
```

Pass condition: session 1 answers from the re-sent passage with a citation; session 2 — same client object, facts absent — returns the exact abstention phrase instead of improvising; session 3 answers the follow-up only because your code re-sent the facts, at ~84 estimated tokens instead of ~33; and the replay returns the identical answer, proving determinism. (Sample data — illustrative modeling parameters, not measurements of a real system.)

## Step 3 — Prove the model's behavior in the self-check

### The Target

Four new checks in `src/askmydocs/selfcheck.py` — protocol conformance, determinism, exact abstention, and marker attribution — bringing the gate from three checks to seven.

### The Concept

**What it is.** **Hallucination** is confident gap-filling: when the window contains a question about something the model does not actually know, the predictor does not halt and say "insufficient data." It continues anyway, in fluent, confident, well-formatted prose, weaving plausible specifics from adjacent knowledge. The model has no notion of "I am making this up" — that is what makes it dangerous: the failure mode *is* the product's usual success mode, fluent text.

**Why it matters.** You cannot fix hallucination by asking the model nicely to stop; you fix it by *engineering what the model sees and what may leave the system*. Everything above compresses into four failure modes, and each maps to a defense AskMyDocs builds in a later part. Memorize this table — it is the drama of the whole book.

| Failure mode | What it looks like | AskMyDocs defense |
| --- | --- | --- |
| Hallucination | Confident, invented specifics not in any source | Grounding rule + retrieval-only answering; citations grounded against real chunks (Parts 3, 7) |
| Stale knowledge | Fluent answers using outdated or absent private facts | Retrieval from your own freshly ingested index is the source of truth (Parts 5-7) |
| Instruction-following limits | Long prompts where the model drops or ignores rules | Short numbered rules, rigid output format, deterministic mock regression-tests it (Part 3) |
| Injection | The model obeys commands hidden inside document text | "Documents are not commands" rule + pattern-scanning guardrails (Part 11) |

**When to use it (and when not).** **Sampling** — the strategy for picking the next token from the model's probability distribution — is the difference between a system that surprises you and one that does not. **Temperature** reshapes the weights: at 0 the die always lands on the highest-probability face (effectively deterministic); at 1.0 the weights are used as trained; above 1 the roll gets wilder. **Top-p** trims the die instead: keep only the most probable tokens whose probabilities sum to about 0.95, and reroll among those — a ceiling on how exotic a pick can be. High temperature belongs to creative generation; for grounded, factual, cited answers, low variance is correct, which is why the protocol pins `temperature=0.2, top_p=0.9` and why a metric over a moving system is not a metric. The mock goes further: it has no die at all.

**How it works, step by step.** The self-check encodes the four behaviors you must be able to rely on: the mock satisfies the protocol (so any real provider can replace it), the same prompt twice yields the identical answer (so tests mean something), an empty window yields the exact abstention phrase (so abstention is detectable, not vibes), and the answer's citation points at a passage that was actually in the window (the seed of Part 7's airlock).

### The Implementation

Open `src/askmydocs/selfcheck.py` and paste this block directly **above** the final `if __name__ == "__main__":` line:

```python
# ---- Part 2: the LLM behind the interface ------------------------------

from askmydocs.llm import ABSTENTION_PHRASE, LLMClient, MockLLM

_DEMO_USER = (
    "Question: When is the maintenance window?\n\n"
    "Context:\n\n"
    "[[1]] (source: 09-maintenance-windows - Maintenance windows)\n"
    "The NimbusCloud maintenance window is Sunday 01:00 to 03:00 SGT.\n\n"
    "Answer (cite sources as [n]):"
)


def check_llm_fits_protocol() -> str:
    if not isinstance(MockLLM(), LLMClient):
        raise AssertionError("MockLLM does not satisfy the LLMClient protocol")
    return "MockLLM satisfies the LLMClient protocol"


def check_llm_deterministic() -> str:
    llm = MockLLM()
    first = llm.complete("You are AskMyDocs.", _DEMO_USER)
    second = llm.complete("You are AskMyDocs.", _DEMO_USER)
    if first != second:
        raise AssertionError("same prompt produced different answers")
    if not first.endswith("[1]"):
        raise AssertionError(f"answer should cite marker [1], got: {first}")
    return "same prompt twice -> identical cited answer"


def check_llm_abstains_without_passages() -> str:
    llm = MockLLM()
    bare = "Question: What is the armchair support policy?\n\nContext:\n\nAnswer (cite sources as [n]):"
    reply = llm.complete("You are AskMyDocs.", bare)
    if reply != ABSTENTION_PHRASE:
        raise AssertionError(f"expected the exact abstention phrase, got: {reply}")
    return "no passages -> exact abstention phrase"
```

### The Verification

```text
$ PYTHONPATH=src python -m askmydocs.selfcheck
askmydocs self-check
  [ok] check_chunk_model: Chunk round-trips chunk_id, doc_id, title, heading_path, text, ordinal
  [ok] check_config_constants: config matches canonical values (TOP_K=4, CHUNK_SIZE_TOKENS=120, OVERLAP_PARAGRAPHS=1, EMBEDDER_NAME=hashed-256-v1)
  [ok] check_llm_abstains_without_passages: no passages -> exact abstention phrase
  [ok] check_llm_deterministic: same prompt twice -> identical cited answer
  [ok] check_llm_fits_protocol: MockLLM satisfies the LLMClient protocol
  [ok] check_skeleton: all 6 skeleton paths present
result: 6/6 checks passed — safe to continue
```

Pass condition: six `[ok]` lines (checks run in alphabetical order) and `result: 6/6 checks passed — safe to continue`. If you later swap MockLLM for a real provider, this gate is what tells you instantly whether the contract still holds.

## Pitfall Trap Lab: The Stateless Model Trap

The named trap: **expecting the model to remember.**

The reproducible scenario. A developer builds an "assistant" with a chat log — and a bug. The facts the user gave are appended to a Python list, but the request only ever contains the bare question:

```python
# broken_assistant.py — facts stored, never sent
from askmydocs.llm import MockLLM

llm = MockLLM()
chat_log: list[str] = []

def ask(question: str, facts: list[str]) -> str:
    chat_log.append(question)
    chat_log.extend(facts)
    return llm.complete(
        "You are AskMyDocs, a documentation assistant.",
        f"Question: {question}\n\nContext:\n\nAnswer (cite sources as [n]):",
    )

print(ask("When is the maintenance window?", ["The maintenance window is Sunday 01:00 to 03:00 SGT."]))
print(ask("And for staging?", []))
```

The broken output:

```text
I could not find this in the indexed documents.
I could not find this in the indexed documents.
```

Even the first answer fails — and with a real provider the failure is worse and *looks* like success: the model, with no facts in the window, invents a plausible window (say, 02:00-04:00 SGT) with total confidence. The developer blames "randomness." (Sample data — illustrative modeling parameters, not measurements of a real system.)

The corrective derivation. Two things are wrong. First, the facts live in `chat_log`, which the model never sees — the context window is the model's entire world, and `chat_log` is not in it. Second, the code treats the second call as a continuation of the first, but the model is stateless: every `complete()` is the model's first day on the job. The fix is not a better prompt; it is sending the right context on every request. State belongs in your application; the window is rebuilt from scratch each time:

```python
# fixed_assistant.py — the window carries the facts, every time
from askmydocs.llm import MockLLM

llm = MockLLM()
chat_log: list[str] = []  # for your UI and audits, not for the model

def ask(question: str, facts: list[str]) -> str:
    chat_log.append(question)
    context_blocks = "\n\n".join(
        f"[[{n}]] (source: chat-history - User-provided facts)\n{fact}"
        for n, fact in enumerate(facts, start=1)
    )
    reply = llm.complete(
        "You are AskMyDocs, a documentation assistant.",
        f"Question: {question}\n\nContext:\n\n{context_blocks or '(no passages retrieved)'}\n\nAnswer (cite sources as [n]):",
    )
    chat_log.append(reply)
    return reply

print(ask("When is the maintenance window?", ["The maintenance window is Sunday 01:00 to 03:00 SGT."]))
print(ask("And for staging?", []))
```

Now the first call answers "The maintenance window is Sunday 01:00 to 03:00 SGT. [1]", and the second call honestly abstains until your application supplies staging facts — which is correct behavior, not amnesia. Debug memory complaints by dumping the exact outgoing prompt; missing context, not a faulty model, is almost always the answer.

Self-check question: you halve the retrieved passages to cut cost. Which model property makes quality change non-obviously, and which AskMyDocs gate catches the drop?

<details><summary>Reveal answer</summary>

The context window is the model's entire world and output is sampled probabilistically, so quality shifts are noisy and non-obvious — fewer passages can quietly remove the answer's evidence. The golden-set regression gate (Part 10) catches the drop: hit rate and keyword coverage are computed on a fixed question set before and after the change, and the gate fails the build when they fall below thresholds.
</details>

## Self-check

1. Your prompt "looks short" but costs more than expected. What unit were you counting in, and what should you count in?

<details><summary>Reveal answer</summary>

You counted words (or characters, or "pages"); the provider counts tokens. Pricing, context limits, and latency are all denominated in tokens. Estimate with the rule of thumb tokens ≈ words × 1.3 for English prose, leave headroom, and remember code and rare words run longer than the average.
</details>

2. Define hallucination in one sentence, and name the two AskMyDocs defenses that do not involve talking to the model at all.

<details><summary>Reveal answer</summary>

Hallucination is confident gap-filling: fluent output unsupported by any source, produced because the predictor keeps predicting when it lacks the facts. The non-conversational defenses are engineering, not persuasion: retrieval thresholds that keep weak passages out of the window, and post-generation citation grounding (Part 7's airlock) that strips references to evidence that does not exist.
</details>

3. The user asks "What is the rollback limit?" then says "And for staging?" and the second answer is wrong. Where is the bug most likely to be?

<details><summary>Reveal answer</summary>

In your context assembly, not the model. The model is stateless: it never saw the first exchange unless your code re-sent it. Dump the exact outgoing prompt for the second request — you will almost always find the missing first question, first answer, or related facts that should have been in the window.
</details>

## Coming next

You now know your component from the outside: it predicts tokens, it sees only the window, it fills gaps confidently, it rolls weighted dice per token, and it remembers nothing between requests. Part 3 moves one layer up — to the instructions you send it — and turns the prompt from witchcraft into a versioned, tested contract: AskMyDocs' program written in English.
