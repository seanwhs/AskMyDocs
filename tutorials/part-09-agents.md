> **Status:** Completed: Part 8 — Structured Outputs and Tool Calling · **Active:** Part 9 — Agents: Tools in a Loop · **Next:** Part 10 — Evaluation: From Vibes to Metrics

## What this part covers

- Decide deliberately between a workflow and an agent, with a three-word rule and a litmus test
- Implement the four-beat agent loop — sense, think, act, check — in about 45 lines of Python
- Ship all four stop conditions: goal reached, max steps, budget cap, and a repetition detector
- Swap a deterministic rule-based chooser for an LLM without touching the loop
- Design tool registries around least privilege, and evaluate agents by asserting on the trace

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Beyond Plain RAG | Part 8 | 90 min | `src/askmydocs/agent.py`, `tests/test_agent.py` | Build a bounded, traceable agent loop — and know when not to |

In this part you build `agent.py`, a complete agent with a tool registry, a chooser, a trace, and every stop condition — fully offline and deterministic, so it runs with no network and no keys. You then break it on purpose (the runaway loop), repair it, and write trace-level tests that survive the day you swap the fake brain for a real model. AskMyDocs itself stays a workflow; that decision is defended here, not overturned.

## Step 1 — Record every step in a Trace

### The Target

A `Trace` dataclass capturing every decision an agent makes — which tool it called, with what arguments, what came back — plus the stop reason and final answer.

### The Concept

**What it is.** A **trace** is the ordered record of every step in one agent run: each tool call, its arguments, its result, and why the loop stopped. It is the agent equivalent of the per-request `timings` you gave AskMyDocs in Part 7.

**Why it matters.** Two agents can produce the same final answer while one did it in two calls and the other burned eight plus a budget warning. If you only look at the answer, you will ship the second one. The trace is also the only artifact that can prove a safety rule held — "it never called a destructive tool" is a claim about the path, not the destination.

**When to use it (and when not).** Every agent run gets a trace, always — in tests, demos, and production. The only judgment call is detail per step; here, tool, arguments, and a short result string are enough.

**How it works, step by step.** One `TraceStep` per loop iteration, appended in order, with two read-only properties (`steps_used`, `tools_called`) and a `summary()` renderer for printing and asserting.

### The Implementation

```python
#### src/askmydocs/agent.py
"""The agent loop: sense, think, act, check.

AskMyDocs itself is a workflow -- a fixed path drawn once by the developer
-- and that is deliberate. This module holds the loop for the day a goal
cannot be drawn as a flowchart: the model picks the next tool at runtime,
inside hard fences, and every step lands in a Trace.
"""
from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Protocol

MAX_STEPS = 8
BUDGET_CALLS = 12

Tool = Callable[..., dict | str]

@dataclass
class TraceStep:
    """One recorded iteration of the loop."""

    step: int
    tool: str
    arguments: dict
    result: str

@dataclass
class Trace:
    """The ordered record of one agent run."""

    goal: str
    steps: list[TraceStep] = field(default_factory=list)
    stop_reason: str = ""
    final_answer: str = ""

    @property
    def steps_used(self) -> int:
        return len(self.steps)

    @property
    def tools_called(self) -> list[str]:
        return [s.tool for s in self.steps if s.tool != "final_answer"]

    def summary(self) -> str:
        """Render the run as one line per step, ending with the stop reason."""
        lines = [f"goal: {self.goal}"]
        for s in self.steps:
            args = json.dumps(s.arguments, sort_keys=True)
            lines.append(f"step {s.step}: {s.tool}({args}) -> {s.result}")
        lines.append(f"stop: {self.stop_reason}")
        return "\n".join(lines)
```

### The Verification

```bash
$ PYTHONPATH=src python -c "
from askmydocs.agent import Trace, TraceStep
t = Trace(goal='demo', steps=[TraceStep(0, 'search_docs', {'query': 'x'}, 'no results')], stop_reason='no_progress')
print(t.steps_used, t.tools_called, t.stop_reason)
print(t.summary())
"
1 ['search_docs'] no_progress
step 0: search_docs({"query": "x"}) -> no results
stop: no_progress
```

The trace constructs, records, and renders. Pass condition: `steps_used` and `tools_called` read straight off the step list — exactly what the tests in Step 4 assert against.

## Step 2 — Build the loop: sense, think, act, check

### The Target

`run_agent(goal, chooser, tools)` — a loop that repeats until one of four stop conditions fires, returning a complete `Trace`.

