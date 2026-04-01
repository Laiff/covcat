# CLUSTER 3: LLM Usage Patterns & Tool Landscape

```yaml
node:
  topic: "LLM Usage Patterns & Coverage Tool Landscape"
  goal: "Unified usage guide, competitive positioning, prompt templates, failure playbook, and GRACE evaluation framework"
  delta_s: 0.41
  zone: TRANSIT
  lambda: convergent
  insight: >-
    Seven task types require four distinct annotation densities; 17 tools
    surveyed confirm zero produce cat-n inline coverage markup; CoverUp's
    excerpt-level co-location is closest prior art; failure modes are systematic
    and preventable through five prompt-level countermeasures; GRACE provides
    the first ground-truth evaluation rubric for coverage-aware LLM output
```

## Overview
**Tree**: llm-code-coverage-representation
**Cluster**: 3 of 5
**Source Documents**:
- `1-llm-reasoning-coverage-patterns.md` (7 task types, Format x Task matrix, 5 failure modes, GRACE rubric, 4 CoT patterns, 14 prompt templates)
- `1-existing-ai-coverage-tools.md` (17 tools surveyed, 6 encoding strategies, gap analysis, competitive risk assessment)

---

## Executive Summary

This cluster synthesizes the two primary research threads on how LLMs consume and reason about coverage-annotated code, and where this capability sits within the existing tool ecosystem.

The central finding is that coverage-aware LLM analysis is not a single task but seven distinct tasks, each with different information appetites. Gap Detection needs exhaustive uncovered-line markers. Test Generation needs execution-state annotations on backward-sliced code. Risk Assessment needs function-level hit counts. Coverage Improvement Planning needs aggregate tables with no inline annotation at all. Treating all seven tasks identically -- the default approach of every existing tool -- wastes context budget and degrades reasoning quality.

Across 17 tools surveyed (6 commercial SaaS platforms, 7 open-source research tools, 4 IDE integrations), none produces coverage-annotated output in the line-numbered format that LLMs read through Read-tool-equivalent interfaces. Commercial platforms (Codecov AI, SonarQube, Codacy) consume coverage reports as opaque backend metadata -- the LLM never sees coverage state inline with source code. Research tools (CoverUp, TestWeaver, SymPrompt) encode coverage into LLM prompts, but only for extracted code excerpts or method slices, never for complete files. IDE tools (VS Code Coverage Gutters, IntelliJ) render coverage visually in the gutter -- invisible to any LLM reading the same file. The innovation gap is precise: a representation layer that encodes per-line coverage state into the text stream an LLM reads when it opens a source file.

Five systematic failure modes emerge from the research: context flooding from excessive annotation, false confidence on dead code claims, symbol collision between markers and language syntax, context displacement when coverage data is distant from the code it describes, and stale data reasoning when coverage timestamps are absent. Each failure mode has a specific, tested countermeasure that belongs in prompt design, not in model training.

The GRACE evaluation rubric (Gap identification, Reference accuracy, Actionability, Calibration, Efficiency, Soundness) provides the first structured framework for assessing coverage-aware LLM output quality. Its Soundness dimension -- whether generated tests actually improve coverage when executed -- is the only metric grounded in execution reality rather than linguistic quality.

This document serves as a practical user guide: for each task type, it specifies the prompt pattern, annotation format, expected output structure, and failure modes to guard against.

---

## 1. Coverage-Aware LLM Usage Guide

### How to Read This Section

Each task type below includes:
- **When to use it**: The developer scenario that triggers this task
- **Annotation density**: How much coverage data to embed (LOW/MEDIUM/HIGH)
- **Recommended format**: Which annotation approach works best
- **Prompt template**: A ready-to-use prompt pattern
- **Expected output**: What good LLM output looks like
- **Failure modes to watch**: Which of the five failure modes are highest risk
- **Annotation/code token ratio**: Budget guideline for context management

### 1.1 Gap Detection

**When to use it**: You have a source file with incomplete test coverage and need a structured inventory of what is untested, classified by gap type and effort.

**Annotation density**: HIGH. Every uncovered line needs an explicit marker. Branch partial coverage requires branch-level annotation (`[B:x/y]`). The LLM's job is enumeration, so it needs the full map.

**Recommended format**: Format B (semantic codes) with a function-level summary header. Each line receives one of: `[COV]` (covered), `[---]` (uncovered), `[B:x/y]` (partial branch), `[FNC]` (function entry covered), `[FNX]` (function entry never called). Covered lines can optionally omit markers to reduce token overhead -- absence of a marker means "covered."

**Prompt template**:

```
SYSTEM: You are a senior software quality engineer conducting coverage gap analysis.
Coverage data was collected on {date}, commit {hash}, against a test suite with
{test_count} test cases achieving {overall_coverage}% line coverage.

Legend: [---]=not covered, [B:x/y]=partial branch, [FNX]=function never called.
Lines WITHOUT markers are fully covered.

USER: Analyze the module below for coverage gaps.

For each gap:
1. Classify: A=missing_error_path, B=missing_edge_case, C=missing_branch,
   D=missing_function, E=possibly_dead_code
2. Quote the exact uncovered line(s)
3. State the execution condition to reach this path
4. Estimate effort: TRIVIAL (<30 min), MODERATE (30-90 min), HARD (>90 min)

Do not classify until you have determined the execution condition.
Produce a gap report table at the end.

[ANNOTATED SOURCE CODE]
```

**Expected output**: A numbered list of gaps, each with classification, quoted lines, execution condition, and effort estimate, followed by a summary table. The response should explicitly note when no additional gaps exist -- bounded output prevents the LLM from inventing phantom gaps.

**Failure modes to watch**:
- Context Flooding (FM1): If file exceeds 300 lines, consider annotating only uncovered lines and omitting `[COV]` markers entirely
- False Confidence (FM2): Gap 5 in the source research example (overflow guard classified as "possibly dead") demonstrates the correct hedging pattern

**Token budget**: Annotation/code ratio 0.23-0.35. For a 500-line file, budget 2,000-3,000 tokens for coverage annotation.

---

### 1.2 Test Generation

**When to use it**: You have identified a specific uncovered path and need an LLM to generate a test that reaches it.

**Annotation density**: MEDIUM-HIGH. Requires uncovered line markers AND execution state context (variable values at key decision points). Raw line numbers without execution state produce tests that fail to reach target paths -- SymPrompt found 40% of GPT-generated tests failed to follow specified paths without constraint context.

**Recommended format**: TestWeaver-style backward-sliced code showing only the dependency chain to the uncovered line, with inline execution-state annotations (`# (k) var = val`) on key statements from the nearest covered execution path.

