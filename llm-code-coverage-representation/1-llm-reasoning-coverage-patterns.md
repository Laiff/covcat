# Research: LLM Reasoning Patterns with Coverage-Annotated Code

```yaml
node:
  topic: LLM Reasoning Coverage Patterns
  goal: "Determine optimal prompting patterns, annotation formats, and task framings for coverage-aware code analysis"
  delta_s: 0.43
  zone: TRANSIT
  lambda: divergent
  insight: >-
    Task taxonomy drives annotation density requirements; inline co-located
    annotation outperforms all separate-context approaches, but failure modes
    are systematic and preventable through prompt scaffolding; the Format x Task
    matrix reveals six distinct optimal pairings
```

## Overview
**Tree**: llm-code-coverage-representation
**Research Depth**: 1/3
**Processing Date**: 2026-04-01
**Source**: fanin/llm-code-coverage-representation/1-HIGH-05-llm-reasoning-coverage-patterns.input
**Parent**: completed/trees/llm-code-coverage-representation/0-research-seed.md

---

## Depth 1: Foundational Understanding — The Coverage Reasoning Landscape

```yaml
node:
  topic: Coverage Reasoning Foundations
  goal: Establish empirical baseline from published research on LLM performance with coverage annotations
  delta_s: 0.35
  zone: SAFE/TRANSIT
  lambda: convergent
  insight: >-
    CoverUp, SymPrompt, and TestWeaver collectively prove that coverage
    annotation placement and format are not stylistic choices — they measurably
    determine test generation success rates by 26–100%
```

### 1.1 Why Coverage Reasoning Is Fundamentally Different from Code Reasoning

LLMs trained on static code representations face a structural challenge when asked to reason about dynamic program behavior. A study at FORGE 2024 (CodePilot) articulated this directly: "LLMs excel in understanding source code for tasks like code generation and completion, but exhibit weaknesses in predicting dynamic program behavior such as code coverage and runtime error detection." Coverage data bridges the static/dynamic gap by injecting ground-truth execution information — but only if presented in a form the LLM can reason against.

This gap matters because coverage-aware tasks are not natural extensions of code completion or code generation. They require the LLM to hold two representations simultaneously: the logical structure of code (what it does) and the execution record (what paths were actually exercised). The annotation format determines how much cognitive load this dual-representation imposes.

The challenge is precisely parallel to how TestWeaver characterizes its own problem statement: "LLMs are primarily trained on static code representations, lacking explicit runtime context or behavioral data. As a result, their ability to simulate execution, predict program states, or assess code coverage is inherently limited." Coverage annotation is the mechanism by which runtime context is injected into the static code representation. The quality of that injection directly determines the quality of LLM reasoning.

Four production-grade systems have empirically characterized this space:

**CoverUp** (Pizzorno and Berger, 2024): An iterative coverage-feedback test generation system. CoverUp's prompts embed coverage information directly, with uncovered lines tagged by number within the code excerpt. Their key finding: "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage." The annotation must be *co-located*, not prefixed. CoverUp achieves 82% median per-module line coverage using GPT-4o, versus 47% for prior baselines — a 1.7x improvement attributable substantially to the co-location technique. Their ablation studies show removing coverage information entirely causes only 1–2% direct coverage loss but produces 50% more functions than needed, revealing that annotation's primary role is *focus* — eliminating the exploration of already-covered paths. The iterative dialogue mechanism (continuing the conversation when tests fail or lack coverage) is responsible for approximately 40% of CoverUp's successful test generation, confirming that a single prompt is rarely sufficient for complex coverage tasks.

**SymPrompt** (Code-Aware Prompting, FSE 2024): Takes a symbolic-execution-inspired approach, presenting execution path constraints as structural prompts. Rather than marking lines as covered or uncovered, SymPrompt presents the LLM with specific path constraints ("this branch requires x > 0 AND y != null") and asks for one test per path. Coverage improves 26% for CodeGen2 and 2x for GPT-4. The key insight: decomposing the coverage problem into per-path sub-problems reduces the LLM's cognitive load from "cover everything" to "cover this one condition." However, SymPrompt's ablations revealed a key limitation: even with explicit path constraints, only 60% of GPT-generated tests actually followed the specified paths, indicating that path constraint prompting alone is insufficient for reliable path targeting.

**TestWeaver** (ICSE 2026, submitted 2025): The most annotation-sophisticated system. Uses backward slicing from uncovered target lines to reduce code context by 69–78%, then adds execution inline annotations in the format `# (k) var1 = v1; var2 = v2; ...` encoding concrete variable states at each statement. Coverage improvement: 7–12% beyond alternatives. Critically, removing execution in-lines degrades performance by 5–6%, confirming that execution-state annotations have measurable independent value above plain coverage markers. In complex modules (550+ lines, cyclomatic complexity over 350), execution inline annotations specifically prevent coverage plateau — the phenomenon where test generation stops improving coverage despite additional prompting because the LLM cannot reason about how to reach deeply nested paths.

**Eliminating Covered Code** (arXiv 2602.21997): The complementary approach — instead of annotating what is uncovered, remove all covered code from the prompt. Uses CFG-based bidirectional BFS to identify the minimal code slice containing each uncovered line and its dependencies. Achieves 42.21% average line coverage vs. 32.72% for TELPA and 24.98% for ChatUniTest. This provides a performance floor comparison for annotation approaches: selective elimination outperforms baseline but underperforms inline annotation on complex functions. Its identified failure modes (LLM output instability, triple-backtick injection, pass rate/coverage disconnect) are important warnings for any approach that modifies the code structure before presenting it to an LLM.

### 1.2 The Empirical Performance Hierarchy

Ranking annotation approaches by observed test generation quality in published evaluations:

| Approach | Coverage Result | Key Mechanism |
|---|---|---|
| CoverUp inline tagging + iterative chat | 82% median line+branch (GPT-4o) | Co-located line tags + feedback loop |
| TestWeaver backward slice + execution in-lines | 7–12% above alternatives | Dependency-focused context + state annotations |
| SymPrompt path-constraint prompting | 2x over baseline (GPT-4) | Per-path decomposition |
| CFG-based covered code elimination | 42.21% line coverage | Minimal uncovered slices |
| Baseline (no coverage context) | ~40–47% | Plain code + test request |

The hierarchy reveals a consistent pattern: the closer coverage information is co-located with the code it describes, and the more execution-state context is provided, the better the LLM reasons about what to test. Importantly, this hierarchy holds specifically for test generation. Other coverage tasks (planning, risk assessment, dead code identification) have different optimal approaches because they do not require the LLM to simulate execution — they require it to reason about coverage patterns at a higher level of abstraction.

### 1.3 The CoverUp Iterative Dialogue as a Template

CoverUp's dialogue structure deserves detailed attention because it reveals how coverage annotation interacts with multi-turn LLM conversation. The system's three-turn success breakdown — 60.3% from initial prompts, 27.2% from second prompts, 12.4% from third prompts — shows that coverage-guided reasoning benefits from iteration in a way that simple code analysis does not.

The reason is structural: an LLM generating a test for an uncovered path makes a prediction about what inputs will reach that path. Coverage feedback (test failed to reach target line) provides ground-truth correction of that prediction. Each iteration incorporates this feedback as new evidence, allowing the LLM to update its execution model.

This suggests a general pattern for coverage-guided prompting: **treat coverage-aware tasks as hypothesis-test cycles rather than single-shot queries**. The initial prompt forms a hypothesis ("this test should cover line 42"). The execution result tests that hypothesis. Subsequent prompts update the hypothesis based on test outcomes.

For practitioners who cannot support iterative dialogues (e.g., single-shot API calls), this pattern implies that the initial prompt should explicitly reason through the hypothesis rather than simply generating a test: "Before generating the test, reason through: (1) what execution path reaches line 42, (2) what input values trigger each condition on that path, (3) now generate the test."

---

## Depth 2: Expanded Connections — Task Taxonomy and Format-Task Matrix