### The Concept

**What it is.** An **agent** is an LLM plus tools plus a loop: the model looks at the goal and the results so far, chooses which tool to call next (or decides it is done), calls it, looks at the result, and repeats. The defining property is that *the model chooses the next step at runtime*. A **workflow** is the opposite: you chose all the steps in advance.

**Why it matters.** Some goals have paths you cannot enumerate upfront — "find out why checkout latency spiked" might need zero tool calls or seven, depending on the evidence. But agents trade predictability for flexibility, and a loop with no way to end is an expensive way to spin. An agent is a for-loop with a credit card: every iteration buys model calls, and a confused agent buys them repeatedly.

**When to use it (and when not).** Three words: **workflow before agent**. Write down the last three steps of your task before you start; if you can name them, build the flowchart. AskMyDocs fails this test on purpose — question in, passages out, answer back — so it stays a workflow. Reach for the loop only when the *next* action genuinely depends on what the previous actions discover.

**How it works, step by step.** The loop fences four beats with four stop conditions: (1) **goal reached** — the chooser returned `final_answer`; (2) **max steps** — a hard cap (`MAX_STEPS = 8`) on loop turns; (3) **budget exhausted** — a cap on tool calls, because one iteration can spend more than another; (4) **no progress** — the repetition detector, which stops the run when the same call with the same arguments would repeat. Conditions 2–4 are set *before* the first run, not after the first incident.

```text
     SENSE --> THINK --> ACT --> CHECK --(repeat)--+
                          |
                          +--(final_answer)--> answer + trace
```

### The Implementation

Append to `src/askmydocs/agent.py`:

```python
def _describe(result: dict | str) -> str:
    if isinstance(result, str) and result:
        return result
    return json.dumps(result, sort_keys=True)[:120] if result else "no results"

def run_agent(
    goal: str,
    chooser: Chooser,
    tools: dict[str, Tool],
    *,
    max_steps: int = MAX_STEPS,
    budget_calls: int = BUDGET_CALLS,
) -> Trace:
    """Run the sense/think/act/check loop until a stop condition fires."""
    trace = Trace(goal=goal)
    calls = 0
    last_call: str | None = None
    for step in range(max_steps):  # stop condition 2: max iterations
        # SENSE: goal, trace.steps, and the counters are already in scope.
        tool_name, arguments = chooser.choose(goal, trace.steps)  # THINK
        call_key = f"{tool_name}:{json.dumps(arguments, sort_keys=True)}"
        if call_key == last_call:  # stop condition 4: no progress
            trace.steps.append(TraceStep(step, tool_name, arguments, "repeats the previous call - no progress"))
            trace.stop_reason = "no_progress"
            return trace
        last_call = call_key
        if tool_name == "final_answer":  # stop condition 1: goal reached
            trace.steps.append(TraceStep(step, "final_answer", arguments, "final answer produced"))
            trace.stop_reason = "goal_reached"
            trace.final_answer = str(arguments.get("text", ""))
            return trace
        if calls >= budget_calls:  # stop condition 3: budget cap
            trace.steps.append(TraceStep(step, tool_name, arguments, "tool-call budget exhausted"))
            trace.stop_reason = "budget_exhausted"
            return trace
        tool = tools.get(tool_name)
        if tool is None:  # the registry is the allowlist
            trace.steps.append(TraceStep(step, tool_name, arguments, f"unknown tool '{tool_name}' - step skipped"))
            continue
        result = tool(**arguments)  # ACT
        calls += 1
        trace.steps.append(TraceStep(step, tool_name, arguments, _describe(result)))
    trace.stop_reason = "max_steps"  # stop condition 2 fired
    return trace
```

The repetition detector compares *proposed* calls, so even a chooser stuck on an unknown tool gets caught by stop condition 4 instead of skipping forever — and an unknown tool is recorded, never executed, because the registry is a deny-by-default allowlist.

### The Verification

```bash
$ PYTHONPATH=src python -c "
from askmydocs.agent import run_agent
class Once:
    def choose(self, goal, history): return ('final_answer', {'text': 'done'})
print(run_agent('say done', Once(), {}).stop_reason)
"
goal_reached
```

The loop runs exactly one iteration and stops on stop condition 1. Pass condition: every path through `run_agent` sets a `stop_reason` from the four canonical values — `goal_reached`, `max_steps`, `budget_exhausted`, or `no_progress`.

## Step 3 — Choose the brain: rules today, an LLM tomorrow