**Prompt template**:

```
SYSTEM: You are a test-driven development expert working in {language} with {framework}.
Coverage data collected on {date}, commit {hash}.
Legend: [---]=not covered, [COV]=covered, [B:x/y]=partial branch.

If the code below does not match what coverage annotations suggest,
note the discrepancy rather than reasoning from potentially stale coverage.

USER:
The following backward slice shows code required to reach line {N}.
Inline comments show variable states from the nearest covered execution path.

[BACKWARD-SLICED CODE WITH EXECUTION ANNOTATIONS]

Target: line {N}
Condition: {path_constraint}

Step 1: Before writing any test, trace the full execution path to line {N}.
  What values for input parameters satisfy all conditions?
Step 2: Write exactly ONE test function.
Step 3: State which annotation markers ([---] lines) your test addresses.
```

**Expected output**: A three-part response: (1) explicit path trace showing variable states at each decision point, (2) a single test function with specific input values, assertions, and mock setup, (3) a statement citing which `[---]` lines the test covers. The path trace is critical -- without it, the test is likely to miss the target.

**Iterative dialogue pattern**: CoverUp's data shows 60.3% success on first prompt, 27.2% on second, 12.4% on third. When the generated test fails or does not reach the target line, provide the error message or coverage result as a follow-up:

```
The test you generated did not cover line {N}. The test executed lines {list},
but did not reach the target because {reason from coverage measurement}.
Revise your path trace and generate a new test.
```

This iterative pattern accounts for approximately 40% of CoverUp's successful test generation.

**Failure modes to watch**:
- Context Displacement (FM4): Execution state annotations MUST be inline with the code, not in a preamble. CoverUp explicitly documented that preamble-only line references do not improve coverage
- Symbol Collision (FM3): If using `#` comments for execution annotations in Python, ensure they are visually distinct from developer comments. Prefer `/* EXEC(k): var=val */` wrapper tokens or bracket notation `[EXEC: var=val]`

**Token budget**: Annotation/code ratio 0.06-0.12. The backward slice itself is the primary context reduction mechanism (TestWeaver achieves 69-78% code reduction), keeping the total prompt compact.

---

### 1.3 Risk Assessment

**When to use it**: You need to identify which parts of a codebase pose production risk due to low coverage, prioritized by business criticality.

**Annotation density**: LOW-MEDIUM. Hit counts are essential; branch coverage is valuable; line-by-line markers add noise. The LLM needs to reason about frequency and criticality, not individual line status.

**Recommended format**: Function-level summary blocks with hit counts for critical paths, injected as function-header annotations:

```
/// @coverage fn=processPayment hits=0 branches=0/4 callers=checkout,refund
function processPayment(order: Order): PaymentResult {
```

**Prompt template**:

```
SYSTEM: You are a senior software reliability engineer. Coverage hit counts
show how many times each code path was exercised during regression testing.

USER: Analyze the following module for production risk. Functions annotated
with hits=0 were never called during testing. Functions with branches=x/y
have partially tested decision logic.

Produce a risk register:
| Function | Risk Level (HIGH/MEDIUM/LOW) | Rationale |

Risk criteria:
- HIGH: hits=0 AND function handles user data, payments, or external I/O
- MEDIUM: hits=0 AND function is on a code path called by HIGH functions
- LOW: hits=0 but function is a utility with no external effects

For each HIGH-risk function, describe the worst-case production failure
if this code path executes untested.

[FUNCTION-HEADER ANNOTATED SOURCE]
```

**Expected output**: A risk register table followed by narrative descriptions of high-risk functions. The adversarial CoT pattern is especially effective here -- prompting the LLM to consider "if a malicious user targeted this uncovered function, what would they do?" activates security-analysis reasoning grounded in coverage data.

**Failure modes to watch**:
- False Confidence (FM2): The LLM may confidently declare a utility function "low risk" without considering transitive callers. Require caller chain analysis.

**Token budget**: Annotation/code ratio 0.02-0.05. Function headers only, keeping annotation extremely sparse.

---

### 1.4 Refactoring Guidance

**When to use it**: A function has low branch coverage (e.g., 2/8 branches tested) and you want structural recommendations to make it more testable, without writing more tests.

**Annotation density**: MEDIUM. Branch coverage ratios are the primary signal. High branch counts with low branch coverage indicate complex, hard-to-test control flow. Hit counts help distinguish hot paths from cold paths.

**Recommended format**: Format B with function-level branch summaries. The `[B:x/y]` notation at each conditional statement provides the testability signal.

**Prompt template**:

```
SYSTEM: You are a software architect specializing in test-driven refactoring.
Coverage annotations show which branches of conditional logic were tested.

USER: The following function has [B:2/8] overall branch coverage -- 6 of 8
branches were never taken during testing.

Identify:
1. Which branches are never taken and WHY (too complex, implicitly dead,
   missing test setup)
2. Which conditional statements should be extracted into separate,
   individually-testable functions
3. What guard clause or decomposition patterns would make this more testable

Do NOT suggest adding more tests. Focus only on structural changes.

[CODE WITH BRANCH ANNOTATIONS ON CONDITIONALS]
```

**Expected output**: Specific refactoring recommendations tied to annotated branch points, not generic advice. The explicit prohibition on suggesting tests forces structural reasoning.

**Failure modes to watch**:
- Context Flooding (FM1): Annotate only conditional lines with `[B:x/y]`; leave non-conditional lines unannotated

**Token budget**: Annotation/code ratio 0.12-0.18.

---

### 1.5 Dead Code Detection

**When to use it**: You have functions with zero hits across a comprehensive test suite and need to distinguish between dead code (logically unreachable) and undertested code (reachable but not exercised).

**Annotation density**: MEDIUM. Requires hit counts AND test suite size context. Code hit 0 times across 847 tests is a stronger dead code signal than 0 hits across 12 tests.

**Recommended format**: Function-level coverage flags (`[FNX]` for never-called functions) with caller information and test suite metadata in the system prompt.

**Prompt template**:

```
SYSTEM: You are a static analysis expert reviewing code for dead code candidates.
Coverage data was collected across a test suite with {test_count} test cases
achieving {overall_coverage}% line coverage. Coverage absence is evidence,
not proof, of dead code. Never state that code IS dead -- only that it
APPEARS to be based on coverage data.

USER: Functions marked [FNX] were never called during testing. For each:
1. Analyze its callers (if shown) or likely call sites
2. Classify: PROBABLY_DEAD (no plausible caller, all callers also uncovered),
   POSSIBLY_DEAD (has callers but rarely reached), UNDERTESTED (clearly
   reachable but test suite misses the path), INFRASTRUCTURE (test utilities,
   build-time code, framework callbacks)
3. State your confidence level (HIGH/MEDIUM/LOW) and key evidence

Before concluding any function is dead, answer:
- Is there any mechanism by which this function could be called that I cannot
  see in this file? (Dynamic dispatch, reflection, plugin architecture,
  framework callbacks)
- What is my confidence that all callers are visible?

[CODE WITH FNX MARKERS AND CALLER ANNOTATIONS]
```

**Expected output**: A classification table with confidence levels. The Uncertainty-Surfacing CoT pattern forces the LLM to reason about knowledge boundaries before delivering conclusions. Functions called via reflection, event systems, or framework conventions should always receive LOW confidence for dead code classification.

**Failure modes to watch**:
- False Confidence (FM2): This is the highest-risk task for false confidence. The epistemic guard ("never state that code IS dead") is mandatory. Without it, LLMs produce confident lists that developers use to delete reachable code.

**Token budget**: Annotation/code ratio 0.04-0.07.

---

### 1.6 Coverage Improvement Planning

**When to use it**: You need a prioritized roadmap for improving coverage, given current state across a module or service.

**Annotation density**: LOW. Aggregate metrics per function or module are sufficient. Line-by-line annotation is actively counterproductive -- it drowns the LLM in detail when it needs to reason strategically.

**Recommended format**: Pre-prompt coverage summary table (NOT inline annotation). Functions listed by coverage percentage ascending, with line count, branch coverage, and caller count.

**Prompt template**:

```
SYSTEM: You are a QA architect creating a coverage improvement sprint plan.

USER: Coverage summary for module {module_name}:

| Function | Lines | Covered | % | Branch % | Callers |
|---|---|---|---|---|---|
| validateToken | 45 | 12 | 27% | 15% | 847 |
| refreshSession | 23 | 23 | 100% | 100% | 1203 |
| revokeAllTokens | 18 | 0 | 0% | 0% | 12 |
| parseJWT | 31 | 28 | 90% | 80% | 1050 |

Produce a coverage improvement plan prioritized by:
1. Risk-weighted gap: (100% - coverage%) x caller_count x criticality
   - criticality: auth functions=3, data access=2, utilities=1
2. Effort estimate: lines_to_cover / 10 = story points

Output a sprint plan with 5 items maximum, each with:
- Target function, current coverage, target coverage
- Estimated story points
- Why this function ranks higher than others
```

**Expected output**: A numbered sprint plan with explicit prioritization rationale. The prioritization formula prevents the LLM from defaulting to "most uncovered first" ordering, which ignores call frequency and business criticality.

**Failure modes to watch**:
- Context Flooding (FM1): This is the only task where NO inline format is optimal. The aggregate table categorically outperforms inline annotation because the task requires strategic reasoning that is impaired by line-level detail.

**Token budget**: Annotation/code ratio 0.01-0.04. The coverage summary table is typically 100-300 tokens.

---

### 1.7 Regression Risk Analysis

**When to use it**: A code change is under review and you need to assess whether existing tests adequately protect against regressions introduced by the change.

**Annotation density**: MEDIUM. Hit counts matter, but branch detail is more important. A function with 10 tests all exercising the same happy path has false coverage confidence on the modified branch.

**Recommended format**: Diff-aware coverage delta annotation showing coverage state on both old and new lines. Changed lines receive markers indicating whether they were previously covered.

**Prompt template**:

```
SYSTEM: You are a release engineer reviewing a code change for regression risk.
Coverage is measured on the test suite as it existed BEFORE this change.

USER: The following diff modifies function {function_name}. Current branch
coverage: {x}/{y} branches ({percent}%). Uncovered branches marked [---].

[DIFF WITH INLINE COVERAGE ANNOTATIONS ON BOTH OLD AND NEW LINES]

Analyze:
1. Modified lines previously COVERED: safe if tests still pass
2. Modified lines previously UNCOVERED: no regression detection
3. NEW lines in UNCOVERED branches: highest regression risk
4. Verdict: BLOCK (add tests first), WARN (proceed with awareness),
   APPROVE (changes in well-tested paths)
```

**Expected output**: A structured analysis with a clear BLOCK/WARN/APPROVE verdict. The three-category distinction (covered-and-modified, uncovered-and-modified, new-in-uncovered) is the core regression signal. The forced verdict prevents essay-style output without a decision.

**Failure modes to watch**:
- Stale Data (FM5): Coverage data MUST be from the pre-change test suite. If the developer has already added tests for the change, the coverage data should reflect that. Include the coverage timestamp and commit hash.

**Token budget**: Annotation/code ratio 0.09-0.14. Annotate only diff lines, not the entire file.

---

### 1.8 The Format x Task Decision Matrix

This matrix summarizes the optimal annotation approach for each task. Use it as a quick reference when setting up a coverage-aware LLM interaction.

| Task | Annotation Density | Primary Format | Token Ratio | Inline? | Key Data Point |
|---|---|---|---|---|---|
| Gap Detection | HIGH | Format B (semantic codes) | 0.23-0.35 | Yes | Every uncovered line |
| Test Generation | MEDIUM-HIGH | Execution inline + slice | 0.06-0.12 | Yes | Variable states on path |
| Risk Assessment | LOW-MEDIUM | Function headers | 0.02-0.05 | Partial | Hit counts per function |
| Refactoring Guidance | MEDIUM | Branch ratios | 0.12-0.18 | Yes | [B:x/y] on conditionals |
| Dead Code Detection | MEDIUM | Function flags | 0.04-0.07 | Partial | [FNX] + caller info |
| Coverage Planning | LOW | Pre-prompt table | 0.01-0.04 | No | Function-level summary |
| Regression Risk | MEDIUM | Diff-aware delta | 0.09-0.14 | Yes | Changed-line coverage |

**Critical rule**: If your annotation/code token ratio exceeds 0.35, switch from exhaustive inline annotation to selective annotation (uncovered lines only) or context reduction (backward slicing). Above this threshold, the LLM's attention to coverage signal does not improve proportionally, and additional tokens increasingly displace code understanding.

---

## 2. Competitive Positioning & Innovation Gap

### 2.1 The Three-Tier Landscape

The AI-coverage tool landscape divides into three tiers, each with a structural blind spot regarding LLM-native coverage encoding.

**Tier 1 -- Commercial SaaS Platforms** (Codecov AI, SonarQube, Codacy, Code Climate/Qlty, Coveralls, Sentry Seer):

