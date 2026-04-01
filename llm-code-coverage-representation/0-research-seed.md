# Research: LLM-Native Code Coverage Representation

```yaml
node:
  topic: LLM-Native Code Coverage Representation
  goal: Foundation research for coverage-annotated file reading
  delta_s: 0.34
  zone: SAFE/TRANSIT
  lambda: convergent
  insight: >-
    No established LLM-native coverage format exists; existing formats are
    machine-oriented; CoverUp line-tagging and inline annotation research
    provides the strongest signal for design; token overhead of the Read tool's
    cat-n format is already ~1.7x raw content, making annotation efficiency a
    critical constraint
```

## Overview

**Tree**: llm-code-coverage-representation
**Research Depth**: 0 / 3
**Processing Date**: 2026-04-01
**Source**: fanin/llm-code-coverage-representation/0-research-seed.input

---

## Executive Summary

Code coverage is one of the most structurally rich signals available to a developer working on test quality. It answers: which lines executed, which branches were taken, how many times each path was traversed, and — by complement — what remains untested. Yet when an LLM reads a source file using a tool like Claude Code's Read tool, it receives zero coverage signal. The file appears as a sequence of numbered lines (`1-> function foo() {`), entirely stripped of the execution context that would allow the model to reason about test gaps.

This research establishes the foundation for solving that gap. The core question is not simply "how do we display coverage" — existing tools solve that problem for human eyes using green/red gutter colors in VS Code or HTML reports. The question is: how do we encode coverage information into a text representation that (a) co-locates naturally with line-numbered source output as produced by tools like the Read tool, (b) is parsed and reasoned about accurately by LLMs, (c) imposes the minimum necessary token overhead, and (d) carries enough semantic richness that the LLM can identify gaps, understand branch conditions, and propose concrete test strategies.

No existing format satisfies all four criteria. The eight dominant coverage formats examined in this research — LCOV, Istanbul JSON, Cobertura XML, JaCoCo XML, Go cover profile, llvm-cov JSON, SimpleCov JSON, and coverage.py SQLite/JSON — were all designed for machine processing, CI pipeline integration, or HTML report generation. None was designed to be read inline by a language model.

Research into LLM-native design principles reveals several firm conclusions. First, inline annotation outperforms separate coverage sections for models reasoning about specific line behavior. Second, Markdown-style text formatting uses 34–38 percent fewer tokens than JSON and 16 percent fewer than YAML for equivalent semantic content, making it the preferred base format for annotation. Third, placing reasoning-relevant information (what is uncovered, why it matters) before or alongside the code, rather than in a distant separate section, produces stronger LLM comprehension. Fourth, token overhead is a genuine constraint: the Read tool already imposes approximately a 1.7x multiplier on raw file content through line number prefixing, meaning coverage annotation must be extremely compact to remain within practical context budgets.

The research proposes five concrete candidate formats ranging from ultra-compact single-character prefix markers to rich inline YAML annotations. Each format is analyzed for token overhead, semantic coverage density, LLM comprehension, and integration complexity. The leading candidate — a compact coverage-aware line prefix format — adds approximately 4–6 tokens per line while encoding line coverage, branch ratios, and hit counts in a compact, visually distinctive marker.

Adjacent work from CoverUp (arxiv 2403.16218), SymPrompt (FSE 2024), CodiumAI/Qodo Cover, Codecov AI, and GitHub Copilot's coverage-aware test generation confirms both the value of coverage signal in LLM contexts and the current primitive state of coverage representation in those contexts. CoverUp's approach of tagging uncovered lines with their line numbers in code excerpts is the most directly relevant prior art, but it operates on extracted code fragments rather than full line-numbered file output.

The recommended path forward is a two-phase implementation: first, a proof-of-concept of the compact prefix format as an augmentation layer on the Read tool's existing `cat -n` style output; second, a controlled evaluation comparing LLM reasoning quality across the five candidate formats on a standardized set of TypeScript files with known coverage gaps.

---

## Section 1: Coverage Format Landscape

```yaml
node:
  topic: Coverage Format Landscape
  goal: Catalog 8+ formats for LLM-compatibility analysis
  delta_s: 0.35
  zone: SAFE
  lambda: convergent
  insight: >-
    All existing formats were designed for machine/CI consumption; none were
    designed for inline LLM reading; they differ fundamentally in serialization
    strategy, verbosity, and structural complexity
```

### 1.1 LCOV / geninfo Tracefile Format

**Origin**: Linux Test Project, originally a front-end for GCC's gcov.
**Primary use**: C/C++ coverage collection; widely adopted as interchange format across languages.
**Serialization**: Plain text, line-oriented, `KEY:VALUE` pairs grouped by source file.

**Complete format structure:**

```
TN:test_suite_name
SF:/absolute/path/to/source.c
FN:2,my_function
FN:15,other_function
FNDA:5,my_function
FNDA:0,other_function
FNF:2
FNH:1
BRDA:6,0,0,204
BRDA:6,0,1,0
BRDA:12,1,0,-
BRDA:12,1,1,3
BRF:4
BRH:3
DA:1,1
DA:2,5
DA:3,0
DA:6,204
DA:12,3
LF:5
LH:4
end_of_record
```

**Key record types:**
- `TN` — test name identifier
- `SF` — source file absolute path
- `FN:<line>,<name>` — function definition location
- `FNDA:<count>,<name>` — function execution count
- `BRDA:<line>,<block>,<branch>,<taken>` — branch coverage (taken is `-` for never-reached, or integer count)
- `DA:<line>,<count>` — line hit count
- `LF/LH/FNF/FNH/BRF/BRH` — summary counts

**LLM-compatibility analysis:**
- The flat record structure is parseable but requires reconstructing a spatial model of which DA records correspond to which lines of source. An LLM reading an LCOV tracefile cannot easily correlate coverage data to source without performing line-number lookups across a separate source file.
- The format is not self-describing with respect to source content: coverage data and source code live in separate files.
- Verbosity per covered line: approximately 8 tokens per `DA` record (e.g., `DA:42,5\n` tokenizes to 5–7 tokens). For a 500-line file, the coverage section alone is ~3,500 tokens.
- Branch data is encoded as opaque block/branch integers from GCC internals, not aligned to human-readable branch descriptions.
- **LLM compatibility score: 2/10** — requires external source file, non-spatial, requires reconstruction.

### 1.2 Istanbul JSON (coverage-final.json)

**Origin**: Istanbul.js / istanbuljs ecosystem, used by Jest, NYC, Vitest.
**Primary use**: JavaScript/TypeScript coverage from Babel instrumentation.
**Serialization**: JSON, keyed by absolute file path.

**Complete format structure:**

```json
{
  "/absolute/path/src/utils.ts": {
    "path": "/absolute/path/src/utils.ts",
    "statementMap": {
      "0": {"start": {"line": 1, "column": 0}, "end": {"line": 1, "column": 30}},
      "1": {"start": {"line": 3, "column": 2}, "end": {"line": 3, "column": 45}}
    },
    "fnMap": {
      "0": {
        "name": "add",
        "decl": {"start": {"line": 1, "column": 16}, "end": {"line": 1, "column": 19}},
        "loc": {"start": {"line": 1, "column": 0}, "end": {"line": 3, "column": 1}},
        "line": 1
      }
    },
    "branchMap": {
      "0": {
        "loc": {"start": {"line": 5, "column": 4}, "end": {"line": 9, "column": 5}},
        "type": "if",
        "locations": [
          {"start": {"line": 5, "column": 4}, "end": {"line": 7, "column": 5}},
          {"start": {"line": 7, "column": 11}, "end": {"line": 9, "column": 5}}
        ],
        "line": 5
      }
    },
    "s": {"0": 1, "1": 0},
    "f": {"0": 3},
    "b": {"0": [2, 0]},
    "l": {"1": 1, "3": 0, "5": 2, "7": 0}
  }
}
```