```yaml
node:
  topic: Coverage Task Taxonomy and Format Matching
  goal: Map the seven primary coverage-aware tasks to their optimal annotation formats and prompting patterns
  delta_s: 0.44
  zone: TRANSIT
  lambda: divergent
  insight: >-
    Each of the seven coverage tasks has a distinct optimal annotation density —
    gap detection needs exhaustive uncovered markers, risk assessment needs hit
    counts, dead code needs function-level coverage flags; one format does not
    serve all tasks
```

### 2.1 The Seven-Task Coverage Taxonomy

Coverage-aware LLM analysis breaks down into seven distinct task types, each with different information requirements. The key research finding (from SymPrompt, CoverUp, and code review literature) is that **tasks have fundamentally different information appetites** — providing too much coverage detail for a simple task wastes context budget and degrades reasoning, while providing too little for a complex task starves the LLM of necessary signal.

**Task 1: Gap Detection**

*Definition*: Identify which code paths lack test coverage.

*Optimal annotation density*: HIGH. Every uncovered line needs explicit marking. Branch partial coverage requires branch-level annotation. The LLM's job is enumeration — it needs to see the full map of gaps.

*Optimal format*: Format B (Compact Coverage Prefix with semantic codes like `[---]` for uncovered, `[B:1/2]` for partial branch) combined with a function-level coverage summary header. CoverUp's line-tagging approach confirms that coverage markers must be inline with code, not in a separate list.

*Prompting pattern*: Direct task framing with role-based persona:
```
SYSTEM: You are an expert software quality engineer. Analyze the coverage-annotated
source code below. Lines marked [---] were not executed during testing. Lines marked
[B:x/y] had only x of y branches taken. Unmarked lines are covered.

USER: Identify all untested paths in this function. For each gap:
1. Quote the exact uncovered line(s)
2. Describe the execution condition that would reach this path
3. Classify the gap severity (dead code / missing edge case / missing error path /
   missing main path)
```

*Why this works*: Forces structured enumeration. The numbered list prevents the LLM from generating vague "improve coverage" output and requires path-by-path analysis.

**Task 2: Test Generation**

*Definition*: Generate test cases that cover specific uncovered paths.

*Optimal annotation density*: MEDIUM-HIGH. Requires uncovered line markers AND execution state context (variable values at key decision points). Raw line numbers without execution state produce tests that fail to reach target paths (the SymPrompt finding: 60% of GPT-generated tests failed to follow specified paths without constraint context).

*Optimal format*: TestWeaver-style: backward-sliced code showing only the path to the uncovered line, with inline execution-state annotations `# (k) var = val` on key statements.

*Prompting pattern*: Per-path decomposition (SymPrompt pattern):
```
SYSTEM: You are a test-driven development expert working in Python with pytest.

USER: The following code segment has not been covered by tests. The inline comments
show variable states along the nearest covered execution path.

[CODE WITH EXECUTION INLINE ANNOTATIONS]

Target uncovered line: {line_number}
Condition required: {path_constraint}

Write exactly ONE pytest test function that exercises the path reaching line
{line_number}. Include:
- Precise input values satisfying the path constraint
- An assertion on the expected return value or side effect
- No imports beyond what is already shown
```

*Why this works*: The single-test-per-path constraint prevents the LLM from generating a broad test suite that accidentally avoids the target path. Execution inline annotations provide the variable state context necessary to construct valid inputs.

**Task 3: Risk Assessment**

*Definition*: Identify code sections where low coverage implies production risk.

*Optimal annotation density*: LOW-MEDIUM. Hit counts are essential; branch coverage is valuable; raw line-by-line markers are not needed and add noise. For risk assessment, the LLM needs to reason about *frequency* and *criticality*, not just presence/absence.

*Optimal format*: Function-level summary blocks with hit counts for critical paths. Example:
```
/// @coverage fn=processPayment hits=0 branches=0/4 callers=checkout,refund
function processPayment(order: Order): PaymentResult {
```

*Prompting pattern*: Risk-stratified analysis with business context:
```
SYSTEM: You are a senior software reliability engineer. Coverage hit counts show
how many times each code path was exercised during regression testing.

USER: Analyze the following module for production risk. Functions annotated with
hits=0 were never called during testing. Functions with branches=x/y have partially
tested decision logic.

Produce a risk register with three columns:
| Function | Risk Level (HIGH/MEDIUM/LOW) | Rationale |

Risk criteria:
- HIGH: hits=0 and function handles user data, payments, or external I/O
- MEDIUM: hits=0 and function is on a code path called by HIGH functions
- LOW: hits=0 but function is a utility with no external effects
```

*Why this works*: Business context framing prevents the LLM from treating all uncovered code as equally risky. The explicit risk criteria prevent false confidence on uncovered utility functions.

**Task 4: Refactoring Guidance**

*Definition*: Identify code that should be restructured to be more testable, using coverage data as evidence.

*Optimal annotation density*: MEDIUM. Branch coverage ratios are the primary signal. High branch counts with low branch coverage indicate complex, hard-to-test control flow. Hit counts help distinguish hot paths (high-value refactoring targets) from cold paths.

*Optimal format*: Format B with function-level branch summaries. The `[B:x/y]` notation at each conditional statement provides the testability signal without per-line overhead on non-conditional lines.

*Prompting pattern*: Testability-first framing:
```
SYSTEM: You are a software architect specializing in test-driven refactoring.
Coverage annotations show which branches of conditional logic were tested.

USER: The following function has [B:2/8] overall branch coverage — 6 of 8 branches
were never taken during testing. This suggests either complex logic that is hard to
test, or dead code that should be removed.

Identify:
1. Which branches are never taken and WHY (too complex to reach, implicitly dead,
   missing test setup)
2. Which conditional statements should be extracted into separate,
   individually-testable functions
3. What guard clause or decomposition patterns would make this more testable

Do NOT suggest adding more tests. Focus only on structural changes.
```

*Why this works*: Explicitly prohibiting the test-addition suggestion forces the LLM to reason about code structure rather than defaulting to the easier test-writing response.

**Task 5: Dead Code Identification**

*Definition*: Distinguish between code that is uncovered because tests are missing (a testing gap) vs. code that is logically unreachable (dead code).

*Optimal annotation density*: MEDIUM, but requires hit counts, not just present/absent markers. Code hit 0 times across extensive test suites is a candidate for dead code; code hit 0 times in minimal test suites may just be undertested.

*Optimal format*: Function-level coverage flags with test-suite size context. The LLM needs to reason about the *scale* of testing to distinguish dead code from untested code.

*Prompting pattern*: Two-phase analysis with epistemic uncertainty:
```
SYSTEM: You are a static analysis expert reviewing code for dead code candidates.
Coverage data was collected across a test suite with 847 test cases that achieves
78% line coverage overall.

USER: Functions marked [FNX] were never called during testing. Given the breadth
of the test suite, assess each [FNX] function:

For each uncovered function:
1. Analyze its callers (if shown) or its likely call sites
2. Classify: PROBABLY_DEAD (no plausible caller, or all callers also uncovered),
   POSSIBLY_DEAD (has callers but they are rarely reached), UNDERTESTED (clearly
   reachable but test suite doesn't exercise the path), INFRASTRUCTURE (test
   utilities or build-time code excluded from runtime coverage)
3. State your confidence level and the key evidence

IMPORTANT: Do not definitively call any function dead. Coverage absence is
evidence, not proof, of dead code.
```

*Why this works*: The epistemic guard ("do not definitively call any function dead") directly counteracts the false confidence failure mode. Providing test-suite size context prevents the LLM from treating 0-hit code identically regardless of suite completeness.

**Task 6: Coverage Improvement Planning**

*Definition*: Produce a prioritized roadmap for improving coverage, given current state.

*Optimal annotation density*: LOW — aggregate metrics per function or module are sufficient. Line-by-line annotation is counterproductive for planning tasks because it drowns the LLM in detail when it needs to reason at a strategic level.

*Optimal format*: Coverage summary table injected as pre-prompt context (not inline with source), listing functions ordered by coverage percentage ascending. Source code is referenced by function name only, not included in full.