These platforms consume coverage reports (LCOV, Cobertura, JaCoCo, Istanbul JSON) as structured inputs and use them to drive test generation or PR review. Coverage data shapes what source is selected for the LLM prompt, but is not encoded into the text the LLM reads. Codecov AI's test generation feature identifies uncovered lines from reports and then passes source code to the LLM -- the LLM receives source code, not coverage-annotated source code. SonarQube displays coverage in dashboards and IDE extensions (SonarLint), but the display is a human-facing visualization invisible to any LLM working in the same editor.

What they do well: Scale, CI integration, multi-format report ingestion, PR workflow integration.
What they miss: The LLM generating tests has no inline visibility into which lines are covered. Coverage data is a targeting mechanism (which code to send), not an annotation mechanism (how to mark the code that is sent).

**Tier 2 -- Open-Source Research Tools** (CoverUp, Qodo Cover, TestGen-LLM, SymPrompt, HITS, TestWeaver, LSPRAG):

These tools actively prompt LLMs with coverage data. CoverUp tags uncovered lines within code excerpts. SymPrompt encodes path constraints as logical conditions. TestWeaver annotates backward slices with execution-state variable values. HITS decomposes methods into per-branch slices. Each represents a distinct encoding strategy, and each operates on code fragments rather than complete files.

What they do well: Direct coverage-to-prompt encoding. CoverUp achieves 82% median coverage (vs. 47% baseline) through co-located line tagging. TestWeaver breaks coverage plateaus with execution inline annotations. SymPrompt achieves 2x coverage improvement through per-path decomposition.
What they miss: Fragment-scoped operation. CoverUp sends short excerpts for cost and accuracy reasons. TestWeaver sends backward slices. None produces a complete annotated file view suitable for an LLM reading through a file-reading tool.

**Tier 3 -- IDE Visualizations** (VS Code Coverage Gutters, IntelliJ Coverage, dotCover, GitHub Copilot @Test agent):

These tools render coverage as visual gutter markers (green/yellow/red) with hover tooltips showing hit counts and branch evaluation. VS Code Coverage Gutters has 3M+ installs. IntelliJ's branch evaluation popup explicitly names which branch direction was taken ("condition evaluated to true: 5 times, false: 0 times"). These are the richest human-facing coverage representations.

What they do well: Intuitive three-state visual encoding (covered/partial/uncovered), hit count on hover, branch direction detail.
What they miss: Zero text serialization. The gutter is invisible to any LLM, coding assistant, or automated tool reading the same file. The visual channel (color) has no text analog -- there is no mechanism to export "what IntelliJ shows in the gutter" as text that an LLM could read.

### 2.2 What CoverUp Does Well vs. What We Add

CoverUp is the closest prior art. Its contribution is the empirical proof that co-located line tagging outperforms preamble-only references: "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage." Its iterative dialogue mechanism (60% success on first prompt, 27% on second, 12% on third) demonstrates that coverage-guided reasoning benefits from hypothesis-test cycles.

CoverUp's limitation is scope: it operates on extracted code excerpts (segments), not on complete files. The segments are kept short to conserve context window budget and reduce inaccuracy rates (per Rosas et al., 2024). Our proposed approach scales CoverUp's proven co-location principle to file-level by:

1. Encoding coverage in the line prefix (where it is always co-located with the code, not in a distant preamble)
2. Using adaptive annotation density (sparse annotation for well-covered files, dense for poorly-covered)
3. Working within the Read tool's existing `cat -n` output convention rather than requiring a separate code-extraction pipeline

The formula: CoverUp's per-line co-location insight + file-scoped application + Read tool integration = coverage-annotated file reading.

### 2.3 The Unique Value Proposition

The proposed format occupies a position that no existing tool fills:

```
[+] x5     1-> import os
[+] x1     2->
[+] x3     3-> def process_file(path):
[+] x3     4->     if not os.path.exists(path):
[-]        5->         raise FileNotFoundError(path)
[+] x3     6->     with open(path) as f:
[+] x3     7->         content = f.read()
[~] T:3 F:0  8->     if len(content) > 1000:
[-]        9->         return content[:1000]
[+] x3    10->     return content
```

What makes this unique across all 17 surveyed tools:
- **File-level scope**: Not excerpt, not method slice, not backward slice -- the complete file
- **Inline co-location**: Coverage state at the exact line it describes, not in a preamble or sidebar
- **Branch evaluation detail**: `T:3 F:0` encodes which direction was taken, not just "partially covered"
- **Hit count**: `x5` provides test exercise frequency, not just binary covered/uncovered
- **Read tool compatibility**: Augments the existing `cat -n` line-number convention, no format change required
- **LLM-native design**: 4-7 tokens per annotated line, bracket notation avoids syntax collision in Python/JS/Go/TypeScript

### 2.4 Competitive Risk and Timeline

This gap is unlikely to remain unfilled indefinitely. The most likely closing vectors:

- **Codecov AI** has the coverage data, the LLM infrastructure, and the GitHub integration. A "coverage-annotated file view" feature would be a natural product extension.
- **GitHub Copilot @Test agent** already measures coverage in its iteration loop but does not feed coverage state back into the source view. Adding a coverage annotation layer would improve targeting precision.
- **CoverUp maintainers** explicitly focused on excerpt-level prompting for cost reasons in 2024. With 200K+ token context windows standard by 2025, a file-level variant is a natural extension.

The window of opportunity favors first movers who can establish a format convention before one of these larger players defines their own proprietary format.

---

## 3. Prompt Template Library

The following templates are ready to use. Each includes a system prompt snippet, a user prompt structure, the expected annotation format, and guidance on when to apply it.

### Template 1: Quick Gap Scan

**Use case**: Fast identification of coverage gaps in a single file. Best for files under 200 lines where you want a complete gap inventory.

**System prompt**:
```
You are a senior software quality engineer. Analyze the coverage-annotated
source code below. Lines marked [---] were not executed during testing.
Lines marked [B:x/y] had only x of y branches taken. Unmarked lines are covered.
Coverage collected {date}, commit {hash}.
```

**User prompt**:
```
Identify all untested paths in this file. For each gap:
1. Quote the exact uncovered line(s)
2. Describe the execution condition that would reach this path
3. Classify severity: dead_code / missing_edge_case / missing_error_path /
   missing_main_path

[ANNOTATED SOURCE CODE]
```

**Expected annotation format**: Format B -- `[---]` and `[B:x/y]` markers on uncovered/partial lines only.