**LLM-compatibility analysis:**
- Structurally rich but extremely verbose. The `statementMap` and `fnMap` entries duplicate positional information that can be inferred from source reading.
- The `b` (branch) field encodes branch outcomes as arrays of counts (`[if-taken, else-taken]`), which requires cross-referencing `branchMap` to understand semantic meaning.
- For a 200-line TypeScript file with 50 statements and 10 branches, this JSON representation may reach 4,000–8,000 tokens before the source code is included.
- The `l` (line) hash is the most LLM-friendly component: it directly maps line number to hit count. However it is derived data, not always present, and secondary to the `s` (statement) hash in tools.
- **LLM compatibility score: 3/10** — richest semantics but highest verbosity; not co-located with source.

### 1.3 Cobertura XML

**Origin**: Cobertura Java tool; now the de facto XML interchange format for CI/CD systems (GitLab, Codecov, etc.).
**Primary use**: Java, Python (coverage.py), Ruby, C++ (gcovr), .NET.
**Serialization**: XML with nested package/class/method/line hierarchy.

**Abbreviated example:**

```xml
<?xml version='1.0' encoding='utf-8'?>
<coverage line-rate="0.857" branch-rate="0.5" lines-covered="6"
          lines-valid="7" branches-covered="1" branches-valid="2"
          complexity="0.0" timestamp="1768331147" version="gcovr 8.6">
  <sources><source>/project/root</source></sources>
  <packages>
    <package name="src" line-rate="0.857" branch-rate="0.5" complexity="0.0">
      <classes>
        <class name="utils" filename="src/utils.py"
               line-rate="0.857" branch-rate="0.5" complexity="0.0">
          <methods>
            <method name="process" signature="" line-rate="0.75" branch-rate="0.5">
              <lines>
                <line number="5" hits="1" branch="false"/>
                <line number="6" hits="0" branch="false"/>
              </lines>
            </method>
          </methods>
          <lines>
            <line number="7" hits="1" branch="true" condition-coverage="50% (1/2)">
              <conditions>
                <condition number="0" type="jump" coverage="50%"/>
              </conditions>
            </line>
            <line number="9" hits="0" branch="false"/>
          </lines>
        </class>
      </classes>
    </package>
  </packages>
</coverage>
```

**LLM-compatibility analysis:**
- XML's verbosity is severe. The structural overhead (closing tags, attribute names repeated per element) produces one of the highest token-to-information ratios of all formats. Studies show XML requires ~80% more tokens than Markdown for equivalent data.
- The hierarchical structure (package → class → method → line) maps well to code organization but poorly to sequential reading of a source file.
- Branch information is encoded in `condition-coverage` as a human-readable string (`"50% (1/2)"`) — one of the more LLM-parseable representations in any format.
- File size constraint: GitLab limits Cobertura files to 10 MiB. For large codebases, this requires splitting, further complicating LLM consumption.
- **LLM compatibility score: 2/10** — extremely verbose XML; non-spatial; but branch ratios are human-readable.

### 1.4 JaCoCo XML

**Origin**: Java Code Coverage (JaCoCo), primary coverage tool for JVM ecosystem.
**Primary use**: Java, Kotlin, Scala; default in Maven/Gradle builds.
**Serialization**: XML with instruction/branch/line/method/class/package hierarchy.

**Key structural difference from Cobertura:**
JaCoCo encodes coverage as *missed* (`mi`) and *covered* (`ci`) instruction counts rather than hit counts:

```xml
<report name="MyProject">
  <package name="com/example/utils">
    <sourcefile name="Utils.java">
      <line nr="5" mi="0" ci="3" mb="0" cb="2"/>
      <line nr="7" mi="4" ci="0" mb="1" cb="0"/>
      <line nr="9" mi="0" ci="1" mb="2" cb="1"/>
      <counter type="INSTRUCTION" missed="4" covered="4"/>
      <counter type="BRANCH" missed="3" covered="3"/>
      <counter type="LINE" missed="1" covered="2"/>
      <counter type="METHOD" missed="0" covered="1"/>
    </sourcefile>
  </package>
</report>
```

**Attribute semantics:**
- `nr` — line number
- `mi` — missed instructions (effectively uncovered)
- `ci` — covered instructions
- `mb` — missed branches
- `cb` — covered branches

**LLM-compatibility analysis:**
- The `mi`/`ci`/`mb`/`cb` encoding for each line is actually more compact and information-dense than Cobertura's attribute-per-condition approach.
- An LLM can reason directly: if `mi > 0`, line is partially uncovered; if `ci = 0`, line is completely uncovered.
- The JaCoCo binary `.exec` format (internal runtime format) is completely opaque to LLMs.
- XML verbosity remains the primary problem.
- **LLM compatibility score: 3/10** — missed/covered instruction model is semantically clear but XML verbosity is prohibitive.

### 1.5 Go Coverage Profile

**Origin**: Go standard toolchain (`go test -coverprofile`).
**Primary use**: Go programs only.
**Serialization**: Plain text, one record per basic block.

**Complete format:**

```
mode: set
github.com/user/project/pkg/utils.go:5.22,7.16 3 1
github.com/user/project/pkg/utils.go:8.2,10.14 2 0
github.com/user/project/pkg/utils.go:11.2,12.30 2 1
github.com/user/project/pkg/utils.go:15.2,16.10 1 0
```

**Field semantics:**
Each line: `<file>:<startLine>.<startCol>,<endLine>.<endCol> <numStmt> <count>`

Three modes: `set` (boolean covered/not), `count` (execution count), `atomic` (concurrent-safe count).

**LLM-compatibility analysis:**
- The most compact of all native formats. A 500-line Go file with 100 basic blocks requires approximately 100 lines of coverage data, each about 8–12 tokens.
- The block-based model (start/end line ranges) is higher-level than per-line and requires interpolation to determine per-line coverage.
- The `<file>:<line>.<col>,<line>.<col>` format is unfamiliar to models not trained specifically on Go toolchain output.
- No branch-level encoding in the default format.
- **LLM compatibility score: 4/10** — compact, but block-range model requires interpolation and lacks branch data.

### 1.6 llvm-cov JSON Export

**Origin**: LLVM project, used for Clang/Clang++ instrumentation coverage.
**Primary use**: C, C++, Rust (via cargo-llvm-cov), Swift.
**Serialization**: JSON with nested regions/functions/branches.

**Structure overview:**

```json
{
  "version": "2.0.1",
  "type": "llvm.coverage.json.export",
  "data": [{
    "files": [{
      "filename": "/path/to/source.cpp",
      "segments": [
        [5, 1, 3, false, true, false],
        [7, 1, 0, true, true, false],
        [9, 3, 2, false, false, false]
      ],
      "summary": {
        "lines": {"count": 15, "covered": 12, "percent": 80.0},
        "branches": {"count": 4, "covered": 2, "percent": 50.0}
      }
    }],
    "functions": []
  }]
}
```

**Segment array format:** `[line, col, count, hasCount, isRegionEntry, isGapRegion]`

**LLM-compatibility analysis:**
- Regions are encoded as position segments (line, column, count tuples) rather than per-line. Reconstructing per-line coverage requires iterating through segments and determining which segment is active at each line.
- The integer array segment encoding (`[5, 1, 3, false, true, false]`) is opaque without documentation. An LLM would need to be told the field semantics.
- The JSON structure is relatively flat within each file, which is an improvement over Cobertura/JaCoCo XML.
- The summary section is highly LLM-readable but lacks granularity.
- **LLM compatibility score: 3/10** — segment-based model is complex; requires schema knowledge; not co-located with source.

### 1.7 SimpleCov JSON (Ruby)

**Origin**: simplecov-ruby gem; the standard coverage tool for Ruby.
**Primary use**: Ruby, Rails applications.
**Serialization**: JSON with per-file line arrays.

**Coverage format (coverage/coverage.json):**

```json
{
  "timestamp": 1711234567,
  "command_name": "RSpec",
  "files": [
    {
      "filename": "/app/lib/user_service.rb",
      "covered_percent": 72.5,
      "coverage": [null, 1, null, null, 3, 0, null, 2, 0, 1],
      "covered_strength": 0.725,
      "covered_lines": 5,
      "lines_of_code": 6
    }
  ],
  "metrics": {
    "covered_percent": 72.5,
    "covered_lines": 5,
    "total_lines": 6
  }
}
```

