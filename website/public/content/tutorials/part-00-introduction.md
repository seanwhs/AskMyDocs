> **Status:** Completed: nothing yet — start here · **Active:** Part 0 — Introduction & Workspace Setup · **Next:** Part 1 — What Is AI Engineering, Really?

## What this part covers

By the end of this part you will have:

- A working Python 3.12 environment, isolated in its own virtual environment, with NumPy installed and ready.
- The full map of what you are about to build: AskMyDocs, a documentation assistant that answers questions about a set of documents, cites the passages it used, admits when it does not know, and defends itself against hostile input.
- The reading rhythm used by every part of this series: The Target, The Concept, The Implementation, The Verification.
- A reading path choice (Applied, Analytical, or Deep-Dive) that matches how deep you want to go.
- An honest understanding of what counts as sample data in this book, and how to track your progress through the thirteen parts.

| Track | Prerequisites | Est. time | Files you create | You can now |
| --- | --- | --- | --- | --- |
| Foundations | Comfort in a terminal; literacy in any programming language | 20-30 min | None yet — you set up the environment only | Run Python 3.12 in an isolated environment with NumPy available |

**What you build.** Nothing with a name yet — this part is the workbench, not the workpiece. But the workbench matters: every later part assumes a clean Python 3.12 environment with NumPy, and every later part verifies itself with commands you first run here. AskMyDocs itself is a small, real product. It ingests fifteen markdown documents about a fictional cloud platform called NimbusCloud, cuts them into retrievable chunks, embeds them, answers questions grounded in what it retrieved, cites its sources, abstains when the evidence is missing, and reports its own timings. You will build every layer of it, one verified brick at a time.

**The full picture.** Here is the architecture of the finished system. Do not worry about understanding every box yet — the point of Part 0 is to have the map in your pocket before the journey starts. Arrows show the path one question travels from left to right.

```text
            AskMyDocs — one question's path through the system

 question --> [ guardrails ] --> [ embedder ] --> [ vector store ]
                     |                               |
              validate/redact                  cosine top-k
              scan/sanitize                    (SQLite + NumPy)
                     |                               |
                     |                        [ retriever ]
                     |                               |
                     |                        [ prompt contract ]
                     |                    system prompt + passages
                     |                               |
                     |                            [ LLM ]
                     |                      MockLLM (offline) or
                     |                      OpenAI-compatible API
                     |                               |
                     +------------------- [ airlock ] ----> response
                                        citations checked,
                                        abstain if ungrounded,
                                        timings attached
```

**The roadmap.** Thirteen parts, four tracks. Each part builds one layer and verifies it before the next begins.

| Track | Parts | Modules | What you build there |
| --- | --- | --- | --- |
| Foundations | 1-4 | m01-m04 | The mental model: the discipline, the LLM, the prompt contract, the context budget |
| The RAG Pipeline | 5-7 | m05-m07 | Ingestion, embeddings and vector search, the assembled request path |
| Beyond Plain RAG | 8-9 | m08-m09 | Structured outputs, tool calling, agents in a loop |
| Production | 10-12 | m10-m12 | Evaluation gates, guardrails and AI security, shipping |

**Who this book is for.** Smart, curious beginners who are comfortable in a terminal and literate in at least one programming language — people who have used an AI assistant but never built with one. You do not need machine learning mathematics. You do need patience for verification: this book's central habit is proving, with commands and numbers, that each brick actually works before stacking the next one on it.

**The four-step rhythm.** Every implementation step in this series uses the same four beats, and once you internalize them you can read any part quickly. *The Target* states, in one or two sentences, the concrete artifact the step produces — a file, a command result, a passing check. *The Concept* explains the idea using the Four-Question Framework: **What it is. / Why it matters. / When to use it (and when not). / How it works, step by step.** Jargon is defined on first use, always. *The Implementation* shows complete, runnable code — no fragments, no "left as an exercise" — followed by the exact shell commands to run. *The Verification* shows the exact command, its expected output, and a sentence stating what a pass looks like. Read the rhythm as a contract: if a verification fails, stop and fix before moving on. That habit, more than any single technique, is what separates people who ship AI systems from people who demo them.