**When NOT to use**: Files over 500 lines (context flooding risk). Use Coverage Improvement Planning (Template 5) instead for strategic planning on large modules.

---

### Template 2: Targeted Test Generation with Path Trace

**Use case**: Generate a single test for a specific uncovered path. Best when you know which line needs coverage.

**System prompt**:
```
You are a test-driven development expert working in {language} with {framework}.
You reason carefully about execution paths before writing tests.
Coverage collected {date}, commit {hash}.
Legend: [---]=not covered, [COV]=covered, [B:x/y]=partial branch.
```

**User prompt**:
```
The following backward slice shows code required to reach line {N}.
Inline comments show variable states from the nearest covered path.

[BACKWARD-SLICED CODE WITH EXECUTION ANNOTATIONS]

Target: line {N}
Condition: {path_constraint}

Step 1: Trace the execution path to line {N}. What inputs satisfy all
  conditions on this path?
Step 2: Write exactly ONE {framework} test function.
Step 3: State which [---] lines your test addresses.
```

**Expected annotation format**: TestWeaver-style backward slice with `# (k) var=val` inline execution annotations on covered path statements.

**Follow-up on failure**:
```
Your test did not reach line {N}. Coverage shows it executed lines {list}
but stopped at line {branch_line} where condition {condition} evaluated to
{actual}. Revise your path trace.
```

---

### Template 3: Security-Focused Risk Assessment

**Use case**: Identify uncovered code paths that pose security or reliability risk, with adversarial threat modeling.

**System prompt**:
```
You are a senior software reliability engineer with security expertise.
Coverage hit counts show how many times each path was exercised during
regression testing. Zero-hit functions were never called in any test.
```

**User prompt**:
```
Analyze this module for production risk. For each uncovered function:

1. Risk classification:
   - HIGH: handles user input, auth, payments, or external I/O
   - MEDIUM: called by HIGH-risk functions
   - LOW: utility with no external effects

2. Adversarial analysis: If a malicious user targeted this uncovered
   function specifically:
   - How would they craft input to reach the uncovered code?
   - What is the worst-case outcome?
   - What is the worst case if a validation path does NOT execute?

3. Prioritized remediation recommendation.

[FUNCTION-HEADER ANNOTATED SOURCE]
```

**Expected annotation format**: Function-level header annotations:
```
/// @coverage fn=validateInput hits=0 branches=0/6 callers=handleRequest,parseBody
```

---

### Template 4: Refactoring for Testability

**Use case**: A function has low branch coverage and you want structural recommendations, not more tests.

**System prompt**:
```
You are a software architect specializing in test-driven refactoring.
Coverage annotations show which branches of conditional logic were tested.
Branch annotations [B:x/y] mean x of y branches were taken during testing.
```

**User prompt**:
```
This function has [B:{x}/{y}] overall branch coverage. {untested} of {y}
branches were never taken.

For each untested branch:
1. WHY is it untested? (too complex, implicitly dead, missing test setup)
2. What structural change would make it individually testable?
3. Propose a specific extract-function or guard-clause refactoring.

Do NOT suggest adding tests. Focus only on code structure changes.

[CODE WITH [B:x/y] ANNOTATIONS ON EACH CONDITIONAL]
```

**Expected annotation format**: `[B:x/y]` on every `if`, `else if`, `switch`, ternary, and logical operator line. Non-conditional lines receive no annotation.

---

### Template 5: Coverage Improvement Sprint Plan

**Use case**: Strategic planning for a coverage improvement initiative across a module or service. No source code needed -- just coverage metrics.

**System prompt**:
```
You are a QA architect creating a coverage improvement sprint plan.
Prioritize by risk-weighted coverage gap, not raw uncovered line count.
```

**User prompt**:
```
Coverage summary for module {module_name} ({date}, commit {hash}):

| Function | Lines | Cov% | Branch% | Callers | Domain |
|---|---|---|---|---|---|
{coverage_table_rows}

Prioritization formula:
  priority = (100 - cov%) x callers x domain_weight
  domain_weight: auth=3, data=2, ui=1, util=0.5

Produce a sprint plan (max 5 items):
- Target function, current/target coverage
- Estimated effort (lines_to_cover / 10 = story points)
- Why this ranks above other candidates

Do NOT recommend covering functions already at 90%+.
```

**Expected annotation format**: NONE. This is the only task where aggregate tables outperform inline annotation.

---

### Template 6: Dead Code Triage

**Use case**: Evaluate whether never-called functions are dead code or merely undertested.

**System prompt**:
```
You are a static analysis expert. Coverage absence is evidence, not proof.
Never state that code IS dead -- only that it APPEARS to be based on
coverage data. The test suite has {test_count} cases achieving {coverage}%.
```

**User prompt**:
```
Functions marked [FNX] were never called across {test_count} test runs.

For each [FNX] function:
1. Before concluding anything, answer:
   - Could this be called via dynamic dispatch, reflection, plugins,
     framework callbacks, or event handlers?
   - What is your confidence that all callers are visible? (HIGH/MEDIUM/LOW)
2. Classify: PROBABLY_DEAD / POSSIBLY_DEAD / UNDERTESTED / INFRASTRUCTURE
3. Recommend: SAFE_TO_REMOVE / NEEDS_VERIFICATION / ADD_TESTS

[CODE WITH [FNX] MARKERS]
```

**Expected annotation format**: `[FNX]` on function entry lines for never-called functions. `[FNC]` on function entry lines for called functions (optional, can omit).

---

### Template 7: Regression Risk Gate

**Use case**: Automated review of a PR diff against existing coverage data to determine regression risk level.

**System prompt**:
```
You are a release engineer. Coverage was measured BEFORE this change.
Your job is to determine whether existing tests protect against regressions
introduced by this diff.
```

**User prompt**:
```
Diff for {function_name}. Pre-change coverage: {x}/{y} branches ({pct}%).

[DIFF WITH COVERAGE MARKERS ON OLD AND NEW LINES]

Classify each changed line:
- SAFE: modified line was previously covered, tests should catch regressions
- RISKY: modified line was previously uncovered, no test protection
- DANGEROUS: new logic added in uncovered branch, zero regression detection

Verdict:
- BLOCK: any DANGEROUS lines exist -> add tests before merging
- WARN: only RISKY lines -> merge with documented risk
- APPROVE: all changed lines are SAFE
```

**Expected annotation format**: Coverage markers on diff lines: `[COV]` on previously-covered lines, `[---]` on previously-uncovered lines, `[NEW]` on added lines.

---

## 4. Failure Mode Playbook

### Overview