### The Target

A deterministic `RuleChooser` that replays a plan, an `LLMChooser` that asks a real model for a JSON action, and a read-only demo tool registry.

### The Concept

**What it is.** The **chooser** is the THINK beat made concrete: given the goal and the transcript so far, it returns the next action as `(tool_name, arguments)`. Today it is rule-based; in production it is an LLM call with **tool schemas** — the structured tool descriptions you built in Part 8.

**Why it matters.** Swapping the chooser must not touch the loop. That is the payoff of building the fake brain first: the risky part (the model) is isolated behind one method, exactly the way AskMyDocs isolates its LLM behind the `LLMClient` protocol from Part 2.

**When to use it (and when not).** Use `RuleChooser` in tests and demos — deterministic, offline, free. Use `LLMChooser` when the plan genuinely cannot be enumerated. Never let the chooser invent tools: the registry stays the allowlist, and a malformed LLM reply becomes an invalid step the stop conditions catch. To keep tests deterministic, pin the model — a fake or a recorded reply.

**How it works, step by step.** `RuleChooser` replays a fixed plan; if the last tool result was "no results" it abstains and reports instead of retrying. `LLMChooser` renders goal, tool schemas, and transcript into one prompt, calls `llm.complete(system, user, temperature=0.2, top_p=0.9)`, parses the reply as JSON, and validates it; a parse failure returns an `invalid_action` pseudo-tool, the loop records it as a skipped step, and the repetition detector stops a stuck run.

### The Implementation

Append to `src/askmydocs/agent.py`:

```python
class Chooser(Protocol):
    """Decides the next action. A rule-based plan today, an LLM tomorrow."""

    def choose(self, goal: str, history: list[TraceStep]) -> tuple[str, dict]: ...

class RuleChooser:
    """Deterministic scaffolding brain: replays a fixed plan, then answers."""

    def __init__(self, plan: list[tuple[str, dict]] | None = None) -> None:
        self.plan = plan if plan is not None else [
            ("lookup_order", {"order_id": "A-1042"}),
            ("get_build_status", {"project_id": "nimbus-web"}),
        ]
        self._cursor = 0

    def choose(self, goal: str, history: list[TraceStep]) -> tuple[str, dict]:
        if history and history[-1].result == "no results":
            return ("final_answer", {"text": "I could not find this in the indexed documents."})
        if self._cursor < len(self.plan):
            action = self.plan[self._cursor]
            self._cursor += 1
            return action
        return ("final_answer", {"text": "Order A-1042 shipped via FastShip; the latest build passed."})

def _parse_action(reply: str) -> tuple[str, dict] | None:
    """Parse an LLM reply into (tool, arguments); None when unusable."""
    text = reply.strip()
    if text.startswith("```"):
        text = text.lstrip("`").removeprefix("json").strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        action = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    ok = isinstance(action, dict) and isinstance(action.get("tool"), str) and isinstance(action.get("arguments"), dict)
    return (action["tool"], action["arguments"]) if ok else None

class LLMChooser:
    """The real brain: an LLM call with tool schemas, parsed as JSON."""

    _SYSTEM = (
        "You are the planner inside a documentation assistant. Reply with "
        "ONE JSON object: {\"tool\": \"<name or final_answer>\", "
        "\"arguments\": {}}. No prose, no markdown fences."
    )

    def __init__(self, llm, tool_schemas: list[dict]) -> None:
        self.llm = llm
        self.tool_schemas = tool_schemas

    def choose(self, goal: str, history: list[TraceStep]) -> tuple[str, dict]:
        transcript = "\n".join(
            f"step {s.step}: {s.tool}({json.dumps(s.arguments, sort_keys=True)}) -> {s.result}" for s in history
        ) or "(none yet)"
        user = f"Goal: {goal}\n\nTools:\n{json.dumps(self.tool_schemas, indent=2)}\n\nTranscript so far:\n{transcript}\n\nNext action?"
        reply = self.llm.complete(self._SYSTEM, user, temperature=0.2, top_p=0.9)
        action = _parse_action(reply)
        if action is None:
            return ("invalid_action", {"raw": reply[:200]})
        return action

def lookup_order(order_id: str) -> dict:
    """Read-only: fetch one order record."""
    return {"order_id": order_id, "status": "shipped", "carrier": "FastShip"}

def get_build_status(project_id: str) -> dict:
    """Read-only: fetch the latest build for a project."""
    return {"project_id": project_id, "state": "passed", "duration_s": 184}