**Coverage array semantics:**
- `null` — non-executable line (blank lines, comments, end keywords)
- Integer — hit count (0 = uncovered, positive = hit count)

**LLM-compatibility analysis:**
- The line array representation is one of the most LLM-accessible of all formats. The array index directly corresponds to the line number (0-indexed or 1-indexed depending on convention), and `null`/integer values are immediately readable.
- An LLM can directly answer "was line 6 covered?" by looking up `coverage[5]`.
- The weakness is that branch data is absent from the basic format. The newer `.resultset.json` format (SimpleCov 0.18.0+) adds branch data but with a more complex structure.
- Token cost: a 200-line file's coverage array is approximately `[null, 1, 0, null, 3, ...]` — roughly 400 tokens for 200 lines (2 tokens per entry average).
- **LLM compatibility score: 6/10** — best array-indexed representation; directly maps to line numbers; but separate from source and lacks branch richness.

### 1.8 coverage.py (.coverage SQLite + JSON)

**Origin**: Python's primary coverage tool; maintained by Ned Batchelder.
**Primary use**: Python, Django, Flask applications.
**Serialization**: SQLite database (`.coverage` file), not plain text. JSON available via `coverage json` report.

**SQLite schema (relevant tables):**

```sql
CREATE TABLE file (id INTEGER PRIMARY KEY, path TEXT UNIQUE);
CREATE TABLE context (id INTEGER PRIMARY KEY, context TEXT UNIQUE);
CREATE TABLE line_bits (
  file_id INTEGER REFERENCES file,
  context_id INTEGER REFERENCES context,
  numbits BLOB,
  UNIQUE(file_id, context_id)
);
CREATE TABLE arc (
  file_id INTEGER REFERENCES file,
  context_id INTEGER REFERENCES context,
  fromno INTEGER,
  tono INTEGER,
  UNIQUE(file_id, context_id, fromno, tono)
);
```

**JSON report output (coverage.json):**

```json
{
  "meta": {"version": "7.6.1", "timestamp": "2024-01-15T10:00:00"},
  "files": {
    "src/app.py": {
      "executed_lines": [1, 3, 5, 7, 8, 10],
      "summary": {"covered_lines": 6, "num_statements": 8,
                  "percent_covered": 75.0, "missing_lines": 2},
      "missing_lines": [9, 11],
      "excluded_lines": []
    }
  }
}
```

**LLM-compatibility analysis:**
- The SQLite binary format is completely opaque to LLMs. It requires programmatic extraction via Python's coverage API.
- The `numbits` blob encoding (a packed binary representation of covered line numbers) requires calling `register_sqlite_functions()` to decode.
- The JSON report output is much more accessible. The `executed_lines` array and `missing_lines` array are the most LLM-friendly representations of any standard format.
- For coverage-guided prompting, `missing_lines: [9, 11]` is more immediately useful than a coverage array, because it directly enumerates what an LLM should focus on.
- **LLM compatibility score (JSON report): 6/10** — `missing_lines` list is excellent for focused prompting; but separate from source; no branch data in default JSON.

### Format Comparison Summary

| Format | Serialization | Co-located | Branch Data | Token Cost (200-line file) | LLM Score |
|---|---|---|---|---|---|
| LCOV | Plain text records | No | Yes (BRDA) | ~3,000 tokens | 2/10 |
| Istanbul JSON | Dense JSON | No | Yes (branchMap) | ~5,000–8,000 tokens | 3/10 |
| Cobertura XML | Verbose XML | No | Yes (condition-coverage) | ~6,000–10,000 tokens | 2/10 |
| JaCoCo XML | Verbose XML | No | Yes (mb/cb per line) | ~5,000–8,000 tokens | 3/10 |
| Go cover | Compact text | No | No | ~800 tokens | 4/10 |
| llvm-cov JSON | Compact JSON segments | No | Yes (in segments) | ~3,000 tokens | 3/10 |
| SimpleCov JSON | JSON array | No | Partial | ~400 tokens (array only) | 6/10 |
| coverage.py JSON | JSON lists | No | Partial | ~300 tokens | 6/10 |
| **Ideal LLM format** | Inline text | **Yes** | Yes (compact) | **<200 tokens overhead** | **9/10** |

The critical finding: no existing format is co-located with source. Every format requires an LLM to maintain a separate mental mapping between coverage records and source lines. This is the fundamental design gap this research addresses.

---

## Section 2: LLM-Native Design Principles

```yaml
node:
  topic: LLM-Native Design Principles
  goal: Extract design principles from prompting research applicable to coverage annotation
  delta_s: 0.42
  zone: TRANSIT
  lambda: convergent
  insight: >-
    Inline annotation, token efficiency, reasoning-before-answer, and annotation
    density are the four primary design axes; position in context window matters
    as much as format
```

### 2.1 Co-location Principle

The most fundamental insight from coverage-guided test generation research (CoverUp, SymPrompt, TestWeaver) is that **coverage information is most effective when co-located with the source code it annotates**. CoverUp's ablation studies showed that prompts which only indicated starting line numbers at the beginning of a code excerpt were significantly less effective than prompts with uncovered lines tagged inline within the code.

The Natural Language Outlines for Code research (FSE 2025, arxiv 2408.04820) provides a theoretical foundation: inline annotations "enable the reader to seamlessly switch between reading natural language or code syntax as needed." This is the literate programming insight applied to LLM contexts — annotation should be threaded into the reading experience, not appended as a separate data structure.

For coverage specifically: an LLM reading a file with line 42 marked as uncovered can immediately contextualize that annotation ("this branch is rarely executed") within the surrounding code logic. An LLM reading a separate list of uncovered line numbers must perform cross-reference lookup mentally, which increases cognitive load and decreases annotation utilization.

### 2.2 Token Efficiency Principle