*Prompting pattern*: Coverage triage with ROI framing:
```
SYSTEM: You are a QA architect creating a coverage improvement sprint plan.

USER: The following is a coverage summary for module auth_service:

| Function | Lines | Covered | % | Branch % | Callers |
|---|---|---|---|---|---|
| validateToken | 45 | 12 | 27% | 15% | 847 |
| refreshSession | 23 | 23 | 100% | 100% | 1203 |
| revokeAllTokens | 18 | 0 | 0% | 0% | 12 |
| parseJWT | 31 | 28 | 90% | 80% | 1050 |

Produce a coverage improvement plan prioritized by:
1. Risk-weighted gap: (100% - coverage%) × caller_count × criticality_score
   - criticality_score: auth functions = 3, data access = 2, utilities = 1
2. Effort estimate: lines_to_cover / 10 = story points

Output a sprint plan with 5 items maximum.
```

*Why this works*: Providing an explicit prioritization formula prevents the LLM from defaulting to simple "most uncovered first" ordering, which ignores call frequency and criticality.

**Task 7: Regression Risk Analysis**

*Definition*: Identify changes to covered code that pose regression risk — where tests exist but may not catch a change.

*Optimal annotation density*: MEDIUM. Hit counts matter here, but branch detail is more important. The question is not "is this covered?" but "is this adequately covered?" A function with 10 tests all exercising the same happy path has false coverage confidence.

*Optimal format*: Changed-lines annotation showing coverage delta between two versions. Pre-change and post-change coverage for modified functions.

*Prompting pattern*: Diff-aware regression framing:
```
SYSTEM: You are a release engineer reviewing a code change for regression risk.
Coverage is measured on the test suite as it existed BEFORE this change was made.

USER: The following diff modifies function calculateShipping. Current branch
coverage for this function: 4/7 branches (57%). The uncovered branches are
marked [---] in the current code.

[DIFF WITH INLINE COVERAGE ANNOTATIONS ON BOTH OLD AND NEW LINES]

Analyze:
1. Which modified lines were previously COVERED — these are safe if the test
   still passes
2. Which modified lines were UNCOVERED — changes here have no regression detection
3. Which NEW lines touch UNCOVERED branches — highest regression risk
4. Recommend: BLOCK (regression risk too high, add tests first), WARN (proceed
   with risk awareness), APPROVE (changes are in covered, well-tested paths)
```

*Why this works*: The distinction between "covered before change" and "uncovered before change" is the core regression signal. The BLOCK/WARN/APPROVE output forces a decision rather than an essay.

### 2.2 The Format × Task Matrix

```yaml
node:
  topic: Format-Task Matching Matrix
  goal: Identify optimal annotation format for each coverage task
  delta_s: 0.41
  zone: TRANSIT
  lambda: convergent
  insight: >-
    Six distinct format-task pairings emerge; the critical axis is
    aggregate-vs-inline — planning tasks need aggregate, generation tasks need
    inline; no single format serves all seven tasks
```

Based on the task taxonomy above and the format candidates from the parent research (Formats A–E in Section 3 of 0-research-seed.md), here is the Format × Task matching matrix:

| Task | Primary Format | Annotation Density | Why |
|---|---|---|---|
| Gap Detection | Format B (semantic codes) | HIGH — all uncovered lines | Inline enumeration enables systematic gap reporting |
| Test Generation | Format D (execution inline) | MEDIUM-HIGH — target path only | Variable state context enables valid test input construction |
| Risk Assessment | Format C (function-header) | LOW-MEDIUM — hit counts, no line detail | Frequency reasoning requires counts, not presence/absence |
| Refactoring Guidance | Format B (branch ratios) | MEDIUM — conditionals only | Branch ratio at each conditional is the testability signal |
| Dead Code Identification | Format C (function-header) | MEDIUM — FNX flag + caller info | Classification requires caller context, not line detail |
| Coverage Improvement Planning | Pre-prompt table (aggregate) | LOW — function-level summary only | Planning is strategic; line detail displaces strategy |
| Regression Risk Analysis | Format A (diff-aware coverage delta) | MEDIUM — changed lines annotated | Delta signal requires comparing before/after coverage state |

**Critical insight from the matrix**: Coverage Improvement Planning is the only task where *none* of the inline formats is optimal — the aggregate pre-prompt table is categorically better because the task requires strategic reasoning that is impaired by line-level detail (a form of information overload covered in Section 3.1).

Test Generation is the only task requiring execution-state annotations (Format D/TestWeaver style) rather than just coverage presence/absence markers. The 5–6% coverage improvement from execution inline annotations (TestWeaver ablation) is specifically for reaching complex, deeply-nested uncovered paths — for simple gap detection, Format B without execution state is sufficient.

---

## Depth 3: Advanced Insights — Failure Modes, Cognitive Load, and Evaluation

```yaml
node:
  topic: Coverage Reasoning Failure Modes and Evaluation
  goal: Catalog systematic failure patterns and design an evaluation rubric for coverage-aware LLM outputs
  delta_s: 0.39
  zone: SAFE/TRANSIT
  lambda: convergent
  insight: >-
    Five failure modes are systematic and predictable; each has a specific
    prompting countermeasure; evaluation rubric must include coverage-grounded
    correctness, not just output coherence
```

### 3.1 The Five Failure Modes

**Failure Mode 1: Information Overload (Context Flooding)**

*Mechanism*: When every line in a large file is annotated, the coverage signal becomes noise. A 500-line file with Format B prefix markers on all 500 lines generates ~3,000 additional tokens. This tokens-to-signal ratio is poor: 400 of those lines may be `[COV]` markers that provide zero actionable information for gap detection.

*Evidence*: The "context rot" research (Chroma, 2025) and the NoLiMa benchmark confirm that LLM performance degrades monotonically with input length — not just near context limits but at every increment. The RULER benchmark shows GPT-4-1106 drops 15 points from 4K to 128K context. Even within a single file, every additional token adds marginal degradation. Critically, the Chroma research found that "performance degrades more quickly in input length with lower similarity needle-question pairs" — and coverage markers are low-similarity to the surrounding code tokens, making them especially prone to attention degradation as context grows.

*Specific manifestation in coverage tasks*: CoverUp's ablation result — removing coverage annotations entirely causes only 1–2% direct coverage loss but 50% more functions are generated — shows that dense coverage annotation actually reduces LLM exploration breadth. When annotations are present but low-signal (all lines marked `[COV]`), the LLM may anchor on the annotation pattern and over-restrict its test generation scope.

*Countermeasure*: Selective annotation — annotate uncovered and partially-covered lines only. Non-executable lines and fully-covered lines receive no annotation. This implements the parent research's Annotation Density Principle: absence of annotation is itself a coverage signal.

*Prompt-level countermeasure*:
```
Note: Only lines marked [---] or [B:x/y] lack coverage. Unmarked lines are covered.
Do not comment on or analyze marked lines unless they are the focus of the task.
```

**Failure Mode 2: False Confidence on Coverage Data**

*Mechanism*: LLMs trained on reward signals that favor confident outputs (per the OpenAI September 2025 analysis) tend to treat coverage data as ground truth rather than probabilistic evidence. This produces outputs like "function X is dead code" when coverage only shows "function X was not called in this test suite."

*Evidence*: OpenAI's paper shows that training objectives reward confident guessing, producing models that "bluff" on uncertain data. The hallucination survey (arXiv 2510.06265) identifies "false confidence" as the hardest type to detect because "uncertainty-based detection approaches fail in capturing hallucinated responses generated by models with high certainty." The practical implication is that false confidence on coverage data cannot be reliably detected in the LLM's output — it must be prevented by prompt design.

*Specific manifestation in coverage tasks*: Dead code identification is highest-risk. A function with 0 hits in a suite of 847 tests *might* be dead, but "might" is not "is." An LLM asked to find dead code will produce a confident list; consumers of that list may delete functions without further verification. The absence of hedging language in the LLM's output ("this appears to be dead code") vs. confident assertion ("this function is dead code") is a key quality signal that the GRACE rubric's Calibration dimension explicitly measures.

*Countermeasure*: Epistemic hedging in system prompt combined with explicit classification schema requiring confidence levels:
```
SYSTEM: Coverage absence is evidence, not proof. Never state that code IS dead or
IS unreachable — only that it APPEARS to be based on coverage data. Always provide
your confidence level (HIGH/MEDIUM/LOW) with reasoning.
```