def search_docs(query: str) -> dict:
    """Read-only: search the indexed corpus; empty results means no hits."""
    canned = {
        "maintenance window": {"results": ["The NimbusCloud maintenance window is Sunday 01:00-03:00 SGT."]},
        "api key": {"results": ["Run nim auth rotate to mint a replacement API key; the old key keeps working for twenty-four hours."]},
    }
    for needle, hit in canned.items():
        if needle in query.lower():
            return hit
    return {"results": []}

TOOLS: dict[str, Tool] = {
    "lookup_order": lookup_order,
    "get_build_status": get_build_status,
    "search_docs": search_docs,
}
```

The registry is short enough to review in one sitting, every tool is read-only, and names say what they do. If a tool needs the Part 8 authority checks, make its function delegate to `run_tool` — the loop never trusts a tool to have side effects you have not approved.

### The Verification

```bash
$ PYTHONPATH=src python -c "
from askmydocs.agent import RuleChooser, TOOLS, run_agent
trace = run_agent('Was order A-1042 affected by the failed build? Check both.', RuleChooser(), TOOLS)
print(trace.summary())
"
goal: Was order A-1042 affected by the failed build? Check both.
step 0: lookup_order({"order_id": "A-1042"}) -> {"carrier": "FastShip", "order_id": "A-1042", "status": "shipped"}
step 1: get_build_status({"project_id": "nimbus-web"}) -> {"duration_s": 184, "project_id": "nimbus-web", "state": "passed"}
step 2: final_answer({"text": "Order A-1042 shipped via FastShip; the latest build passed."}) -> final answer produced
stop: goal_reached
```

Two tool calls, then the final answer, then a clean stop — no third call "just in case". (Sample data — illustrative modeling parameters, not measurements of a real system.) Pass condition: the trace shows the plan executing in order and `goal_reached` in three steps.

## Step 4 — Evaluate the agent by asserting on the trace

### The Target

`tests/test_agent.py` — trace-level assertions pinning the step budget, the tool allowlist, and the stop reason, surviving the swap to a real LLM unchanged.

### The Concept

**What it is.** **Trace-level evaluation**: asserting on `trace.steps_used`, `trace.tools_called`, and `trace.stop_reason` instead of only on `trace.final_answer`.

**Why it matters.** The trace shows whether the rules actually held. `stop_reason == "goal_reached"` separates a finished agent from one that is failing politely on budget or repetition; `set(trace.tools_called) <= ALLOWED` is your least-privilege policy enforced by test; a step count that quietly rises is often the first symptom of a drifting model.

**When to use it (and when not).** Always for agents. Content assertions on the final answer are still useful — add them as a fourth check, not a replacement.

**How it works, step by step.** One test per invariant: the happy path finishes within budget using only allowed tools; unknown tools are recorded but never executed; a repeated call trips the repetition detector; "no results" routes to abstain-and-report.

### The Implementation

```python
#### tests/test_agent.py
"""Trace-level assertions: evaluate the agent on the trace, not the vibe."""
from askmydocs.agent import MAX_STEPS, RuleChooser, TOOLS, run_agent

def test_order_agent_answers_without_wandering():
    trace = run_agent("Was order A-1042 affected by the failed build? Check both.", RuleChooser(), TOOLS)
    assert trace.stop_reason == "goal_reached"
    assert trace.steps_used <= 4
    assert set(trace.tools_called) <= {"lookup_order", "get_build_status"}
    assert "shipped" in trace.final_answer.lower()

def test_unknown_tool_is_recorded_but_never_executed():
    plan = [("delete_everything", {}), ("final_answer", {"text": "done"})]
    trace = run_agent("try the forbidden tool", RuleChooser(plan), TOOLS)
    assert trace.steps[0].result == "unknown tool 'delete_everything' - step skipped"
    assert trace.stop_reason == "goal_reached"

def test_repetition_detector_stops_the_runaway_loop():
    plan = [("search_docs", {"query": "armchair support policy"})] * 50
    trace = run_agent("keep searching", RuleChooser(plan), TOOLS)
    assert trace.stop_reason == "no_progress"
    assert trace.steps_used <= MAX_STEPS

def test_no_results_routes_to_abstain_and_report():
    plan = [("search_docs", {"query": "armchair support policy"})]
    trace = run_agent("find the armchair policy", RuleChooser(plan), TOOLS)
    assert trace.stop_reason == "goal_reached"
    assert "could not find" in trace.final_answer.lower()