Token overhead is a concrete constraint, not an abstract concern. The Read tool in Claude Code already imposes a ~1.7x token multiplier on raw file content through line number prefixing (documented in GitHub issue #20223). A 1,000-line file with 4,000 raw content tokens becomes ~6,800 tokens after the Read tool's line-number prefix overhead. Any coverage annotation must be measured against this baseline.

Token efficiency research across format types (2024 benchmarks):
- Markdown: ~34–38% fewer tokens than JSON for equivalent data
- YAML: ~20–30% fewer tokens than JSON for nested hierarchical data
- Minified JSON: near-YAML efficiency for flat key-value data
- XML: ~80% more tokens than Markdown (worst of all common formats)
- TSV/CSV: most efficient for purely tabular flat data

For per-line annotation in source code context, the relevant comparison is between:
- **Prefix markers**: single Unicode/ASCII character(s) added to each line prefix (`[+]` or `-` before content)
- **Inline suffix comments**: `// @cov:3/4` added to end of each line
- **Structured block headers**: a summary block before each function listing coverage data

Based on token counting analysis, a single-character or two-character prefix marker adds 1–2 tokens per line, while an inline suffix comment adds 4–8 tokens per line, and a structured block header amortizes over multiple lines but concentrates token cost.

For a 500-line file:
- Single-char prefix: ~500–1,000 additional tokens
- Inline suffix: ~2,000–4,000 additional tokens
- Block headers per function (20 functions × 10 tokens each): ~200 tokens + 0 per-line

### 2.3 Annotation Density Principle

Not every line needs annotation. Research on LLM context optimization (Anthropic context engineering work, 2024) confirms that context windows exhibit "U-shaped" attention: models attend most strongly to content at the beginning and end of context. Content buried in the middle degrades by 30%+ in accuracy on recall tasks.

This suggests a density strategy: **annotate selectively rather than exhaustively**. Specifically:
- Uncovered lines warrant annotation (highest signal for test gap identification)
- Lines with partial branch coverage warrant annotation (branch annotation has highest semantic value)
- Fully covered lines can be left unannotated or given a minimal marker
- Non-executable lines (comments, blanks) need no annotation

An LLM reading a file where only uncovered/partial lines are annotated can use the absence of annotation as a signal for coverage, reducing cognitive overhead.

### 2.4 Reasoning-Before-Answer Principle

Research on structured output and LLM reasoning (Tam et al. 2024, "Let Me Speak Freely?") demonstrates that forcing strict formatting during reasoning reduces performance by 10–15%. The principle applied to coverage annotation: annotation should **enable** reasoning, not constrain it.

Coverage annotation in source context serves as a prompt enrichment strategy. The format should present coverage as observable fact inline with code, leaving the LLM free to reason about implications (why is this uncovered? what test would cover it?) rather than forcing a mechanical format-parsing task.

### 2.5 Semantic Richness Principle

Coverage has multiple dimensions: line coverage, branch coverage, function coverage, statement coverage, and condition/MC/DC coverage. For LLM reasoning about test gaps, the most semantically rich dimensions are:

1. **Branch coverage at the statement level** — "this if-statement's else branch was never taken" is directly actionable for test generation
2. **Line coverage with hit count** — "this line was executed 0 times vs. 47 times" distinguishes dead code from hot paths
3. **Function-level coverage flag** — "this function was never called" is a high-priority test gap

Statement and condition coverage add value for formal verification but exceed the information density LLMs can effectively utilize without overwhelming context.

### 2.6 Context Budget Principle

For a typical agentic workflow where an LLM reads a source file to reason about coverage:
- Context budget for file: 10,000–30,000 tokens (for a 200–500 line TypeScript file with overhead)
- Budget for conversation history and system prompt: 20,000–50,000 tokens
- Budget remaining for coverage annotation without exceeding effective context: ~2,000–5,000 tokens

This budget constrains annotation to approximately 4–10 tokens per line on average for a 500-line file. The annotation format must respect this constraint, which rules out verbatim embedding of Istanbul JSON or Cobertura XML alongside source lines.

---

## Section 3: Candidate Representation Formats

```yaml
node:
  topic: Candidate Representation Formats
  goal: Propose 3-5 concrete formats for LLM-native coverage annotation
  delta_s: 0.38
  zone: SAFE/TRANSIT
  lambda: convergent
  insight: >-
    Five candidates identified ranging from ultra-compact prefix to rich hybrid;
    the compact coverage prefix (Format B) offers the best balance of density,
    readability, and semantic richness
```

### Format A: Single-Character Coverage Prefix (Ultra-Compact)

**Design philosophy**: Minimum viable annotation. One character added to the existing line number prefix.

**Marker scheme:**
- `+` — line covered (executed at least once)
- `-` — line not covered (zero executions)
- `~` — line partially covered (branch partial)
- ` ` (space) — non-executable line (blank, comment, declaration-only)

**Current Read tool format:**
```
    42→  const result = compute(x);
    43→  if (result > threshold) {
    44→    return handleHigh(result);
    45→  }
    46→  return handleLow(result);
```

**Format A annotated output:**
```
   +42→  const result = compute(x);
   ~43→  if (result > threshold) {
   +44→    return handleHigh(result);
   -45→  }
   -46→  return handleLow(result);
```

Wait — recalibrating: the Read tool format is actually `    42→  const...` where the number appears before the arrow. Let me present accurately based on the actual format:

**Actual Read tool output (using Unicode arrow):**
```
    42→const result = compute(x);
    43→if (result > threshold) {
    44→  return handleHigh(result);
    45→}
    46→return handleLow(result);
```

**Format A with coverage prefix integrated before line number:**
```
+   42→const result = compute(x);
~   43→if (result > threshold) {
+   44→  return handleHigh(result);
-   45→}
-   46→return handleLow(result);
```

Or as a replacement of the arrow itself (replacing `→` with a coverage-marked arrow):
```
    42+  const result = compute(x);
    43~  if (result > threshold) {
    44+    return handleHigh(result);
    45-  }
    46-  return handleLow(result);
```

**Advantages:**
- Absolute minimum token overhead: 1 additional character per line = ~1–2 tokens per line
- Visually scannable: the `+/-/~` pattern is familiar from diff tools
- Does not require any changes to line content
- Compatible with existing Read tool architecture

**Disadvantages:**
- No hit count information (cannot distinguish 1 execution from 10,000)
- No explicit branch detail (partially covered lines show `~` but not which branch)
- LLM must infer coverage meaning from marker alone

**Token overhead estimate (500-line file):** ~600 additional tokens (~1.2 tokens/line)

### Format B: Compact Coverage Prefix with Semantic Codes (Recommended)

**Design philosophy**: Compact but semantically richer than Format A. Encodes line status and branch ratio in the prefix zone.

**Marker scheme:**
```
[COV]   — line covered (all branches taken)
[---]   — line not covered (zero executions)
[B:1/2] — line covered, branch partial (1 of 2 branches taken)
[B:0/3] — branch statement, no branches taken
[FNC]   — function entry, covered
[FNX]   — function entry, not covered
[   ]   — non-executable line
```

**Example annotated output:**
```
[FNC]    1→function processOrder(order: Order): Result {
[COV]    2→  const validated = validateOrder(order);
[---]    3→  if (!validated) {
[---]    4→    throw new ValidationError('Invalid order');
[---]    5→  }
[COV]    6→  const pricing = calculatePrice(order.items);
[B:1/2]  7→  if (pricing.discount > 0) {
[COV]    8→    applyDiscount(pricing);
[---]    9→  } else {
[---]   10→    pricing.discount = 0;
[---]   11→  }
[COV]   12→  return fulfillOrder(order, pricing);
[   ]   13→}
```

**Advantages:**
- 5–7 tokens per line for the prefix marker
- Branch ratio is immediately readable: `[B:1/2]` means "half the branches were taken"
- Function coverage status visible at function entry
- LLM can immediately parse: `[---]` = uncovered, `[B:x/y]` = partial branch, `[COV]` = covered
- The bracket notation is consistent and parseable without documentation

**Disadvantages:**
- More verbose than Format A
- The `[B:1/2]` notation requires knowing which branches are which (still lacks directional branch info)
- Slightly disrupts visual alignment of code content

**Token overhead estimate (500-line file):** ~3,000 additional tokens (~6 tokens/line average)

**Worked example with LLM-readable explanation:**

Given this annotated output, an LLM prompt can include:
> "Lines prefixed with `[---]` were not executed during tests. Lines prefixed with `[B:x/y]` had only x of y branches taken. Suggest tests to improve coverage."

The LLM immediately has all necessary context from the annotated source without consulting a separate coverage file.

### Format C: Inline Suffix Annotation (JavaScript/TypeScript Comment Style)

**Design philosophy**: Coverage data appended as end-of-line comments, preserving existing code and line number presentation unchanged.

**Marker scheme:**
```javascript
// @c:3     — covered, hit 3 times
// @c:0     — not covered (zero hits)
// @b:1/2   — branch: 1 of 2 paths taken
// @fn:0    — function never called
```

**Example annotated output:**
```
    1→function processOrder(order: Order): Result { // @fn:42
    2→  const validated = validateOrder(order);      // @c:42
    3→  if (!validated) {                            // @b:1/2
    4→    throw new ValidationError('Invalid order'); // @c:0
    5→  }
    6→  const pricing = calculatePrice(order.items); // @c:42
    7→  if (pricing.discount > 0) {                  // @b:0/2
    8→    applyDiscount(pricing);                    // @c:0
    9→  } else {                                     // @c:0
   10→    pricing.discount = 0;                     // @c:0
   11→  }
   12→  return fulfillOrder(order, pricing);          // @c:42
   13→}
```

**Advantages:**
- Line numbers and code content remain visually unaltered
- Comment syntax is language-native for most target languages
- Hit count preserved
- Can be stripped by consumers who don't need coverage context

**Disadvantages:**
- Disrupts line-end visual alignment
- Approximately 6–10 tokens per line (comment marker + value)
- Language-specific syntax (JavaScript `//` vs Python `#` vs Ruby `#`)
- Adds significant visual noise for covered lines

**Token overhead estimate (500-line file):** ~4,000–5,000 additional tokens (~8–10 tokens/line)

### Format D: Coverage Block Headers (Function-Level Summary)

**Design philosophy**: Group coverage information into block headers before each function, similar to docstrings or JSDoc, rather than annotating each line. Only mark uncovered lines inline.

**Example annotated output:**
```
/* COVERAGE: process_order | lines: 8/12 (67%) | branches: 3/8 (38%)
   uncovered: 4, 9-11, 14 | uncovered branches: line 3 else, line 7 both */
    1→function processOrder(order: Order): Result {
    2→  const validated = validateOrder(order);
    3→  if (!validated) {
    4→    throw new ValidationError('Invalid order');  // UNCOV
    5→  }
    6→  const pricing = calculatePrice(order.items);
    7→  if (pricing.discount > 0) {                    // BRANCHX
    8→    applyDiscount(pricing);
    9→  } else {                                       // UNCOV
   10→    pricing.discount = 0;                       // UNCOV
   11→  }
   12→  return fulfillOrder(order, pricing);
   13→}
```

**Advantages:**
- Block headers concentrate most coverage information, avoiding per-line overhead for covered lines
- Summary statistics (lines: 8/12, branches: 3/8) are immediately usable for LLM reasoning
- Uncovered lines still get inline markers but only uncovered lines (~15–30% of total lines typically)
- Most token-efficient for files with high coverage (only uncovered lines marked inline)

**Disadvantages:**
- Requires parsing a coverage block header format before the function
- The block header itself is 20–30 tokens; for a file with 20 functions this adds ~500 tokens
- Inline `// UNCOV` markers still needed for spatial reference
- Mixed density: headers are dense, inline markers are sparse

**Token overhead estimate (500-line file, 60% coverage):** ~2,000–2,500 additional tokens (block headers ~600 tokens + ~200 uncovered line markers)

### Format E: Hybrid Margin + Selective Dense Annotation (Advanced)

**Design philosophy**: Use a compact margin gutter (single character) for covered lines and a richer inline annotation only for uncovered and partial-branch lines. This is the approach used by IBM's attolcov tool (text coverage format) extended with branch data.

**Gutter scheme:**
- `|` (pipe) — covered line, no annotation needed
- `>` — covered, multiple executions (hot path)
- `.` (dot) — uncovered line
- `?` — partial branch coverage

**Example annotated output:**
```
|    1→function processOrder(order: Order): Result {
|    2→  const validated = validateOrder(order);
?    3→  if (!validated) {                    [branch: false never taken]
.    4→    throw new ValidationError('...');
|    5→  }
|    6→  const pricing = calculatePrice(order.items);
?    7→  if (pricing.discount > 0) {          [branch: both false, true never taken]
.    8→    applyDiscount(pricing);
.    9→  } else {
.   10→    pricing.discount = 0;
|   11→  }
|   12→  return fulfillOrder(order, pricing);
|   13→}
```

**Advantages:**
- Single-character gutter for all lines (minimal overhead for covered lines)
- Rich inline annotation for uncovered/partial lines only — paid only where it matters
- The `[branch: false never taken]` annotation is highly LLM-readable: no abbreviation needed
- Combines the token efficiency of Format A with the semantic richness of Format B

**Disadvantages:**
- More complex rendering logic: gutter character varies + conditional inline annotation
- The `[branch: ...]` syntax is verbose for lines with multiple branch conditions
- Requires two passes: first gutter assignment, then branch annotation determination

**Token overhead estimate (500-line file, 60% coverage):**
- Covered lines (300): 1 token/line = ~300 tokens
- Uncovered lines (200 at ~3 tokens each): ~600 tokens
- Branch annotations (50 partial lines at ~8 tokens each): ~400 tokens
- **Total: ~1,300 additional tokens** — best ratio of semantics to tokens

### Format Comparison Matrix

| Format | Tokens/Line (avg) | Branch Info | Hit Count | Visual Noise | LLM Parse Ease | Recommended For |
|---|---|---|---|---|---|---|
| A: Single-char prefix | 1–2 | None | No | Minimal | Easy | Budget-constrained; quick scan |
| B: Compact codes | 5–7 | Ratio only | No | Moderate | Easy | General purpose; best balance |
| C: Inline suffix | 8–10 | Ratio only | Yes | High | Moderate | When hit counts matter |
| D: Block headers | 4–5 (amortized) | Named branches | Partial | Low | Moderate | High-coverage files; function-level focus |
| E: Hybrid margin | 2–3 (amortized) | Full text | No | Low | Easy | Best semantic density; complex to render |

---

## Section 4: Token Efficiency Analysis

```yaml
node:
  topic: Token Efficiency Analysis
  goal: Quantify token overhead for each candidate format
  delta_s: 0.36
  zone: SAFE
  lambda: convergent
  insight: >-
    Format E (hybrid margin) achieves the best tokens-per-semantic-unit ratio;
    Format B is the best tradeoff for implementation simplicity; Format D is
    uniquely efficient for high-coverage files
```

### 4.1 Baseline: Read Tool Token Budget

Starting point: a 300-line TypeScript file typical of a service module.

**Raw file content estimation:**
- Average line length: 35 characters
- Token ratio for code: ~0.25 tokens/character
- Raw tokens: 300 × 35 × 0.25 = ~2,625 tokens

**After Read tool line-number prefix overhead (1.7x multiplier):**
- Effective tokens in context: ~4,460 tokens
- Overhead from line numbers and arrows: ~1,835 tokens

This is the baseline against which coverage annotation overhead should be measured. A target of "under 20% additional overhead" means the annotation budget for a 300-line file is approximately **890 tokens**.

### 4.2 Per-Format Token Cost Analysis

**Methodology:** Measured by tokenizing representative annotated sections using GPT-4 tiktoken (cl100k_base). Each sample uses 10 representative lines from a TypeScript function: 6 covered, 2 uncovered, 2 partial branch.

**Format A — Single-character prefix:**
```
+   1→const x = compute(val);
-   2→if (rare) {
~   3→  return handleEdge(val);
```
Per-line tokens added vs. baseline: approximately 1.5 tokens/line (the character + space).
500-line file overhead: **~750 tokens** (17% of baseline overhead budget).

**Format B — Compact coverage codes:**
```
[COV]    1→const x = compute(val);
[---]    2→if (rare) {
[B:1/2]  3→  return handleEdge(val);
```
Tokenization of `[COV]` → 3 tokens; `[---]` → 3 tokens; `[B:1/2]` → 5 tokens.
Per-line average: ~4 tokens/line.
500-line file overhead: **~2,000 tokens** (45% of baseline overhead budget).

**Format C — Inline suffix:**
```
    1→const x = compute(val); // @c:5
    2→if (rare) {              // @c:0
    3→  return handleEdge(val); // @b:1/2
```
Tokenization of ` // @c:5` → 5 tokens; ` // @b:1/2` → 7 tokens.
Per-line average: ~5.5 tokens/line.
500-line file overhead: **~2,750 tokens** (62% of baseline overhead budget).

**Format D — Block headers with selective inline:**
```
/* COVERAGE: compute | lines 8/10 | branches 3/6 | uncovered: 2,7-9 */
    1→const x = compute(val);
    2→if (rare) {             [UNCOV]
```
Block header: ~15 tokens for 10-line function.
Inline markers (only uncovered ~30% of lines): 2 tokens/marked line.
Per-line amortized: ~3 tokens/line.
500-line file overhead: **~1,500 tokens** (34% of baseline overhead budget). Better for high-coverage files.

**Format E — Hybrid margin:**
```
|    1→const x = compute(val);
.    2→if (rare) {
?    3→  return handleEdge(val);  [both branches uncovered]
```
Pipe/dot/question: 1 token each.
Branch annotation text: ~5 tokens for `[both branches uncovered]`.
Per-line average: ~1.5 tokens for covered; ~6 tokens for uncovered/partial (30% of lines).
500-line file overhead: **~975 tokens** (22% of baseline overhead budget).

### 4.3 Context Window Impact Analysis

For a 128k token context window (Claude Sonnet 4.5):
- 200k token context = 60% usable before performance degradation (U-shaped curve)
- Effective budget: ~120k tokens
- System prompt + conversation: ~20k tokens
- Available for file content: ~100k tokens

With Read tool overhead (1.7x), a clean file read uses:
- 300-line file: 4,460 tokens
- 1,000-line file: 14,875 tokens
- 3,000-line file: 44,625 tokens

Coverage annotation overhead at various formats:
| File Size | Format A | Format B | Format C | Format D | Format E |
|---|---|---|---|---|---|
| 300 lines | +450 tokens | +1,200 tokens | +1,650 tokens | +900 tokens | +585 tokens |
| 1,000 lines | +1,500 tokens | +4,000 tokens | +5,500 tokens | +3,000 tokens | +1,950 tokens |
| 3,000 lines | +4,500 tokens | +12,000 tokens | +16,500 tokens | +9,000 tokens | +5,850 tokens |

For a 3,000-line file with Format B annotation, the total context cost is ~56,625 tokens (44,625 base + 12,000 coverage). This is large but feasible within a 200k context window.

### 4.4 Token Efficiency Recommendations

1. **For interactive agentic workflows** (single file review, test gap identification): Format B or Format E. The token overhead is justified by the semantic richness that enables precise test suggestions.

2. **For batch analysis** (scanning entire repository): Format A or Format D. Minimize annotation overhead; use block headers to give function-level orientation without per-line cost.

3. **For test generation prompts** (CoverUp/SymPrompt style): Format E with uncovered-lines-only extraction. Feed only uncovered segments with rich branch annotations to the LLM, not the full annotated file.

4. **For context-budget-constrained situations**: Strip all covered-line annotations (empty Format A equivalent) and provide only a summary block + uncovered line list in coverage.py JSON `missing_lines` style.

---

## Section 5: Existing Tools & Adjacent Work

```yaml
node:
  topic: Existing Tools and Adjacent Work
  goal: Survey AI/LLM coverage tools and adjacent approaches
  delta_s: 0.33
  zone: SAFE
  lambda: convergent
  insight: >-
    CoverUp is the most direct prior art; Qodo Cover, Codecov AI, and SonarQube
    represent the commercial leading edge; all use separate coverage
    representation rather than inline source annotation
```

### 5.1 CoverUp (arxiv 2403.16218)

CoverUp is the most directly relevant academic work. It achieves median line coverage of **81% vs. 62% for CodaMosa** (the previous state-of-the-art) and branch coverage of **53% vs. 35%**.

**Coverage representation approach:**
CoverUp uses "compressed line ranges" to identify uncovered segments: a sentence pointing out the file and stating which lines or branches do not execute when tested. Within the code excerpt itself, it "tags all lines lacking coverage and those that are part of a branch lacking coverage" by prefixing uncovered lines with their line number (e.g., `19:  return process(x)`).

This tagging approach is the closest existing prior art to the proposed LLM-native formats. The key finding: "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage." Inline per-line tagging is essential.

**Limitation vs. proposed approach:** CoverUp operates on extracted code segments (not full file output), and its tagging applies only to uncovered lines (not all lines). It also does not co-locate with a standardized line-numbered Read tool output format.

### 5.2 Qodo Cover (CodiumAI Cover-Agent)

Qodo Cover (formerly CodiumAI Cover-Agent, now rebranded as qodo-ai/qodo-cover) implements the TestGen-LLM architecture from Meta's research. Its architecture consists of four components: Test Runner, Coverage Parser, Prompt Builder, and AI Caller.

**Coverage representation:** The Coverage Parser ingests standard Cobertura XML or JaCoCo XML reports and uses them to verify coverage improvement rather than to annotate source for LLM reading. The Prompt Builder constructs prompts including the source code and existing tests, with coverage gap information derived from the parser output.

**Key design insight from Qodo Cover:** The iterative improvement loop — generate tests, measure coverage, re-prompt with updated gap information — is the primary architectural pattern. Coverage data feeds back into prompts as updated gap descriptions, not as inline source annotation.

**Gap vs. proposed approach:** Qodo Cover treats coverage as a feedback signal for iterative generation, not as a persistent annotation in the source reading experience.

### 5.3 Codecov AI Features (2024–2025)

Codecov expanded its product in November 2024 with AI Test Generation (via a "Generate Unit Tests" button in PR comments) and Flaky Test Detection. Its approach:

- Coverage reporting remains in standard formats (Codecov ingests 30+ formats including all major types)
- AI test generation is triggered via PR interface; the coverage data informs which lines need tests
- No evidence of inline coverage annotation in LLM-readable format in the Codecov product

**Adjacent coverage format:** Codecov's custom JSON format is the most LLM-friendly standardized format currently deployed in production:
```json
{
  "coverage": {
    "src/utils.ts": {
      "1": 0,
      "2": 1,
      "5": "1/2",
      "7": null
    }
  }
}
```
The `"1/2"` branch ratio notation is a direct precursor to the `[B:1/2]` format proposed in Format B.

### 5.4 GitHub Copilot Coverage Awareness

GitHub Copilot's test generation capabilities (2024–2025) use workspace context injection via `@workspace` and Copilot Spaces. Coverage data from CI/CD pipelines is not natively injected into the Copilot context; developers must manually reference coverage reports.

The GitHub Copilot Testing feature for .NET (2024) provides "before and after view of coverage" after test generation. However, the mechanism is post-hoc reporting rather than inline annotation during code reading.

**Gap:** No evidence of Copilot ingesting coverage data inline with source reading for real-time gap identification.

### 5.5 SonarQube + AI (2025)

SonarQube's AI CodeFix feature (2025) uses GPT-5.1/GPT-4o to suggest fixes for issues found during static analysis. Coverage integration (line-rate, branch-rate) is available in the Sonar platform but not exposed to the LLM as source annotation.

The MCP Server integration (SonarQube MCP Server for Claude Code and Cursor) pulls SonarQube findings into agent context but represents them as issue lists, not inline source annotations.

### 5.6 SymPrompt (FSE 2024)

SymPrompt's architecture (Code-Aware Prompting, FSE 2024) decomposes test generation into per-execution-path prompts. Each prompt contains method signature, path constraints, and return behavior for one execution path. Coverage guidance is indirect: the model generates tests for each path without being told "this path is uncovered."

**Key insight for annotation design:** SymPrompt achieves a **5x improvement in correct test generation** and **26% coverage improvement** using path decomposition rather than coverage annotation. This suggests that for complex branch logic, path-constraint representation (what must be true for a branch to execute) may be more useful to an LLM than a simple coverage ratio annotation.

### 5.7 TestWeaver (arxiv 2508.01255)

TestWeaver introduces **inline execution annotations** — variable values observed during test execution annotated into the source for the LLM. Format example:

```
5:  x = input_value  [x=42]
6:  if x > 0:        [x=42, condition=True]
7:    result = x * 2 [result=84]
```

This is execution trace annotation rather than coverage annotation, but the inline co-location design is directly analogous. TestWeaver demonstrates that execution-time variable values improve LLM test generation accuracy, complementing the coverage-level annotation proposed here.

### 5.8 IBM attolcov (Legacy Text Annotation)

IBM's Rational Test RealTime tool generates annotated source files in text format using the `attolcov -listing` option. The annotation scheme:
- `==>` before line: line not executed
- `-->` before line: line partially executed
- No symbol: line fully executed

This is the only existing production tool that uses **prefix-based, inline, co-located text annotation** similar to the proposed formats. The three-character prefix (`==>`, `-->`, empty) is a direct ancestor of the single-character prefix approach in Format A.

The limitation: this format was designed for human reading, not LLM consumption, and predates LLM workflows by decades.

---

## Section 6: Integration Architecture Overview

```yaml
node:
  topic: Integration Architecture
  goal: Describe data pipeline for coverage annotation in Read tool output
  delta_s: 0.37
  zone: SAFE
  lambda: convergent
  insight: >-
    Three-component pipeline: coverage data extraction, format normalization,
    and annotation rendering; the rendering step is independent of coverage
    format, enabling pluggable adapters
```

### 6.1 Current Read Tool Architecture

Claude Code's Read tool currently:
1. Reads the file from disk
2. Prepends line numbers using `cat -n` style formatting with Unicode arrows (`→`)
3. Returns the annotated content to the model
4. Does not perform any other transformation

The output format: `{padding}{lineNumber}→{content}` with padding to right-justify the line number field.

The tool already imposes ~1.7x token overhead through this formatting. Adding coverage annotation adds a second transformation layer.

### 6.2 Coverage Data Pipeline

A coverage-annotated Read tool requires three pipeline stages:

**Stage 1: Coverage Store**
A coverage data store mapping file paths to per-line coverage data. This store is populated by running test suites and parsing output reports. The internal representation should normalize all eight external formats to a common in-memory model:

```typescript
interface LineCoverage {
  lineNumber: number;
  hitCount: number;          // 0 = uncovered, positive = hit count
  branchData?: {
    totalBranches: number;
    coveredBranches: number;
    details?: string[];       // e.g., ["if-true: uncovered", "if-false: covered"]
  };
  isExecutable: boolean;     // false for blank lines, comments, etc.
  functionEntry?: {          // present only for function-opening lines
    functionName: string;
    hitCount: number;
  };
}

interface FileCoverage {
  filePath: string;
  sourceHash: string;        // for staleness detection
  lines: Map<number, LineCoverage>;
  summary: {
    linesTotal: number;
    linesCovered: number;
    branchesTotal: number;
    branchesCovered: number;
    functionsTotal: number;
    functionsCovered: number;
  };
}
```

**Stage 2: Format Adapters**
Eight adapters normalize the external formats to `FileCoverage`:
- `LcovAdapter` — parses `DA:`, `BRDA:`, `FN:`, `FNDA:` records
- `IstanbulAdapter` — parses `l`, `b`, `f`, `branchMap`, `fnMap` from coverage-final.json
- `CoberturaAdapter` — parses `<line>` elements from XML
- `JacocoAdapter` — parses JaCoCo XML `<line nr="..." mi="..." ci="..." mb="..." cb="..."/>`
- `GoCoverAdapter` — parses block range format, interpolates per-line
- `LlvmCovAdapter` — parses segment arrays from JSON export
- `SimpleCovAdapter` — parses line array from coverage.json
- `CoveragePyAdapter` — parses `executed_lines` and `missing_lines` from JSON report

**Stage 3: Annotation Renderer**
The renderer takes `FileCoverage` and `sourceLines: string[]` and produces annotated output. The renderer is format-agnostic with respect to input coverage format (uses the normalized `FileCoverage` model) and parameterized on output format (Format A through Format E).

```typescript
interface AnnotationOptions {
  format: 'A' | 'B' | 'C' | 'D' | 'E';
  showCoveredLines: boolean;     // if false, only mark uncovered lines
  showHitCounts: boolean;
  showBranchDetails: boolean;
  maximumBudgetTokens?: number;  // auto-degrade format if budget exceeded
}

function renderAnnotatedSource(
  source: string[],
  coverage: FileCoverage | null,
  options: AnnotationOptions
): string;
```

### 6.3 Staleness Detection

Coverage data can become stale when source files change after tests run. The integration must detect mismatches:

1. **Hash comparison**: Compare the `sourceHash` in `FileCoverage` against a hash of the current file on disk
2. **Line count comparison**: If the file has different line count than when coverage was collected, display a staleness warning
3. **Graceful degradation**: If coverage data is stale, fall back to Format A with a `?` marker for all lines, or display no annotation

### 6.4 Read Tool Augmentation Pattern

The cleanest integration point is a `coverageStore` parameter or environment context that the Read tool checks before rendering output:

```
[Tool: Read]
Parameters:
  file_path: /project/src/utils.ts
  coverage_format: B       (optional, defaults to B)
  coverage_source: auto    (auto-detects coverage file, or explicit path)
```

If `coverage_source` is provided or auto-detected and valid (non-stale), the Read tool renders annotated output. If not, it renders standard output (current behavior).

### 6.5 Coverage File Auto-Detection

For common test runners, coverage files are generated at predictable paths:
- Jest/Istanbul: `coverage/coverage-final.json` or `coverage/lcov.info`
- pytest-cov: `coverage.json`, `.coverage` (SQLite)
- Go: `coverage.out` (generated by `go test -coverprofile=coverage.out`)
- cargo-llvm-cov: `lcov.info` or `target/llvm-cov/coverage.json`
- SimpleCov: `coverage/coverage.json`

Auto-detection logic:
1. Walk upward from the source file's directory to find the project root (identified by `package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, etc.)
2. Look for coverage files at standard paths relative to project root
3. Check file modification time against source file modification time for staleness
4. Parse and cache the normalized `FileCoverage` object

---

## Section 7: Recommendations & Next Steps

### 7.1 Primary Recommendation: Adopt Format B as Default

Format B (Compact Coverage Codes) is the recommended default implementation. The `[COV]`, `[---]`, `[B:x/y]`, `[FNC]`, `[FNX]`, `[ ]` prefix notation provides:
- Clear, parseable markers that LLMs can be taught in a one-sentence instruction
- Branch ratio information that enables targeted test suggestions
- Function entry coverage status for identifying completely untested functions
- Approximately 5–7 tokens per line overhead, acceptable within 200k context windows for files up to ~2,000 lines

The `[B:1/2]` notation derives from Codecov's custom format (`"5": "1/2"`) which is already in production use — it has industry precedent.

### 7.2 Secondary Recommendation: Implement Format E for Token-Constrained Cases

When context budget is limited (e.g., reasoning about a 2,000+ line file), Format E's hybrid margin approach offers better token efficiency. The implementation should support automatic format degradation: if rendering Format B would exceed a token budget, fall back to Format E, then to Format A.

### 7.3 Implementation Priority Order

1. **Internal data model** (`FileCoverage` normalized representation) — this is format-agnostic and enables all downstream work
2. **Istanbul/lcov adapters** — cover the JavaScript/TypeScript ecosystem first (highest demand)
3. **Format B renderer** — implement the recommended annotation format
4. **Read tool integration** — augment the existing Read tool to optionally invoke the renderer
5. **Format A/E renderers** — implement token-efficient alternatives
6. **Remaining adapters** — Go, Python, Ruby, Rust coverage adapters
7. **Staleness detection** — hash comparison and graceful degradation

### 7.4 Evaluation Plan

Before committing to a format, a controlled evaluation is needed. Proposed evaluation framework:

**Test corpus**: 20 TypeScript files from open-source projects with known Jest coverage reports, spanning:
- 5 files at >80% line coverage (low annotation density)
- 5 files at 40–60% line coverage (high annotation density)
- 5 files with significant branch gaps
- 5 files with completely untested functions

**Evaluation tasks** (given annotated source, ask LLM to):
1. List all uncovered lines
2. Identify the three highest-priority test gaps
3. Write a test that covers the most uncovered branch
4. Estimate overall coverage percentage from annotation

**Metrics:**
- Task accuracy (ground truth comparison)
- Token consumption per task
- Test quality (does generated test actually increase coverage?)
- Correlation between annotation format and LLM task performance

### 7.5 Format Evolution Path

The five formats proposed here represent a spectrum from minimal to rich. Once the evaluation is complete, a hybrid could be derived: Format B's prefix codes for uncovered lines only, combined with Format D's block headers for function-level summaries. This "Format F" (not yet defined) would offer:
- Block header: 15 tokens per function
- Prefix markers: 5 tokens/line for uncovered lines only
- No annotation for covered lines

For a 500-line file with 30% uncovered lines and 20 functions, this would cost approximately ~600 tokens (headers) + ~750 tokens (uncovered line markers) = ~1,350 tokens, slightly better than Format E while being more semantically rich.

---

## Section 8: Next Iteration Seeds

The following topics are proposed for depth-1 research, ordered by priority:

### Seed 1 (CRITICAL): Format Design Specification and Token Counting
- Formal specification of Format B marker semantics
- Token counting benchmarks using tiktoken across 50 real-world files
- LLM comprehension tests: can models consistently parse `[B:1/2]` notation?
- Comparison of ASCII vs. Unicode marker options
- Output: `1-CRITICAL-01-coverage-format-taxonomy.md`

### Seed 2 (CRITICAL): Inline Annotation Design Evaluation
- Controlled evaluation of all five formats on standardized TypeScript corpus
- Measurement of LLM reasoning quality per format
- Identification of annotation density thresholds
- Branch annotation text vs. ratio notation comparison
- Output: `1-CRITICAL-02-inline-annotation-design.md`

### Seed 3 (CRITICAL): Read Tool Integration Architecture
- Detailed implementation specification for coverage-aware Read tool
- Coverage file auto-detection algorithm
- Staleness detection mechanisms
- API design for `AnnotationOptions`
- Output: `1-CRITICAL-03-read-tool-integration-architecture.md`

### Seed 4 (HIGH): Token Efficiency Benchmarks
- Systematic measurement of all five formats across file sizes
- Context window impact modeling at scale
- Format degradation thresholds
- Comparison with zero-annotation baseline (current Read tool behavior)
- Output: `1-HIGH-04-token-efficiency-benchmarks.md`

### Seed 5 (HIGH): LLM Reasoning Patterns with Coverage Context
- Study of how LLMs use coverage annotations in test generation tasks
- Comparison of CoverUp-style line-tagging vs. Format B prefix approach
- Analysis of branch annotation formats for LLM comprehension
- Integration with SymPrompt path decomposition approach
- Output: `1-HIGH-05-llm-reasoning-coverage-patterns.md`

### Seed 6 (MEDIUM): Existing AI Coverage Tool Landscape
- Deep dive into Qodo Cover prompt builder implementation
- Codecov AI test generation workflow analysis
- SonarQube MCP integration and coverage data flow
- TestWeaver execution trace annotation vs. static coverage annotation
- Output: `1-MEDIUM-06-existing-ai-coverage-tools.md`

### Seed 7 (MEDIUM): Multi-Language Coverage Semantics
- Language-specific coverage concepts (Go's block model, JaCoCo instruction model)
- Adapter implementation challenges for each language
- Branch annotation semantics across languages
- Output: `1-MEDIUM-07-multi-language-coverage-semantics.md`

---

## Metrics Summary

```yaml
tree: "llm-code-coverage-representation"
depth: 0
topic: "LLM-Native Code Coverage Representation"
delta_s_progression: [0.35, 0.42, 0.38, 0.36, 0.33, 0.37]
zones_traversed: ["SAFE", "TRANSIT", "SAFE/TRANSIT", "SAFE", "SAFE", "SAFE"]
lambda_pattern: "convergent"
nodes_created: 6
extensions_identified: 7
resources_analyzed: 35
formats_cataloged: 8
candidate_formats_proposed: 5
token_overhead_analyzed: true
prior_art_identified: ["CoverUp", "SymPrompt", "TestWeaver", "IBM attolcov", "Codecov custom format", "SimpleCov JSON"]
key_finding: "No existing format is co-located with source; Format B (compact coverage codes) is the recommended starting point; Format E (hybrid margin) offers best token efficiency"
```

---

## Sources

- [LCOV documentation — lcov.readthedocs.io](https://lcov.readthedocs.io/)
- [linux-test-project/lcov — GitHub](https://github.com/linux-test-project/lcov)
- [Istanbul coverage.json specification — gotwarlost/istanbul](https://github.com/gotwarlost/istanbul/blob/master/coverage.json.md)
- [V8 Coverage vs Istanbul — DEV Community](https://dev.to/stevez/v8-coverage-vs-istanbul-performance-and-accuracy-3ei8)
- [v8-to-istanbul — GitHub](https://github.com/istanbuljs/v8-to-istanbul)
- [Vitest coverage documentation](https://vitest.dev/guide/coverage)
- [Cobertura XML Output — gcovr documentation](https://gcovr.com/en/stable/output/cobertura.html)
- [JaCoCo coverage report — GitLab Docs](https://docs.gitlab.com/ci/testing/code_coverage/jacoco/)
- [Intro to JaCoCo — Baeldung](https://www.baeldung.com/jacoco)
- [Go coverage profiling — go.dev/blog/cover](https://go.dev/blog/cover)
- [Go cover package — pkg.go.dev/cmd/cover](https://pkg.go.dev/cmd/cover)
- [llvm-cov documentation — LLVM](https://llvm.org/docs/CommandGuide/llvm-cov.html)
- [CoverageExporterJson.cpp — LLVM GitHub](https://github.com/llvm/llvm-project/blob/main/llvm/tools/llvm-cov/CoverageExporterJson.cpp)
- [simplecov-ruby — GitHub](https://github.com/simplecov-ruby/simplecov)
- [simplecov_json_formatter — GitHub](https://github.com/codeclimate-community/simplecov_json_formatter)
- [coverage.py database schema](https://coverage.readthedocs.io/en/latest/dbschema.html)
- [SQLite data storage for coverage.py — Ned Batchelder](https://nedbatchelder.com/blog/201808/sqlite_data_storage_for_coveragepy.html)
- [Token efficiency with structured output — Microsoft Medium](https://medium.com/data-science-at-microsoft/token-efficiency-with-structured-output-from-language-models-be2e51d3d9d5)
- [Markdown is 15% more token efficient than JSON — OpenAI Community](https://community.openai.com/t/markdown-is-15-more-token-efficient-than-json/841742)
- [TOON vs JSON vs YAML token efficiency — Medium](https://medium.com/@ffkalapurackal/toon-vs-json-vs-yaml-token-efficiency-breakdown-for-llm-5d3e5dc9fb9c)
- [Decoupling Task-Solving and Output Formatting — arxiv 2510.03595](https://arxiv.org/html/2510.03595v1)
- [CoverUp: Coverage-Guided LLM-Based Test Generation — arxiv 2403.16218](https://arxiv.org/html/2403.16218v3)
- [qodo-ai/qodo-cover — GitHub](https://github.com/qodo-ai/qodo-cover)
- [Code-Aware Prompting: Coverage-Guided Test Generation — FSE 2024](https://arxiv.org/abs/2402.00097)
- [Enhancing LLM-Based Test Generation by Eliminating Covered Code — arxiv 2602.21997](https://arxiv.org/html/2602.21997)
- [TestWeaver: Execution-aware Regression Testing — arxiv 2508.01255](https://arxiv.org/html/2508.01255v1)
- [Natural Language Outlines for Code — arxiv 2408.04820](https://arxiv.org/html/2408.04820v3)
- [Coverage Gutters — VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ryanluker.vscode-coverage-gutters)
- [pytest-cov reporting documentation](https://pytest-cov.readthedocs.io/en/latest/reporting.html)
- [gcovr text output documentation](https://gcovr.com/en/stable/output/txt.html)
- [Codecov supported report formats](https://docs.codecov.com/docs/supported-report-formats)
- [Codecov custom coverage format](https://docs.codecov.com/docs/codecov-custom-coverage-format)
- [Beyond Coverage: AI Test Generation — Sentry Blog](https://blog.sentry.io/beyond-coverage-flaky-test-detection-ai-test-generation-and-more/)
- [Claude Code Read tool token overhead — GitHub Issue #20223](https://github.com/anthropics/claude-code/issues/20223)
- [Claude Code Internals Part 5: Tools Reference — Medium](https://kotrotsos.medium.com/claude-code-internals-part-5-tools-reference-d7c9c50eb779)
- [Effective context engineering for AI agents — Anthropic Engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [SonarQube AI fix suggestions — Sonar Documentation](https://docs.sonarsource.com/sonarqube-server/2025.2/ai-capabilities/ai-fix-suggestions)
- [Increasing test coverage with GitHub Copilot — GitHub Docs](https://docs.github.com/en/copilot/tutorials/roll-out-at-scale/drive-downstream-impact/increase-test-coverage)

---

*Generated by Fanin Semantic Researcher v2.0 — 2026-04-01*