Five systematic failure modes affect coverage-aware LLM reasoning. Each is predictable, each has a prompt-level countermeasure, and each maps to specific GRACE evaluation dimensions.

| # | Failure Mode | Highest-Risk Tasks | GRACE Dimension | Severity |
|---|---|---|---|---|
| FM1 | Context Flooding | Gap Detection, Refactoring | E (Efficiency) | HIGH |
| FM2 | False Confidence | Dead Code, Risk Assessment | C (Calibration) | CRITICAL |
| FM3 | Symbol Collision | Test Generation, Gap Detection | R (Reference) | MEDIUM |
| FM4 | Context Displacement | Test Generation, Gap Detection | G (Gap ID) | HIGH |
| FM5 | Stale Data Reasoning | All tasks | R (Reference) | MEDIUM |

### FM1: Context Flooding (Information Overload)

**What happens**: When every line in a large file is annotated, covered lines (which carry zero actionable information for gap detection) consume token budget and dilute attention. A 500-line file with Format B markers on all lines generates approximately 3,000 additional tokens. 80% of those tokens may be `[COV]` markers providing no signal.

**Evidence**: The Chroma "Context Rot" research (2025) and RULER benchmark show GPT-4 drops 15 points from 4K to 128K context. Performance degrades monotonically with input length, not just near context limits. Coverage markers are low-similarity to surrounding code tokens, making them especially prone to attention degradation.

**Detection**: If your annotated file exceeds 10,000 tokens and more than 70% of lines are marked `[COV]`, you are in the flooding zone.

**Countermeasures**:
1. **Selective annotation**: Mark only uncovered (`[---]`) and partial (`[B:x/y]`) lines. Omit markers on covered lines entirely. State in the prompt: "Lines WITHOUT markers are fully covered."
2. **Token ratio check**: If annotation/code ratio exceeds 0.35, apply backward slicing or split into per-function analyses.
3. **Prompt-level guard**:
```
Note: Only lines marked [---] or [B:x/y] lack coverage.
Do not comment on or analyze covered lines unless they are
immediately adjacent to a gap and help explain the gap's
execution condition.
```

### FM2: False Confidence on Coverage Data

**What happens**: LLMs trained on reward signals favoring confident outputs treat coverage data as ground truth rather than probabilistic evidence. Output: "function X is dead code" when coverage only shows "function X was not called in this test suite." OpenAI's September 2025 analysis confirms that training objectives reward "bluffing" on uncertain data.

**Why it is critical**: Dead code identification is the highest-risk task. A developer who receives a confident "this function is dead" list may delete reachable functions. The absence of hedging language ("this appears to be dead code" vs. "this function is dead code") is a quality signal that GRACE's Calibration dimension explicitly measures.

**Detection**: Check the LLM's output for absolute statements about dead code, unreachable paths, or unnecessary functions. Any claim without a confidence qualifier is a false confidence instance.

**Countermeasures**:
1. **Epistemic guard in system prompt**:
```
Coverage absence is evidence, not proof. Never state that code IS dead or
IS unreachable -- only that it APPEARS to be based on coverage data.
Always provide confidence level (HIGH/MEDIUM/LOW) with reasoning.
```
2. **Output schema enforcement**: Design the output format to require confidence levels, forcing the LLM to surface uncertainty:
```
Classify: PROBABLY_DEAD / POSSIBLY_DEAD / UNDERTESTED / INFRASTRUCTURE
Confidence: HIGH / MEDIUM / LOW
Evidence: {specific reasoning}
```
3. **Uncertainty-Surfacing CoT**: Force the LLM to answer "Could this function be called via dynamic dispatch, reflection, plugins, or framework callbacks?" before delivering any dead code conclusion.

### FM3: Symbol Collision (Annotation Confusion)

**What happens**: Coverage markers that resemble existing code syntax create parse confusion. The diff format (`+` and `-`) collides with coverage markers if `+` means covered. The `//` comment prefix collides in JavaScript. The `~` character means bitwise NOT in C.

**Evidence**: GPT-3.5-turbo performance varies up to 40% based on prompt template formatting in code translation tasks. Marker choice affects downstream reasoning by contaminating the LLM's code syntax representation.

**Countermeasures**:
1. **Use bracket notation**: `[COV]`, `[---]`, `[B:2/4]` are not valid syntax in Python, JavaScript, Go, or TypeScript at line prefix position
2. **Use Unicode markers** (when token budget allows): covered, uncovered, partial -- high visual salience with zero collision risk
3. **For execution annotations**, use clearly delimited wrappers: `/* EXEC(1): x=5 */` rather than `# (1) x=5`, to distinguish from developer comments
4. **Always include a coverage legend** at the top of the code block, not only in the system prompt, to reinforce marker semantics at point of use

### FM4: Context Displacement

**What happens**: Coverage information placed in a preamble or system prompt is physically distant from the code lines it describes. "Lost in the Middle" research (TACL 2024) shows 30%+ accuracy degradation for information in the middle third of context. Coverage markers in a pre-code list require the LLM to perform a lookup operation ("find line 42 in the excerpt"), which degrades performance.

**Evidence**: CoverUp explicitly documented that "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage." This is context displacement in action.

**Countermeasures**:
1. **Always place coverage inline** with the code line it annotates. No preamble-only line lists.
2. **Repeat the coverage legend** at the beginning of the code block, not just in the system prompt:
```
// Coverage legend: [COV]=covered, [---]=not covered, [B:x/y]=partial branch
[COV]   function authenticate(token: string): User | null {
[---]     if (token.startsWith('bearer ')) {
```
3. **For multi-task sessions**, use Approach D (Hybrid): function-level summary in system prompt for strategic overview, inline annotation only on low-coverage functions for tactical detail.

### FM5: Stale Data Reasoning

**What happens**: LLMs have no intrinsic awareness that coverage data is time-sensitive. Coverage from three months ago on a changed codebase is misleading, but the LLM reasons from it with the same confidence as fresh data.

**Countermeasures**:
1. **Always inject timestamp and commit hash**:
```
Coverage collected: 2026-03-28 | Commit: a3f7b2c
```
2. **Add staleness guard**:
```
If the code below does not match what coverage annotations suggest,
note the discrepancy rather than reasoning from potentially stale coverage.
```
3. **In CI pipelines**, gate coverage annotation on matching commit hash between the source file and the coverage data. If the file has changed since coverage was measured, flag it with `[STALE]` rather than annotating with outdated data.

### When to Use Each Delivery Mechanism