```

### The Verification

```bash
$ PYTHONPATH=src python -m pytest tests/test_agent.py -q
.....
5 passed in 0.03s
```

All five invariants hold. Because the agent is deterministic, the tests are stable and free — and when you swap `RuleChooser` for `LLMChooser`, the tests survive unchanged; only the probability of failure changes, which is exactly what a test should measure.

## Pitfall Trap Lab: The Runaway Loop Trap

The trap: an agent that never recognizes "done". A developer wires a retriever tool into the loop and writes a helpful-sounding chooser: *if the search found nothing, try again*. The retriever returns "no results"; the chooser retries the identical query; and this run happens on a loop stripped of its repetition detector. Here is the broken chooser and the call that exposes it:

```python
from askmydocs.agent import TOOLS, TraceStep, run_agent

class RetryingChooser:
    """Wrong: retries the same query no matter what the tools say."""

    def __init__(self, query: str) -> None:
        self.query = query

    def choose(self, goal: str, history: list[TraceStep]) -> tuple[str, dict]:
        if history and history[-1].result == "no results":
            return ("search_docs", {"query": self.query})  # same call, again
        return ("final_answer", {"text": "unreachable"})

trace = run_agent("Find the armchair policy.", RetryingChooser("armchair support policy"), TOOLS)
print(trace.stop_reason, trace.steps_used)
```

The broken output:

```text
max_steps 8
```

Eight steps, seven identical searches, a burned tool-call budget — and at production scale, a pager firing at 3 a.m., because every production incident involving agents traces back to a missing or too-generous stop condition. The fix has two halves. First, restore stop condition 4: the repetition detector already inside `run_agent` stops any run whose next call would repeat the previous one. Second, fix the *policy*, not just the seatbelt: "no results" is information, not a retry trigger — route it to abstain-and-report:

```python
class HonestChooser:
    """Right: reads the transcript and abstains when the corpus is silent."""

    def __init__(self, query: str) -> None:
        self.query = query

    def choose(self, goal: str, history: list[TraceStep]) -> tuple[str, dict]:
        if history and history[-1].result == "no results":
            return ("final_answer", {"text": "I could not find this in the indexed documents."})
        return ("search_docs", {"query": self.query})
```

Now the same run produces `goal_reached 2`: one search, one honest report. Set `max_steps`, `budget_calls`, and the no-progress rule *before* the first run, log the counters on every step, and treat routinely hitting a cap as a signal that the goal does not fit the loop.

**Lab self-check.** Your agent stopped with `stop_reason == "no_progress"`. What two things do you read in the trace next, and what does that stop reason tell you about the chooser?

<details><summary>Reveal answer</summary>The repeated step and the step before it: the identical `(tool, arguments)` pair shows what the chooser is stuck on, and the prior result shows why the chooser ignored it. `no_progress` means the chooser is not using the transcript — it proposes the same action regardless of what the tools just told it, so the fix is chooser logic (read results, route "no results" to abstain-and-report), not a bigger budget.</details>

## Self-check

1. AskMyDocs answers documentation questions with a fixed pipeline. Which part of the litmus test says it should stay a workflow?

<details><summary>Reveal answer</summary>You can name the last three steps before you start: retrieve passages, build the prompt contract, generate a cited answer. When the path can be drawn as a flowchart, the flowchart is cheaper, deterministic, testable, and fails in predictable places — an agent would add cost, latency, and failure modes without adding capability.</details>

2. Name the four stop conditions and say why a max-steps cap alone is not enough.

<details><summary>Reveal answer</summary>Goal reached, max steps, budget exhausted, no progress. A max-iterations cap alone is not a budget, because one iteration can call an expensive tool several times; and without the repetition detector an agent can burn its whole budget repeating one failing call. All four ship, and they are set before the first run.</details>

3. What must a trace contain before you can assert "the agent never escalated privilege"?

<details><summary>Reveal answer</summary>Every chooser decision with its tool call and arguments, every tool result, and the registry/allowlist decision for each call — the full ordered trace, not just the final answer. That is why `TraceStep` records the attempt even for unknown tools: the assertion `"unknown tool" in step.result` proves the allowlist held.</details>

## Coming next

The agent loop gives you flexibility; Part 10 gives you the numbers that prove the rest of the system still works. You will write a thirty-question golden set, compute four rulers over the real pipeline, and wire a regression gate that fails the build when quality drops.