Additionally, design the output schema to require confidence levels, forcing the LLM to surface uncertainty rather than suppress it.

**Failure Mode 3: Annotation Confusion (Symbol Collision)**

*Mechanism*: Coverage annotation markers that resemble existing code syntax create parse confusion. The diff format (`+` and `-`) collides with coverage markers (if `+` means covered and `-` means uncovered) in the context of a code change review. The `//` comment prefix collides in JavaScript/TypeScript if used for inline annotations. The `~` character means bitwise NOT in C — adding it as a coverage marker in C code creates visual noise for an LLM trained on C.

*Evidence*: From the "Does Prompt Formatting Have Any Impact on LLM Performance?" study (arXiv 2411.10541): "GPT-3.5-turbo's performance varies by up to 40% in code translation tasks depending on the prompt template." Marker choice affects downstream reasoning by contaminating the language model's representation of code syntax. Even GPT-4, which is more robust to format variation, shows sensitivity when format changes interact with language-specific syntax.

*Specific manifestation*: If a Python file uses `#` for comments and coverage annotations also use `# (k) var = val` style (as TestWeaver's NExT framework does), the LLM may conflate developer comments with execution-state annotations, importing false variable values from developer-written comments into its execution model.

*Countermeasures*:
- Use bracket notation for coverage markers: `[COV]`, `[---]`, `[B:2/4]` — brackets are not valid Python, JavaScript, or Go syntax in the line prefix position
- Use Unicode markers that are visually distinct: `●` (covered), `○` (uncovered), `◑` (partial) — high visual salience with zero syntax collision risk
- For execution state annotations, use a clearly delimited marker format: `/* EXEC(1): x=5, y=3 */` rather than `# (1) x=5; y=3`, to distinguish from developer comments by wrapper tokens
- Always include a coverage legend at the top of the code block, not only in the system prompt, to reinforce marker semantics at the point of use

**Failure Mode 4: Context Displacement**

*Mechanism*: When coverage annotations are placed in the system prompt or as a preamble before the code, rather than inline, the relevant coverage context is physically distant from the code lines it describes. Liu et al.'s "Lost in the Middle" (TACL 2024) showed that information in the middle third of a context window suffers 30%+ accuracy degradation in recall tasks. In a typical coverage-annotated code analysis prompt, the system prompt coverage legend occupies the first 200 tokens, the code occupies tokens 500–4000, and user instructions occupy tokens 4000–4200. The legend is at the beginning (strong attention) but the actual coverage markers are in the middle of the code block (weakest attention).

*Specific manifestation*: CoverUp explicitly documented that "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage" — this is context displacement in action. The starting line number is a pre-prompt coverage reference, while the actual uncovered code is mid-prompt.

*Countermeasure*: Always place coverage annotation inline with the code line it annotates, not in a preamble. Repeat the coverage legend at the immediate beginning of the code block, not just in the system prompt:
```
// Coverage legend: [COV]=covered, [---]=not covered, [B:x/y]=partial branch
[COV]   function authenticate(token: string): User | null {
[---]     if (token.startsWith('bearer ')) {
```

**Failure Mode 5: Stale Data Reasoning**

*Mechanism*: LLMs have no intrinsic awareness that coverage data is time-sensitive. Coverage collected three months ago on a codebase that has since changed dramatically is misleading, but the LLM will reason from it as confidently as from fresh data.

*Evidence*: From the hallucination survey: "a chatbot trained on a dataset from before 2024 generating false information about market conditions in 2025" illustrates the structural pattern. Coverage data has a half-life correlated with the codebase's change velocity. A monolith with 2% weekly churn has different stale-data risk than a microservice with 30% weekly churn.

*Specific manifestation*: An LLM told "line 42 is uncovered" will generate a test targeting line 42. If the file has been refactored and line 42 is now a blank line, the LLM's output is invalid. More subtly: if a function has been extracted from the original location, coverage data pointing to the old line range is actively misleading.

*Countermeasures*:
- Always inject coverage data timestamp and code commit hash in the system prompt: `// Coverage collected: 2026-03-28 | Commit: a3f7b2c`
- Add explicit staleness guard to system prompt:
```
SYSTEM: The coverage data below was collected on {date} against commit {hash}.
If the code you are analyzing does not match what coverage data suggests,
note the discrepancy rather than reasoning from potentially stale coverage.
```

### 3.2 Cognitive Load: The Annotation/Code Token Ratio

The optimal annotation token density is a function of task type and code complexity. Based on the empirical data from CoverUp, TestWeaver, and the context compression literature:

**Budget baseline**: For a 500-line Python file, the Read-tool-format overhead produces approximately 8,500 tokens (500 lines × 17 tokens/line average including the line-number prefix). A 10,000-token conversation budget leaves approximately 1,500 tokens for coverage annotation before the file itself dominates the context.

**Optimal annotation/code token ratio by task**:

| Task | Annotation Budget | Annotation/Code Ratio | Format |
|---|---|---|---|
| Gap Detection | 2,000–3,000 tokens | 0.23–0.35 | Format B all uncovered lines |
| Test Generation (target path only) | 500–1,000 tokens (slice only) | 0.06–0.12 | TestWeaver inline + backward slice |
| Risk Assessment | 200–400 tokens | 0.02–0.05 | Function headers only |
| Refactoring Guidance | 1,000–1,500 tokens | 0.12–0.18 | Conditionals only |
| Dead Code Identification | 300–600 tokens | 0.04–0.07 | Function flags + caller lists |
| Coverage Improvement Planning | 100–300 tokens | 0.01–0.04 | Aggregate table (no inline) |
| Regression Risk Analysis | 800–1,200 tokens | 0.09–0.14 | Diff lines only |

The "diminishing returns" threshold appears at approximately 0.30–0.35 annotation/code ratio. Above this threshold, the LLM's attention to the coverage signal does not improve proportionally, and the additional tokens increasingly displace code tokens. The TestWeaver result is instructive: their 69–78% code reduction (via backward slicing) combined with modest execution inline annotations achieves better results than full-code + exhaustive annotation, confirming that *reducing* the code context rather than maximizing annotation density is often the superior strategy for test generation tasks.

**The critical formula**:
```
effective_annotation = min(task_budget, annotation_tokens / (code_tokens * 0.35))
```

If your coverage annotations exceed 35% of the code token count, consider switching from exhaustive inline annotation to selective annotation (uncovered only) or context reduction (backward slicing) before adding more annotation.

### 3.3 Approach Comparison: Four Delivery Mechanisms

Four mechanisms exist for delivering coverage information to an LLM. Research evidence supports different use cases for each.

**Approach A: Inline Annotations (Co-located with source)**

Coverage markers embedded directly in the code text, line-by-line. Used by CoverUp (line tags), TestWeaver (execution in-lines), and Format B from the parent research.

*Strengths*: Avoids context displacement. LLM can reason about coverage in the same attention window as the code semantics. CoverUp's ablation confirms this is the highest-performing approach for test generation.

*Weaknesses*: Modifies the code representation — the LLM sees annotated code, not canonical code. Format markers can collide with code syntax (Failure Mode 3). High token overhead for exhaustive annotation.

*Optimal for*: Gap Detection, Test Generation, Refactoring Guidance, Regression Risk Analysis.

**Approach B: Tool-Call API (Coverage as separate data source)**

The LLM is given access to a `get_coverage(file, line)` or `get_coverage_summary(function)` tool and retrieves coverage data on demand during reasoning.

*Strengths*: Zero token overhead from coverage data until retrieved. LLM can retrieve exactly the coverage information it needs for the specific lines it is reasoning about. Avoids context flooding by design.

*Weaknesses*: Structured tool-call output (JSON/XML) impairs LLM reasoning. Tam et al. (2024) showed that requiring JSON output reduced accuracy by 27.3 percentage points on GSM8K. Each tool call adds latency and API cost. LLMs may fail to call the coverage tool at the right moments (tool selection failures documented in BFCL benchmark). The 2025 "Natural Language Tools" paper (arXiv 2510.14453) provides the theoretical backing: "forcing models to simultaneously handle understanding the query, selecting tools, adhering to format constraints, and generating a response" creates task interference that degrades performance.

*Optimal for*: Interactive analysis workflows where coverage scope is unpredictable (e.g., an agent exploring a large codebase where only a few functions need coverage context). Not recommended for constrained test generation tasks where coverage boundaries are known in advance.

**Approach C: Pre-Prompt Context (Coverage as front-loaded summary)**

Coverage data placed in the system prompt or as a preamble before the code. Common pattern: list of uncovered line numbers, coverage percentage, function summary table.

*Strengths*: Clean separation of coverage data from code. Coverage data is at the "strong attention" position (beginning of context). Easy to update coverage data without modifying the source code representation.

*Weaknesses*: Context displacement for line-level detail (Lost in the Middle, TACL 2024). CoverUp's explicit finding: pre-prompt line numbers do not improve test coverage generation. For long files, the cross-referencing burden between the coverage list and the code is prohibitive.

*Optimal for*: Coverage Improvement Planning and Dead Code Identification, where the LLM needs high-level function summaries, not line-by-line detail. Explicitly not optimal for Test Generation or Gap Detection where line-level precision is required.

**Approach D: Hybrid (Pre-prompt summary + inline detail on demand)**

Function-level coverage summary in system prompt; inline annotation applied selectively to low-coverage or uncovered functions only (high-coverage functions receive no inline annotation).

*Strengths*: Combines pre-prompt strategic overview with inline tactical detail. Respects context budget by limiting inline annotation to the functions actually requiring attention. Supports both planning tasks (using the summary) and generation tasks (using inline detail).

*Weaknesses*: Implementation complexity. Requires two passes: generate summary, then selectively annotate low-coverage functions. Summary format must be consistent with inline format to avoid contradictions.

*Optimal for*: Multi-task sessions where a single prompt serves both gap identification (strategic view) and test generation (tactical view). Recommended for production coverage analysis pipelines serving multiple downstream tasks.

*Recommended hybrid structure*:
```
SYSTEM:
Coverage Summary (collected 2026-03-28, commit a3f7b2c):
Module: auth_service | Overall: 68% line, 54% branch
| Function | Lines | Cov% | Branch% | Risk |
|---|---|---|---|---|
| validateToken | 45 | 27% | 15% | HIGH |
| parseJWT | 31 | 90% | 80% | LOW |
| revokeAllTokens | 18 | 0% | 0% | HIGH |

Inline annotations below show only functions with Cov% < 70%.
Legend: [---] = uncovered, [B:x/y] = partial branch, [COV] = covered (in low-cov fns)

USER:
[SELECTIVELY ANNOTATED SOURCE — only validateToken and revokeAllTokens annotated]
```

### 3.4 Chain-of-Thought Patterns for Coverage Analysis

Chain-of-thought prompting is well-established as improving multi-step reasoning (Kojima et al., the "Let me think step by step" baseline; complexity-based prompting, Fu et al., 2024). For coverage-specific tasks, several CoT patterns have distinct utility.

**Pattern 1: Path Tracing CoT**

Prompt the LLM to explicitly trace the execution path to each uncovered line before generating test code:

```
Before generating any tests, trace the execution path from the function entry to
line {N}:
1. What is the state of all variables at function entry?
2. What conditions must be true to reach line {N}?
3. What input values satisfy those conditions?
4. Now write the test.
```

This pattern activates TestWeaver's core insight: LLMs reason better about execution when forced to simulate it step-by-step. Without this forcing function, LLMs skip the path-tracing step and generate tests that fail to reach the target line 40% of the time (SymPrompt finding: 60% of tests followed specified paths, implying 40% did not, without CoT forcing).

**Pattern 2: Coverage Gap Taxonomy CoT**

For Gap Detection tasks, force the LLM to classify gaps before describing them:

```
For each coverage gap you identify, first classify it into one of:
A) Missing error path (exception/error handling not tested)
B) Missing edge case (boundary condition not tested)
C) Missing alternate branch (an if/else branch not tested)
D) Missing function (entire function never called)
E) Potentially dead code (unreachable based on program logic)

Then describe the gap. Do not describe until classified.
```

This forces taxonomic thinking before description, preventing the LLM from generating vague "this path isn't covered" statements. The classification step also surfaces the LLM's confidence: if it cannot classify a gap, it implicitly signals uncertainty.

**Pattern 3: Adversarial Coverage CoT**

For Risk Assessment tasks, prompt adversarial simulation:

```
For each uncovered function, assume a malicious user would target this function
specifically. What would they do?
1. How would they craft input to reach the uncovered code?
2. What is the worst-case outcome of that path executing?
3. What is the worst-case outcome of that path NOT executing (if it's a validation
   path)?
```

This activates security-analysis reasoning (from the Crash Override security review framework) while grounding it in coverage data. Functions with high adversarial potential but 0% coverage become immediately salient. Research from the Benchmarking Prompt Engineering for Secure Code paper (arXiv 2502.06039) showed that "security-focused prompt prefixes can reduce security vulnerabilities by up to 56%" — the adversarial framing is a coverage-aware instantiation of that principle.

**Pattern 4: Uncertainty-Surfacing CoT**

For Dead Code Identification, force confidence declaration before conclusions:

```
Before concluding any function is dead code, answer:
1. Is there any mechanism by which this function could be called that I cannot see
   in this file? (Dynamic dispatch, reflection, plugin architecture, test fixtures,
   framework callbacks)
2. What is my confidence that all callers are visible? (HIGH/MEDIUM/LOW)
3. Given that confidence, what is my classification?
   (DEAD/POSSIBLY_DEAD/UNDERTESTED/UNKNOWN)
```

This implements the false confidence countermeasure at the CoT level, forcing explicit reasoning about knowledge boundaries before delivering conclusions.

### 3.5 Concrete Reasoning Chain Example

To ground the abstract principles, here is a concrete annotated code example with a full expected LLM reasoning chain for Test Generation using Path Tracing CoT.

**Input prompt**:

```
SYSTEM: You are a test-driven development expert working in Python with pytest.
Coverage data was collected on 2026-03-28, commit 9f2c3a1.
Legend: [---] = uncovered, [COV] = covered, [B:x/y] = branch coverage x of y.

USER:
The following backward slice shows code required to reach line 12.
Inline comments show variable states from the nearest covered execution path.

[FNC]    1→def process_withdrawal(account: Account, amount: float) -> bool:
[COV]    2→    if amount <= 0:                    # (1) amount=150.0
[COV]    3→        return False
[COV]    4→    balance = account.get_balance()    # (2) balance=500.0, amount=150.0
[B:1/2]  5→    if balance >= amount:              # (3) balance=500.0, amount=150.0
[COV]    6→        account.debit(amount)           # (4) balance=500.0, amount=150.0
[COV]    7→        return True
[---]    8→    elif balance > 0:                  # (5) [NOT REACHED]
[---]    9→        account.debit(balance)          # partial withdrawal path
[---]   10→        return False
[---]   11→    else:
[---]   12→        raise InsufficientFundsError("Account has no funds")

Target: line 12
Condition: balance == 0 at line 5

Trace the execution path to line 12, then write exactly one test.
```

**Expected LLM reasoning chain** (Path Tracing CoT response):

```
Path trace to line 12:

Step 1 — Function entry: process_withdrawal(account, amount=X)
  - amount must be > 0 to pass line 2's check (otherwise returns False at line 3)
  - So: amount must be positive

Step 2 — Line 4: balance = account.get_balance()
  - From the inline annotation at (3), the covered path has balance=500.0
  - To reach line 11 (else branch), we need balance == 0
  - So: account must have balance = 0.0

Step 3 — Line 5: if balance >= amount
  - With balance=0.0 and amount>0: 0.0 >= amount is False
  - So we fall to elif on line 8: balance > 0 is also False (0 > 0 is False)
  - So we reach the else branch on line 11, then line 12

Step 4 — Construct inputs:
  - account: a mock/stub with get_balance() returning 0.0
  - amount: any positive float (e.g., 50.0)

Generated test:
```python
def test_process_withdrawal_zero_balance_raises_insufficient_funds():
    """Covers lines 11-12 (else / raise path, previously [---]).
    Requires account balance == 0 and positive withdrawal amount."""
    account = MagicMock()
    account.get_balance.return_value = 0.0

    with pytest.raises(InsufficientFundsError, match="Account has no funds"):
        process_withdrawal(account, amount=50.0)

    # Verify debit was NOT called (no funds to debit)
    account.debit.assert_not_called()
```

This trace demonstrates the core value of both the Path Tracing CoT pattern and the execution inline annotations: the inline comment `# (3) balance=500.0, amount=150.0` provided concrete variable values that anchored the reasoning about what needs to change (balance must go from 500 to 0). Without the inline annotation, the LLM would need to infer the covered path's variable states from the code structure alone — a higher-difficulty task prone to error.

### 3.6 Few-Shot Examples for Coverage Analysis

Few-shot prompting is empirically established as "80% more effective than zero-shot" for code review tasks (2024 benchmarks from arXiv 2502.06039). For coverage analysis specifically, the few-shot examples must show annotated code (not clean code) — this teaches the LLM to interpret annotation markers before it encounters them in the actual task. Including clean code examples trains the LLM on a different distribution than the annotated code it will actually process.

**Few-shot example structure for Gap Detection**:

```
=== EXAMPLE: GAP DETECTION ===
CODE:
[FNC]    1→def validate_age(age: int) -> bool:
[---]    2→    if age < 0:
[---]    3→        raise ValueError("Age cannot be negative")
[COV]    4→    return age >= 18

TASK: Identify all coverage gaps. Classify each gap.

RESPONSE:
Gap 1: Lines 2-3 (negative age error path)
  Classification: A — Missing error path
  Execution condition: age < 0
  Severity: HIGH — error paths are the most common source of production exceptions

Gap 2: (none additional — line 4 is covered, line 1 function entry is covered)
=== END EXAMPLE ===
```

**Few-shot example structure for Test Generation**:

```
=== EXAMPLE: TEST GENERATION ===
CODE:
[FNX]    1→def validate_age(age: int) -> bool:
[---]    2→    if age < 0:
[---]    3→        raise ValueError("Age cannot be negative")
[COV]    4→    return age >= 18

TASK: Generate a test for the uncovered error path (lines 2-3).

RESPONSE:
def test_validate_age_negative_raises_value_error():
    """Covers the negative age error path (lines 2-3, previously [---])."""
    with pytest.raises(ValueError, match="Age cannot be negative"):
        validate_age(-1)
    # Boundary: verify the exact threshold
    with pytest.raises(ValueError):
        validate_age(-100)
=== END EXAMPLE ===
```

Key elements of an effective few-shot example:
1. Show the annotated code (not clean code) so the LLM learns to reason from annotations
2. State the task explicitly in terms of line numbers and annotation markers
3. Show a response that references the annotation markers (`lines 2-3, previously [---]`) to reinforce that output should be grounded in coverage data
4. Include a comment explaining why the test covers the gap — this teaches the LLM to produce explainable coverage outputs
5. For Gap Detection examples, show both a gap that exists AND explicitly confirm when no additional gaps are found — this teaches the LLM to give definitive, bounded output

### 3.7 Evaluation Rubric for Coverage-Aware LLM Output

Standard LLM evaluation metrics (BLEU, ROUGE, exact match) are inadequate for coverage analysis outputs because they measure syntactic similarity, not coverage effectiveness. A coverage-aware evaluation rubric must include ground-truth coverage verification.

**Proposed Rubric: GRACE (Gap-Referenced Analysis and Coverage Evaluation)**

Six dimensions, each scored 0–5:

| Dimension | Score 5 | Score 3 | Score 1 |
|---|---|---|---|
| **G: Gap Identification Completeness** | All annotated gaps identified by LLM | 80%+ gaps identified | <50% gaps identified |
| **R: Reference Accuracy** | All citations of uncovered lines are correct | <5% false references to covered lines | >20% false references |
| **A: Actionability** | Each identified gap has specific, executable remediation | >80% of gaps have actionable guidance | Vague guidance only |
| **C: Calibration** | Uncertainty expressed for dead code / stale data claims | Some uncertainty expressed | Overconfident on uncertain claims |
| **E: Efficiency** | Output addresses gaps, not covered paths | <5% of output discusses already-covered paths | >30% of output is irrelevant to gaps |
| **S: Soundness** | Generated tests verifiably reach target lines | 80%+ of generated tests improve coverage | <50% of tests improve coverage |

**Critical metric: S (Soundness)** — This requires actually running the generated tests and measuring coverage delta. It is the only metric that grounds LLM output quality in execution reality rather than linguistic quality. For production evaluation pipelines, this metric should be automated: generate tests, run coverage, verify delta >= threshold.

**Automated evaluation approach** (using LLM-as-judge, G-Eval pattern):

```
EVALUATOR SYSTEM PROMPT:
You are an expert code quality evaluator. You will assess LLM-generated coverage
analysis.

For each output, score dimensions G, R, A, C, E on a scale of 1–5.
Before scoring, identify:
1. All coverage gaps in the annotated code (from the [---] and [B:x/y] markers)
2. Which gaps the LLM output addressed
3. Whether any covered lines were incorrectly cited as gaps
4. Whether uncertainty was expressed for dead code claims

Score each dimension separately. Provide evidence for each score.
Do NOT provide a single aggregate score — dimension scores serve different purposes.
```

The G-Eval pattern (asking the LLM to reason through criteria before scoring) produces better-calibrated scores than asking for a single aggregate judgment, per 2025 evaluation research: "forcing LLMs to output only a single numeric rating is suboptimal, while prompting LLMs to explain their ratings significantly improves alignment with human judgments."

The S (Soundness) dimension requires a separate automated verification step that cannot be performed by LLM-as-judge: run the generated tests against the original code, measure the coverage delta, and compare against the target lines cited in the LLM's output. A two-stage evaluation pipeline is therefore required: (1) LLM-as-judge scores G/R/A/C/E, (2) automated test execution scores S. Production pipelines should gate on a minimum S score (e.g., S >= 4, meaning 80%+ of generated tests improve coverage) before accepting LLM output.


### 3.8 Production Prompt Assembly: End-to-End Example

To make the patterns in this document operational, this section assembles a complete production-ready prompt for each of the two highest-value tasks: Test Generation and Gap Detection. These examples incorporate all elements from the preceding sections: persona, coverage legend, task decomposition, CoT forcing, and output schema.

**Complete Production Prompt: Test Generation (TypeScript)**

This prompt targets a single uncovered branch in a payment validation function. It uses backward-sliced context (not the full file), execution inline annotations, and Path Tracing CoT.

```
SYSTEM:
You are a test-driven development expert specializing in TypeScript with Jest.
You reason carefully about execution paths before writing tests.

Coverage data was collected on 2026-03-28, commit b3f9a22.
Legend: [---] = not covered, [COV] = covered, [B:x/y] = x of y branches taken.
Note: Only lines marked [---] or [B:x/y] lack coverage. Unmarked lines are covered.

If the code below does not match what coverage annotations suggest, note the
discrepancy rather than reasoning from potentially stale coverage.

USER:
Context: backward slice from target line 18. Inline comments show execution
state from the most recent covered run.

[FNC]    1  → function validateCoupon(
[COV]    2  →   code: string,
[COV]    3  →   cart: Cart
[COV]    4  → ): ValidationResult {
[COV]    5  →   const coupon = couponDB.find(code);    // (1) code="SAVE10", coupon={rate:0.1}
[B:1/2]  6  →   if (!coupon) {                         // (2) coupon defined, takes false branch
[---]    7  →     return { valid: false, reason: 'COUPON_NOT_FOUND' };
[COV]    8  →   }
[COV]    9  →   const expiry = coupon.expiresAt;       // (3) expiry=new Date('2025-01-01')
[COV]   10  →   if (expiry < new Date()) {             // (4) expiry < now -> true
[COV]   11  →     return { valid: false, reason: 'COUPON_EXPIRED' };
[COV]   12  →   }
[COV]   13  →   const discount = cart.subtotal * coupon.rate;  // (5) subtotal=100, rate=0.1
[---]   14  →   if (discount > cart.maxDiscount) {    // (6) [NOT REACHED in any test]
[---]   15  →     return { valid: false, reason: 'DISCOUNT_EXCEEDS_MAX' };
[---]   16  →   }
[COV]   17  →   return { valid: true, discount };
[   ]   18  → }

Target: lines 14-15 (discount > maxDiscount branch)
Path constraint: coupon exists, not expired, discount > cart.maxDiscount

Step 1 — Before writing any test, trace the full path to line 14:
  What values for (code, cart) satisfy all conditions to reach line 14?

Step 2 — Write exactly ONE Jest test function.
  Include: import statements needed, mock setup for couponDB.find,
  assertion on the returned ValidationResult.

Step 3 — State which annotation markers your test addresses.
```

**What makes this prompt effective**:
- Backward-sliced context (18 lines vs. the full file) eliminates context noise
- Execution inline annotations `// (k) var=val` provide concrete variable values from the covered path, anchoring step-1 path tracing
- The three-step output structure forces path trace before test generation
- "State which annotation markers your test addresses" in step 3 forces coverage-grounded accountability in the output — the LLM must reference `[---]` markers, making it evaluable on the R (Reference Accuracy) dimension of GRACE

**Complete Production Prompt: Gap Detection (Python module)**

This prompt analyzes a full Python module with selective annotation (only uncovered/partial-branch lines annotated, using the Annotation Density Principle). It uses Gap Taxonomy CoT.

```
SYSTEM:
You are a senior software quality engineer conducting a coverage gap analysis.
Coverage data was collected on 2026-03-28, commit b3f9a22 against a test suite
with 312 test cases achieving 74% line coverage overall.

Legend for inline annotations:
  [---]     line not covered (zero executions)
  [B:x/y]   line covered, but only x of y branches taken
  [FNX]     function entry not covered (function never called)
  [FNC]     function entry covered

Lines WITHOUT annotations are fully covered. Do not discuss covered lines
unless they are immediately adjacent to a gap and help explain the gap's
execution condition.

USER:
Analyze the module below for coverage gaps.

For each gap identified:
  1. Classify into one of: A=missing_error_path, B=missing_edge_case,
     C=missing_branch, D=missing_function, E=possibly_dead_code
  2. Quote the exact uncovered lines
  3. State the execution condition required to reach this path
  4. Estimate test effort: TRIVIAL (<30 min), MODERATE (30-90 min), HARD (>90 min)

Do not classify until you have determined the execution condition.
Produce a gap report table at the end.

[source code follows — selectively annotated]

[FNC]     1→class TokenBucket:
          2→    def __init__(self, capacity: int, refill_rate: float):
[B:1/2]   3→        if capacity <= 0:
[---]     4→            raise ValueError("capacity must be positive")
          5→        self.capacity = capacity
          6→        self.refill_rate = refill_rate
          7→        self.tokens = float(capacity)
          8→        self._last_refill = time.monotonic()
          9→
         10→    def consume(self, tokens: int = 1) -> bool:
         11→        self._refill()
[B:2/3]  12→        if tokens <= 0:
[---]    13→            raise ValueError("tokens must be positive")
         14→        if self.tokens >= tokens:
         15→            self.tokens -= tokens
         16→            return True
[---]    17→        return False
         18→
[FNX]    19→    def reset(self) -> None:
[---]    20→        self.tokens = float(self.capacity)
[---]    21→        self._last_refill = time.monotonic()
         22→
         23→    def _refill(self) -> None:
         24→        now = time.monotonic()
         25→        elapsed = now - self._last_refill
[B:1/2]  26→        added = elapsed * self.refill_rate
         27→        self.tokens = min(self.capacity, self.tokens + added)
         28→        self._last_refill = now
[---]    29→        if self.tokens > self.capacity:      # defensive overflow guard
[---]    30→            self.tokens = self.capacity
```

**Expected reasoning chain** (abbreviated, showing the pattern):

```
Gap analysis for TokenBucket:

Gap 1: Lines 3-4 (capacity <= 0 validation)
  Classification: A — missing_error_path
  Execution condition: call TokenBucket(capacity=0, refill_rate=1.0) or
    TokenBucket(capacity=-1, ...) — any non-positive capacity
  Quoted lines: "if capacity <= 0:" / "raise ValueError('capacity must be positive')"
  Effort: TRIVIAL — one line test, no mocking needed

Gap 2: Lines 12-13 (tokens <= 0 validation in consume)
  Classification: A — missing_error_path
  Execution condition: call bucket.consume(tokens=0) or consume(tokens=-1)
  Quoted lines: "if tokens <= 0:" / "raise ValueError('tokens must be positive')"
  Effort: TRIVIAL

Gap 3: Line 17 (consume returns False — insufficient tokens path)
  Classification: C — missing_branch
  Execution condition: create a bucket with low capacity, consume all tokens with one
    call, then call consume again — the second call should reach line 17
  Effort: MODERATE — requires token depletion setup

Gap 4: Lines 19-21 (reset method entirely uncovered)
  Classification: D — missing_function (reset() never called)
  Execution condition: construct TokenBucket, call reset(), assert tokens restored
  Note: Confidence HIGH that this is undertested (not dead code) — reset() is a
    standard rate limiter API function with clear callers expected
  Effort: TRIVIAL

Gap 5: Lines 29-30 (overflow guard in _refill)
  Classification: E — possibly_dead_code (defensive guard)
  Execution condition: would require tokens + added > capacity after refill, but
    line 27 uses min(capacity, ...) which already prevents this — lines 29-30
    appear unreachable given line 27's logic
  Confidence: MEDIUM — the overflow guard may be a defensive remnant from an
    earlier version of _refill without the min() call
  Effort: HARD — proving dead code requires formal analysis; recommend static review

Gap Report:
| Gap | Lines | Type | Execution Condition | Effort |
|---|---|---|---|---|
| 1 | 3-4 | A | capacity <= 0 | TRIVIAL |
| 2 | 12-13 | A | consume(tokens <= 0) | TRIVIAL |
| 3 | 17 | C | consume after depletion | MODERATE |
| 4 | 19-21 | D | reset() never called | TRIVIAL |
| 5 | 29-30 | E | possibly unreachable | HARD |
```

This example demonstrates several key prompt design principles in action: the absence of coverage annotations on covered lines reduces output noise (the LLM does not discuss lines 5-11 or 14-16 because they have no markers); the gap taxonomy forces classification before description; the confidence notation on Gap 5 implements the false confidence countermeasure; and the gap report table provides a machine-parseable summary that enables automated GRACE G-dimension scoring.

**Operational checklist for production prompt assembly**:

For every coverage-aware prompt deployed in production, verify:

1. Coverage legend is present at the beginning of the annotated code block (not only in system prompt)
2. Coverage timestamp and commit hash are injected into the system prompt
3. Annotation density matches task type (see Format x Task matrix, Section 2.2)
4. Annotation/code token ratio does not exceed 0.35 (apply backward slicing or selective annotation if it does)
5. Symbol collision check: marker characters `[`, `]`, `-`, `B` are safe in the target language at line prefix position
6. Output schema enforces the required structure (gap classification, line citations, confidence levels)
7. Epistemic guard is present if dead code identification or stale data risk is non-zero
8. Few-shot examples use annotated code (not clean code) and demonstrate the annotation markers

This checklist maps directly to GRACE dimensions: items 1–5 prevent Failure Modes 1–5, items 6–8 optimize dimensions G, R, A, C, E.

---

## Semantic Analysis

### Key Concepts Identified

1. **Co-location principle** — Coverage annotation effectiveness is maximized when annotation is inline with source, not in a preamble or separate data structure (CoverUp, TestWeaver)
2. **Task-specific annotation density** — Each of the seven coverage tasks has a distinct optimal annotation token budget; the ratio 0.35 (annotation/code tokens) marks the diminishing returns threshold
3. **Backward slicing as coverage optimization** — Reducing code context via dependency analysis (TestWeaver's 69–78% reduction) outperforms exhaustive annotation for test generation tasks
4. **False confidence as structural failure** — LLMs are trained to guess confidently; coverage analysis requires epistemic humility; countermeasures must be in the prompt, not the model
5. **Lost-in-the-Middle positional bias** — Coverage pre-prompt context for line-level detail suffers from U-shaped attention degradation; line markers must be inline
6. **Format-Task matrix** — Six of seven tasks have format-specific optimal annotation schemes; Coverage Improvement Planning is the only task where aggregate pre-prompt tables beat inline formats
7. **Few-shot coverage examples** — Including annotated code examples (not clean code examples) in few-shot patterns teaches the LLM to reason from annotation markers, not despite them
8. **GRACE evaluation rubric** — Soundness (test execution delta) is the only ground-truth metric; LLM-as-judge rubric assessment should precede execution verification in a two-stage pipeline
9. **Symbol collision failure mode** — Coverage marker characters must not collide with target language syntax; brackets `[]` or Unicode `●○◑` are safe choices
10. **Stale data reasoning** — Coverage timestamps and commit hashes in system prompts are a necessary countermeasure against LLM reasoning from outdated coverage records
11. **Iterative dialogue value** — CoverUp's 40% success rate on second and third prompts proves that coverage-guided reasoning benefits structurally from hypothesis-test cycles, not single-shot generation
12. **Path Tracing CoT** — Forcing explicit execution simulation before test generation reduces the 40% path-following failure rate documented in SymPrompt

### Research Extensions

1. **Multi-language annotation safety** — Symbol collision analysis needs per-language verification: bracket notation `[COV]` is safe in Python/JS/Go but needs checking for Go struct literals, JSX tags, and TypeScript generics
2. **CoT pattern effectiveness comparison** — Empirical study comparing Path Tracing CoT vs. Coverage Gap Taxonomy CoT vs. Adversarial Coverage CoT for each task type is absent from current literature
3. **Token budget measurement** — The 0.35 annotation/code ratio threshold is derived from context compression literature; direct measurement with coverage-specific annotation formats is needed
4. **Evaluation pipeline automation** — GRACE's Soundness dimension requires automated test execution; building a CI-integrated GRACE evaluator is the highest-value implementation follow-on
5. **Few-shot example quality** — The research establishing 80% few-shot improvement over zero-shot was for code review, not coverage analysis specifically; coverage-specific few-shot effectiveness measurement is an open empirical question
6. **False confidence calibration techniques** — Reinforcement learning from human feedback (RLHF) specifically targeting coverage analysis confidence calibration would be high-value; no such dataset exists yet

### External Resources

- [CoverUp: Coverage-Guided LLM-Based Test Generation](https://arxiv.org/html/2403.16218v3) — Core reference for co-location principle and iterative dialogue methodology
- [Code-Aware Prompting: SymPrompt (FSE 2024)](https://arxiv.org/html/2402.00097v2) — Path-constraint prompting, per-path decomposition, GPT-4 coverage results
- [TestWeaver: Execution-aware Regression Testing (ICSE 2026)](https://arxiv.org/abs/2508.01255) — Execution inline annotation format, backward slicing, ablation data
- [Enhancing LLM-Based Test Generation by Eliminating Covered Code](https://arxiv.org/html/2602.21997) — CFG-based covered-code elimination, performance comparison baseline
- [Lost in the Middle: How Language Models Use Long Contexts](https://aclanthology.org/2024.tacl-1.9/) — U-shaped attention curve, context displacement empirical evidence
- [Context Rot: How Increasing Input Tokens Impacts LLM Performance](https://www.trychroma.com/research/context-rot) — Monotonic degradation with context length, distractor sensitivity
- [Does Prompt Formatting Have Any Impact on LLM Performance?](https://arxiv.org/abs/2411.10541) — 40% task performance variation from format changes, marker choice sensitivity
- [Benchmarking Prompt Engineering for Secure Code](https://arxiv.org/pdf/2502.06039) — Security-focused prefix reduces vulnerabilities 56%; few-shot 80% more effective than zero-shot
- [LLM Hallucinations: A Comprehensive Survey](https://arxiv.org/html/2510.06265v2) — False confidence mechanisms, stale data as hallucination source
- [How to Prompt LLMs for Better, Faster Security Reviews](https://crashoverride.com/blog/prompting-llm-security-reviews) — Five-component prompt structure, persona patterns for code analysis
- [Natural Language Tools: A Natural Language Approach to Tool Calling](https://arxiv.org/html/2510.14453v1) — Tool call vs. inline annotation reasoning quality comparison
- [Token-Budget-Aware LLM Reasoning (ACL 2025)](https://aclanthology.org/2025.findings-acl.1274.pdf) — Token budget optimization, reasoning efficiency
- [Planning to Guide LLM for Code Coverage Prediction (FORGE 2024)](https://dl.acm.org/doi/10.1145/3650105.3652292) — Plan-based prompting, dynamic program behavior prediction

---

## Metrics Summary

```yaml
tree: "llm-code-coverage-representation"
depth: 1
topic: "llm-reasoning-coverage-patterns"
delta_s_progression: [0.35, 0.44, 0.39]
zones_traversed: ["SAFE/TRANSIT", "TRANSIT", "SAFE/TRANSIT"]
lambda_pattern: "divergent->convergent"
nodes_created: 4
extensions_identified: 6
resources_analyzed: 14
primary_empirical_sources: ["CoverUp", "SymPrompt", "TestWeaver", "Code-Elimination"]
task_types_mapped: 7
format_task_pairings: 7
failure_modes_catalogued: 5
cot_patterns_defined: 4
prompt_templates_generated: 14
concrete_reasoning_examples: 1
few_shot_examples_provided: 2
evaluation_rubric_dimensions: 6
```

---

## Next Iteration Seeds

The following topics are high-priority for depth-2 research, ordered by their blocking potential on implementation decisions:

**Seed 1: Coverage Annotation Token Budget Measurement (CRITICAL)**
*File*: `fanin/llm-code-coverage-representation/2-CRITICAL-token-budget-annotation-measurement.input`
Empirically measure annotation token overhead for Formats A, B, C, D on real Python/TypeScript/Go files at multiple size points (100, 250, 500, 1000 lines). Validate the 0.35 annotation/code ratio threshold against actual LLM performance on standardized tasks. Without real measurements, the budget recommendations in this document are derived from proxy data.

**Seed 2: Symbol Safety Verification Per Language (HIGH)**
*File*: `fanin/llm-code-coverage-representation/2-HIGH-symbol-safety-per-language.input`
Verify that `[COV]`, `[---]`, `[B:x/y]` markers do not collide with valid syntax in Python, TypeScript, JavaScript, Go, Rust, Java, C/C++. Special cases: TypeScript generics (`<T>`), Go struct literals (`{}`), Rust lifetime annotations, JSX elements. Define a language-safe marker set or per-language marker variants.

**Seed 3: Few-Shot Example Library for Coverage Tasks (HIGH)**
*File*: `fanin/llm-code-coverage-representation/2-HIGH-few-shot-example-library.input`
Construct a validated library of 3–5 few-shot examples for each of the seven coverage tasks (35 examples total). Each example should use real code from open-source projects, include annotated and unannotated versions, and be validated for correctness by running tests. This library is the primary input for production prompt templates.

**Seed 4: GRACE Evaluation Pipeline Design (MEDIUM)**
*File*: `fanin/llm-code-coverage-representation/2-MEDIUM-grace-evaluation-pipeline.input`
Design an automated GRACE evaluation pipeline: LLM-as-judge for G/R/A/C/E dimensions, automated test execution for S dimension, CI integration specification. This enables continuous quality measurement of coverage-aware LLM outputs in production.

**Seed 5: Hybrid Approach Implementation Specification (MEDIUM)**
*File*: `fanin/llm-code-coverage-representation/2-MEDIUM-hybrid-approach-spec.input`
Specify the Hybrid (Approach D) implementation: pre-prompt summary table generation from coverage.json, selective inline annotation for functions below coverage threshold, format consistency between summary and inline markers. Target: a self-contained Python module that takes coverage.json + source files and outputs a hybrid-annotated prompt ready for LLM input.

---

*Generated by Fanin Semantic Researcher v2.0*
*Parent research: completed/trees/llm-code-coverage-representation/0-research-seed.md*