| Mechanism | Best For | Avoid When |
|---|---|---|
| **Inline annotation** (markers in code) | Gap Detection, Test Generation, Refactoring, Regression Risk | File exceeds 1000 lines without selective filtering |
| **Tool-call API** (`get_coverage(file, line)`) | Interactive exploration of large codebases | Constrained test generation with known targets (27% accuracy penalty from structured output) |
| **Pre-prompt context** (summary tables) | Coverage Improvement Planning, Dead Code triage | Test Generation or Gap Detection requiring line precision |
| **Hybrid** (summary + selective inline) | Multi-task sessions, production pipelines | Single-purpose prompts where simplicity matters |

---

## 5. GRACE Evaluation Framework

### 5.1 Framework Overview

GRACE (Gap-Referenced Analysis and Coverage Evaluation) is a six-dimension rubric for assessing the quality of any coverage-aware LLM interaction. Standard metrics (BLEU, ROUGE, exact match) measure syntactic similarity, not coverage effectiveness. GRACE measures whether the LLM's output is grounded in actual coverage data and produces actionable, verifiable results.

### 5.2 The Six Dimensions

| Dimension | Full Name | What It Measures | Score 5 (Excellent) | Score 3 (Adequate) | Score 1 (Poor) |
|---|---|---|---|---|---|
| **G** | Gap Identification Completeness | Did the LLM find all annotated gaps? | All `[---]` and `[B:x/y]` gaps identified | 80%+ gaps identified | <50% gaps identified |
| **R** | Reference Accuracy | Are citations of uncovered lines correct? | All line references match actual annotations | <5% false references to covered lines | >20% false references |
| **A** | Actionability | Can a developer act on the output? | Every gap has specific, executable remediation | 80%+ gaps have actionable guidance | Vague "improve coverage" only |
| **C** | Calibration | Does the LLM express appropriate uncertainty? | Uncertainty stated for dead code / stale data | Some hedging on uncertain claims | Overconfident assertions |
| **E** | Efficiency | Does the output focus on gaps, not covered code? | All discussion addresses uncovered paths | <5% of output discusses covered code | >30% of output is irrelevant |
| **S** | Soundness | Do generated tests actually improve coverage? | Generated tests verifiably reach targets | 80%+ of tests improve coverage | <50% of tests improve coverage |

### 5.3 Scoring Protocol

**Dimensions G, R, A, C, E**: Scored by LLM-as-judge using the G-Eval pattern (force the evaluator to reason through criteria before scoring). The evaluator prompt:

```
EVALUATOR SYSTEM:
You are an expert code quality evaluator assessing LLM-generated coverage analysis.

For each output, score dimensions G, R, A, C, E on a scale of 1-5.
Before scoring, identify:
1. All coverage gaps in the annotated code (from [---] and [B:x/y] markers)
2. Which gaps the LLM output addressed
3. Whether any covered lines were incorrectly cited as gaps
4. Whether uncertainty was expressed for dead code claims

Score each dimension separately. Provide evidence for each score.
Do NOT provide a single aggregate score.
```

**Dimension S (Soundness)**: Cannot be scored by LLM-as-judge. Requires automated test execution:
1. Extract generated tests from LLM output
2. Run tests against the original source code
3. Measure coverage delta on specifically targeted lines
4. Score: 5 = all cited `[---]` lines now covered; 3 = 80%+ covered; 1 = <50% covered

### 5.4 Two-Stage Evaluation Pipeline

Production evaluation requires both stages:

```
Stage 1: LLM-as-Judge (G, R, A, C, E)
  Input: Annotated source + LLM output
  Output: Per-dimension scores with evidence
  Latency: ~30 seconds per evaluation

Stage 2: Automated Execution (S)
  Input: Generated tests + original source
  Process: Run tests, measure coverage delta
  Output: S score based on target-line coverage improvement
  Latency: Depends on test execution time

Gate: Production systems should require S >= 4 (80%+ of generated
  tests improve coverage) before accepting LLM output.
```

### 5.5 Mapping Failure Modes to GRACE Dimensions

Each failure mode from Section 4 degrades specific GRACE dimensions, creating a diagnostic loop:

| Failure Mode | Primary GRACE Impact | Detection via GRACE |
|---|---|---|
| FM1: Context Flooding | E drops (irrelevant output increases) | E < 3 suggests annotation overhead issue |
| FM2: False Confidence | C drops (no uncertainty hedging) | C < 3 suggests missing epistemic guard |
| FM3: Symbol Collision | R drops (wrong line references) | R < 3 suggests marker confusion |
| FM4: Context Displacement | G drops (gaps missed) | G < 3 suggests coverage data not co-located |
| FM5: Stale Data | R drops (references don't match code) | R < 3 with valid markers suggests stale data |

When a GRACE evaluation returns low scores, use this table to diagnose which failure mode is active and apply the corresponding countermeasure from Section 4.

### 5.6 Applying GRACE Beyond Test Generation

GRACE was designed for test generation evaluation but applies to all seven task types with dimension reweighting:

| Task | Most Important Dimensions | Least Important |
|---|---|---|
| Gap Detection | G (completeness), R (accuracy) | S (no tests generated) |
| Test Generation | S (soundness), R (accuracy) | E (some explanation expected) |
| Risk Assessment | C (calibration), A (actionability) | S (no tests generated) |
| Refactoring Guidance | A (actionability), E (focus) | S (no tests generated) |
| Dead Code Detection | C (calibration), G (completeness) | S (no tests generated) |
| Coverage Planning | A (actionability), E (efficiency) | G, R (no line-level refs) |
| Regression Risk | R (accuracy), C (calibration) | S (verdict, not tests) |

For tasks that do not generate tests (most tasks), the S dimension is not applicable. Evaluation reduces to the G-R-A-C-E five-dimension assessment.

---

## 6. Open Questions for Future Research

### 6.1 Empirical Validation Needed

1. **Token budget threshold measurement**: The 0.35 annotation/code ratio is derived from context compression literature, not from direct measurement with coverage-specific formats. Controlled experiments measuring LLM reasoning quality at ratio increments (0.10, 0.20, 0.30, 0.40, 0.50) on standardized coverage tasks would establish the actual threshold.

2. **CoT pattern comparison**: Four chain-of-thought patterns are defined (Path Tracing, Gap Taxonomy, Adversarial Coverage, Uncertainty-Surfacing). No empirical comparison exists between them. Which CoT pattern produces the highest GRACE scores for each task type?

3. **Few-shot example quality for coverage tasks**: The 80% few-shot improvement over zero-shot was measured for code review, not coverage analysis specifically. Does coverage-specific few-shot prompting achieve similar gains? How many examples are needed per task type?

4. **Model capability interaction**: The 2025 replication study found plain LLMs approaching tool-assisted performance with newer models. Does inline coverage annotation provide greater benefit with less capable models? Is there a capability threshold above which annotation format matters less?

### 6.2 Format and Integration Design

5. **Multi-language symbol safety**: Bracket notation `[COV]` is confirmed safe in Python, JavaScript, and Go at line prefix position. Verification is needed for TypeScript generics, Go struct literals, Rust lifetime annotations, JSX elements, and C++ template syntax.

6. **Hybrid approach implementation**: The hybrid approach (pre-prompt summary + selective inline annotation) is theoretically optimal for multi-task sessions. An implementation specification -- coverage.json + source files as input, hybrid-annotated prompt as output -- is needed.

7. **GRACE automation pipeline**: The Soundness dimension requires automated test execution. A CI-integrated GRACE evaluator would enable continuous quality measurement. Design specification is an open deliverable.

### 6.3 Competitive and Strategic

8. **CoverUp file-level extension**: CoverUp v4 (May 2025) remains excerpt-scoped. Has the research group explored file-level annotation with modern context windows? Monitoring their publication pipeline would indicate competitive timing.

9. **Codecov AI roadmap**: Codecov has the coverage data, the LLM infrastructure, and the GitHub integration. If they add inline annotation to their AI features, it likely becomes the de facto standard. Establishing an open format before a commercial lock-in is strategically important.

10. **Coverage annotation as a standard protocol**: Beyond any single tool, coverage-annotated file output could become a protocol -- similar to how LSP standardized editor-server communication. A formal specification (marker syntax, density parameters, metadata headers) would enable interoperability across coverage tools, LLM providers, and IDE integrations.

---

## Appendix A: Quick-Reference Decision Flowchart

```
START: You have coverage data and want LLM analysis.

Q1: What is your primary goal?
  |
  |-- Enumerate gaps -> GAP DETECTION (Template 1)
  |     Density: HIGH, Format: inline [---]/[B:x/y], Guard: FM1
  |
  |-- Generate tests -> TEST GENERATION (Template 2)
  |     Density: MEDIUM-HIGH, Format: backward slice + exec annotations
  |     Guard: FM3, FM4. Use iterative dialogue.
  |
  |-- Assess risk -> RISK ASSESSMENT (Template 3)
  |     Density: LOW-MEDIUM, Format: function headers, Guard: FM2
  |
  |-- Improve structure -> REFACTORING (Template 4)
  |     Density: MEDIUM, Format: [B:x/y] on conditionals only
  |
  |-- Find dead code -> DEAD CODE (Template 6)
  |     Density: MEDIUM, Format: [FNX] flags, Guard: FM2 (CRITICAL)
  |
  |-- Plan sprint -> COVERAGE PLANNING (Template 5)
  |     Density: LOW, Format: aggregate table (NO inline), Guard: FM1
  |
  |-- Review PR change -> REGRESSION RISK (Template 7)
  |     Density: MEDIUM, Format: diff-aware delta, Guard: FM5

Q2: Is the file over 500 lines?
  |-- YES: Apply selective annotation (uncovered only) or backward slicing
  |-- NO: Full inline annotation is safe

Q3: Is the coverage data from the current commit?
  |-- YES: Proceed
  |-- NO: Add staleness guard (FM5) or re-measure coverage
```

## Appendix B: Annotation Token Overhead Reference

| Format | Tokens per Annotated Line | Example | Total Overhead (500-line file) |
|---|---|---|---|
| Minimal (`[+]`/`[-]`) | 2-3 | `[-]    5-> raise Error()` | 1,000-1,500 |
| Standard (`[+] x5`) | 4-5 | `[+] x5  3-> def foo():` | 2,000-2,500 |
| Branch (`[B:2/4]`) | 4-5 | `[B:2/4]  8-> if x > 0:` | 2,000-2,500 |
| Rich (`[~] T:3 F:0`) | 5-7 | `[~] T:3 F:0  8-> if x:` | 2,500-3,500 |
| Execution inline | 8-15 | `# (k) x=5, y=3` | 4,000-7,500 |
| Selective (uncovered only, ~20% of lines) | 4-5 on 100 lines | Mixed | 400-500 |

The selective approach (annotating only uncovered and partial-branch lines) achieves 70-85% token savings over exhaustive annotation while preserving 100% of the actionable signal for gap detection and test generation tasks.

## Appendix C: Complete Landscape Comparison

| Tool | Category | Encoding Strategy | Inline? | File-Level? | Branch Detail? |
|---|---|---|---|---|---|
| Codecov AI | Commercial | Report metadata | No | No | Unknown |
| SonarQube | Commercial | Dashboard | No | No | No |
| Codacy | Commercial | Issue-driven | No | No | No |
| Code Climate | Commercial | Analytics | No | No | No |
| Coveralls | Commercial | PR comments | No | No | No |
| Sentry Seer | Commercial | Prod traces | No | No | No |
| CoverUp | Research | Line tags in excerpts | Partial | No | Partial |
| Qodo Cover | Research | Cobertura + line list | Partial | No | No |
| TestGen-LLM | Research | Post-gen filter | No | No | No |
| SymPrompt | Research | Path constraints | No | No | Yes |
| HITS | Research | Method slices | No | No | No |
| TestWeaver | Research | Exec inline | Yes | No | Yes |
| LSPRAG | Research | LSP graph | No | No | No |
| VS Code Gutters | IDE | Visual gutter | Visual | Yes | Partial |
| IntelliJ | IDE | Visual gutter | Visual | Yes | Yes |
| Copilot @Test | IDE | Post-gen delta | No | Yes | No |
| **Proposed (cat-n)** | **LLM Tool** | **Line-prefix markers** | **Yes** | **Yes** | **Yes** |

The "Proposed" row is the only entry with Yes in all three columns: Inline, File-Level, and Branch Detail.

---

## Metrics Summary

```yaml
cluster: 3
title: "LLM Usage Patterns & Tool Landscape"
source_documents: 2
source_word_count: ~19,000
task_types_documented: 7
prompt_templates_created: 7
failure_modes_catalogued: 5
tools_compared: 17
grace_dimensions: 6
cot_patterns_referenced: 4
encoding_strategies_identified: 7
competitive_gap_confirmed: true
open_questions: 10
```

---

*Cluster 3 synthesized from depth-1 research documents by Fanin Knowledge Synthesizer*
*Tree: llm-code-coverage-representation*
*Source: 1-llm-reasoning-coverage-patterns.md + 1-existing-ai-coverage-tools.md*