**Three reading paths.** Each part serves three depths. *Applied* means: follow the build — read the What/Why/When/How blocks, run the lab, ship the artifact, move on. *Analytical* adds the trade-off tables, the metrics and the worked numbers behind each decision. *Deep-Dive* adds failure-mode derivations, source-code walkthroughs and adversarial edge cases. Choose one path per pass and stick to it; you can always re-read a part on a deeper setting. The rigor toggle exists because a beginner trying to absorb everything at once usually absorbs nothing — depth is a setting, not a virtue.

**About the sample data.** NimbusCloud, the fifteen document corpus, all query, latency and cost figures, and every golden-set result in this series are illustrative sample data invented for teaching. They are not measurements of any real product, vendor or agency, and nothing here is policy advice. Wherever results are shown in the parts that follow, remember: you are looking at modeling parameters chosen to make the lesson legible, not benchmarks of a real system. (Sample data — illustrative modeling parameters, not measurements of a real system.)

**Tracking your progress.** Each part ends with a Self-check of three questions whose answers are revealed on demand, and the companion website tracks which parts you have completed and which checks you last passed. Use it: the series is cumulative, and the fastest way to get stuck in Part 7 is to have skipped a verification in Part 3. The mastery tracker is also honest about partial progress — a part is not done until its self-check is done, no matter how far you read.

## Step 1 — Verify your Python

### The Target

A terminal session where `python3.12 --version` prints a 3.12 version, proving the interpreter this series is built against is available on your machine.

### The Concept

**What it is.** Python 3.12 is the language version this series is written and tested against. A virtual environment is a private copy of a Python interpreter plus its own package directory, so what you install for this project cannot collide with — or be broken by — anything else on your machine.

**Why it matters.** AI engineering moves fast enough that library versions matter: code written for one Python version can fail on another in confusing ways. Pinning one interpreter for the whole book means every command you run matches the expected output exactly, which is what makes the Verification sections trustworthy. "It worked on my machine" is only a useful sentence if "my machine" is precisely described.

**When to use it (and when not).** Use a dedicated environment for every serious project — it is cheap insurance. Skip it only for throwaway one-liners you will never reuse. If your operating system ships Python 3.12 already, you will still want the isolation; system Python belongs to the system, not to you.

**How it works, step by step.** First check that a 3.12 interpreter exists. If it does not, install one: official installers at python.org cover Windows and macOS, and on Linux your package manager or `pyenv` handles it. The exact minor version (3.12.4, 3.12.7, and so on) does not matter — any 3.12.x works. Later parts never rely on features newer than 3.12.

### The Implementation

Run this in your terminal:

```bash
python3.12 --version
```

If the command is not found, install Python 3.12 first (python.org downloads for Windows and macOS; on Debian or Ubuntu, `sudo apt-get install python3.12` or build from source; on other distributions, use your package manager). Then also check the package installer that comes with it:

```bash
python3.12 -m pip --version
```

### The Verification

```text
$ python3.12 --version
Python 3.12.7
$ python3.12 -m pip --version
pip 24.2 from /usr/lib/python3.12/site-packages/pip (python 3.12)
```

Pass condition: the first command prints a version beginning with `Python 3.12.` (any 3.12.x is fine) and the second prints a pip version bound to a python 3.12 path. If either fails, fix the installation before Part 1.

## Step 2 — Create the workspace and virtual environment

### The Target

A project folder containing a `.venv` virtual environment with NumPy installed, and pytest optionally available for the test files later parts create.

### The Concept

**What it is.** A virtual environment is the standard Python mechanism for giving each project its own interpreter and package set. NumPy is the numerical library this series uses for embeddings and vector math from Part 6 onward; pytest is the test runner the prompt-contract tests in Part 3 can optionally use.

**Why it matters.** The whole series is FOSS-only — Python's standard library plus NumPy (and FastAPI plus uvicorn only in the final service step), with no paid APIs and no closed-source SDKs. That constraint is deliberate: every part of AskMyDocs runs offline, with no network, no keys and no billing. Installing just these two packages up front means no part will ever surprise you with a dependency wall mid-build.

**When to use it (and when not).** Always use a virtual environment for a book-length project. Do not install project packages into system Python — the system belongs to the operating system, and upgrading a system package can break tools you did not know depended on it.

**How it works, step by step.** Create a folder named `project` (this name matches the canonical layout used in every part). Inside it, run `python -m venv .venv`, which creates a `.venv` directory containing a private interpreter. Activate it so your shell uses that interpreter by default. Then install NumPy with its own pip, which guarantees the package lands inside `.venv` rather than in system site-packages. Pytest is optional but recommended: Part 3 shows a real test file, and pytest's failure messages are excellent teaching tools.

### The Implementation

Create the project folder and enter it:

```bash
mkdir project
cd project
```

Create and activate the virtual environment:

```bash
python3.12 -m venv .venv
. .venv/bin/activate
```

On Windows with PowerShell, activate with `.venv\Scripts\Activate.ps1` instead. Once activated, your prompt shows `(.venv)`, and `python` now means the private 3.12 interpreter. Install the dependencies:

```bash
python -m pip install numpy
python -m pip install pytest
```

Pytest is optional — every part's default verification path uses only the standard library and NumPy — but install it if you can. Confirm the environment is live:

```bash
python --version
```

### The Verification

```text
$ . .venv/bin/activate
(.venv) $ python --version
Python 3.12.7
(.venv) $ python -m pip list
Package           Version
----------------- -------
iniconfig         2.0.0
numpy             2.3.4
packaging         24.2
pip               24.2
pluggy            1.5.0
pytest            8.3.4
```

Pass condition: `python --version` inside the activated environment prints 3.12.x, and `pip list` shows numpy (and pytest if you chose to install it). Exact version numbers will differ from the sample block; what matters is the packages are present inside `.venv`.

## Step 3 — Smoke-test the environment

### The Target

Two commands that prove the interpreter can import NumPy and compute with it, and that the shell alias you will use in every later part is understood.

### The Concept

**What it is.** A smoke test is a deliberately tiny check that answers one question: does the machinery turn on? For this series that means three things — Python runs, NumPy imports and computes, and the `PYTHONPATH=src` pattern that every later command relies on is understood by your shell.

**Why it matters.** Every Verification section from Part 1 onward runs commands shaped like `PYTHONPATH=src python -m askmydocs.selfcheck`. The `PYTHONPATH=src` prefix temporarily adds a `src` folder to Python's import path, so code that says `from askmydocs.models import Chunk` works without any packaging or installation step. Proving the pattern works now — before there is code — removes an entire class of "ModuleNotFoundError" mysteries later.

**When to use it (and when not).** Smoke-test after any environment change: new machine, new Python, new dependency. Do not smoke-test as a substitute for real verification — it proves the lights turn on, not that the house stands.

**How it works, step by step.** First, import NumPy and compute something trivially, so the import and the math are both exercised. Second, exercise the `PYTHONPATH` mechanism itself: point it at a folder that does not exist yet and confirm the error message is the familiar one, so you recognize it on sight later. Third, confirm `python` inside the activated environment is the 3.12 interpreter you verified in Step 1.

### The Implementation

Inside the activated environment, run the NumPy smoke test:

```bash
python -c "import numpy; print('numpy', numpy.__version__, 'mean:', float(numpy.mean([2, 4, 9])))"
```

Then rehearse the `PYTHONPATH=src` pattern that every later part uses (the `src` folder does not exist yet — the error is the expected result):

```bash
PYTHONPATH=src python -c "import askmydocs"
```

If you prefer to set it once per shell session instead of per command, export it (every later command works either way; the per-command form is what this book shows):

```bash
export PYTHONPATH=src
```

### The Verification

```text
$ python -c "import numpy; print('numpy', numpy.__version__, 'mean:', float(numpy.mean([2, 4, 9])))"
numpy 2.3.4 mean: 5.0
$ PYTHONPATH=src python -c "import askmydocs"
Traceback (most recent call last):
  ...
ModuleNotFoundError: No module named 'askmydocs'
```

Pass condition: the first command prints a numpy version and `mean: 5.0` — the mean of 2, 4 and 9 is 5. The second command failing with `ModuleNotFoundError: No module named 'askmydocs'` is a pass, not a failure: it proves the pattern works and tells you exactly which error to expect if you ever forget the prefix. From Part 1 onward, `askmydocs` will exist and the same command will succeed.

## Pitfall Trap Lab: The Wrong-Python Trap

The named trap: **the environment looks fine but every command ran a different interpreter than you thought.**

The reproducible scenario. A reader skips the activation step, installs NumPy with the system `pip`, and starts Part 1. Their terminal looks like this:

```bash
$ python -m pip install numpy
Successfully installed numpy-2.3.4
$ python -c "import numpy; print(numpy.__version__)"
2.3.4
```

Everything works — until they open a new terminal the next day. The virtual environment is not activated in a fresh shell, `python` silently resolves to the system interpreter again, and suddenly:

```text
$ python -c "import numpy; print(numpy.__version__)"
Traceback (most recent call last):
  ...
ModuleNotFoundError: No module named 'numpy'
```

The package is installed; the interpreter they are talking to changed. Worse, the silent version: their system Python is 3.9, so some Part 6 code that uses modern type hints fails with a syntax error that looks like a bug in the book.

The corrective derivation. The failure has two roots. First, `python` is an alias that resolves differently depending on which environment is active; without activation it points at the system interpreter, which never received the install. Second, `pip install` and `python` can disagree about which environment they target — installing into one interpreter and running another is the classic split-brain. The fix is mechanical, not clever: always activate first, and when it matters, call pip through the interpreter itself — `python -m pip install ...` — so the installer and the interpreter are provably the same program. A permanent guard is one line in your shell profile that makes un-activated project folders visibly suspicious, but the habit itself is the real fix: look for the `(.venv)` prefix before believing any output.

Corrected workflow:

```bash
$ . .venv/bin/activate
(.venv) $ python -m pip install numpy
(.venv) $ python -c "import numpy; print(numpy.__version__)"
2.3.4
```

Note both commands now run under the activated interpreter: `(.venv)` in the prompt is the visual proof.

Self-check question: your teammate says "the tests fail on my laptop but pass on yours." What are the first two things you should ask them to run, and why?

<details><summary>Reveal answer</summary>

Ask for `python --version` (inside their activated environment — check the prompt shows `(.venv)`) and `python -m pip list`. The first proves which interpreter actually ran the tests, the second proves which packages that interpreter can see. Nearly every "works on my machine" failure in a Python project is a split-brain: tests executed by a different interpreter or a different environment than the one the install went into. One command each, and the mystery usually ends.
</details>

## Self-check

1. Why does the series pin Python 3.12 and a virtual environment instead of using whatever Python your system ships?

<details><summary>Reveal answer</summary>

Because every Verification section shows exact commands and expected output, and both depend on the interpreter and package set being predictable. A pinned 3.12 in an isolated `.venv` means what runs on your machine matches what the book describes. System Python belongs to the operating system, changes without your consent, and mixes other projects' dependencies into yours.
</details>

2. What does `PYTHONPATH=src python -m askmydocs.selfcheck` actually do, piece by piece?

<details><summary>Reveal answer</summary>

`PYTHONPATH=src` is a per-command environment variable that adds the `src` folder to Python's module search path, so `import askmydocs` resolves to `src/askmydocs/` — no installation or packaging needed. `python -m askmydocs.selfcheck` runs the `selfcheck` module inside the `askmydocs` package as a script. Together: run the project's self-check, with the project's source folder on the import path, using the currently active interpreter.
</details>

3. In the four-step rhythm, why does every implementation step end with a Verification you must actually run, rather than a "trust me, it works"?

<details><summary>Reveal answer</summary>

Because AI systems fail silently and confidently — the failure modes you will meet from Part 2 onward look exactly like success until measured. Verifying each brick with a command and an expected output trains the reflex that later becomes AskMyDocs' own quality gates: the self-check in every part, the eval gate in Part 10, and CI in Part 12. The habit is the point; the specific commands are just where it starts.
</details>

## Coming next

Part 1 answers the question the whole series stands on — what AI engineering actually is, as distinct from machine learning research and prompt wizardry — and lays down the first two bricks of the project: the data model and the configuration file. Bring the activated environment; from here on, every part ends with a green self-check.

## Portal companion

Everything in this series now also runs **inside the companion website**: the Playground page (/playground) embeds a browser-native TypeScript port of this exact pipeline — same corpus, same chunker contracts, the same hashed-256-v1 embedder, the same THRESHOLDS — so you can watch retrieval, citations, honest abstention and the injection funnel work before you type a line of Python. The 3D Pipeline Defense game (/game) turns the request path into a two-phase simulation: build the eight stages, then defend them against query, poisoned-document and PII packets whose outcomes the embedded engine computes live. You can also upload your own documents (md, txt, code, csv, json, html, pdf, docx, pptx, xlsx — media files are stored for reference, not text-indexed) into the live session index and download four session reports (index & ingest, regression gate, Q&A log, security & funnel) as Markdown, JSON or CSV. The port is pinned by `cd website && npm test` (17 checks, gate enforced); sample data in all of this is illustrative modeling parameters.
